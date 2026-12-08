import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { PERMISSIONS, ROLES, paginationQuery, userRolesSchema, userStatusSchema } from '@santhe/shared';
import { auth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { iso, ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx } from '../../lib/prisma.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { SYSTEM_EMAIL } from '../../jobs/systemUser.js';
import { idParam, param } from './admin.common.js';

export const usersRouter = Router();

const userListQuery = paginationQuery.extend({
  role: z.enum(ROLES).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION']).optional(),
});

const userInclude = { roles: { include: { role: { select: { code: true, name: true } } } } } satisfies Prisma.UserInclude;

function userRow(u: Prisma.UserGetPayload<{ include: typeof userInclude }>) {
  return {
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    phone: u.phone,
    status: u.status,
    locale: u.locale,
    roles: u.roles.map((r) => r.role.code),
    lastLoginAt: iso(u.lastLoginAt),
    createdAt: u.createdAt.toISOString(),
    isSystem: u.email === SYSTEM_EMAIL,
  };
}

usersRouter.get('/users', requirePermission(PERMISSIONS.USER_MANAGE), validate({ query: userListQuery }), async (req, res) => {
  const q = query<z.infer<typeof userListQuery>>(req);
  const where: Prisma.UserWhereInput = { deletedAt: null };
  if (q.status) where.status = q.status;
  if (q.role) where.roles = { some: { role: { code: q.role } } };
  if (q.q) {
    where.OR = [
      { fullName: { contains: q.q, mode: 'insensitive' } },
      { email: { contains: q.q, mode: 'insensitive' } },
      { phone: { contains: q.q.replace(/\s/g, '') } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.user.findMany({ where, include: userInclude, orderBy: { createdAt: 'desc' }, ...pageArgs(q.page, q.pageSize) }),
    prisma.user.count({ where }),
  ]);
  paged(res, rows.map(userRow), q.page, q.pageSize, total);
});

usersRouter.get('/users/:id', requirePermission(PERMISSIONS.USER_MANAGE), validate({ params: idParam }), async (req, res) => {
  const id = param(req, 'id');
  const u = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    include: {
      roles: { include: { role: { select: { code: true, name: true } } } },
      retailerProfile: { include: { shops: { select: { id: true, name: true, code: true, status: true }, where: { deletedAt: null } } } },
      warehouseStaff: { include: { warehouse: { select: { id: true, name: true, code: true } } } },
      deliveryPartner: { select: { status: true, vehicleNumber: true, isOnline: true, cashInHandPaise: true } },
    },
  });
  if (!u) throw notFound('User');
  const [orders, activeSessions, recentOrders, tickets] = await Promise.all([
    prisma.order.count({ where: { customerId: id } }),
    prisma.session.count({ where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } } }),
    prisma.order.findMany({
      where: { customerId: id },
      orderBy: { placedAt: 'desc' },
      take: 5,
      select: { id: true, orderNumber: true, status: true, totalPaise: true, placedAt: true },
    }),
    prisma.supportTicket.count({ where: { userId: id } }),
  ]);
  ok(res, {
    ...userRow({ ...u, roles: u.roles }),
    phoneVerified: u.phoneVerified,
    emailVerified: u.emailVerified,
    roleDetails: u.roles.map((r) => ({ code: r.role.code, name: r.role.name, grantedAt: r.grantedAt.toISOString(), grantedBy: r.grantedBy })),
    shops: u.retailerProfile?.shops ?? [],
    warehouses: u.warehouseStaff.map((w) => ({ warehouseId: w.warehouseId, name: w.warehouse.name, code: w.warehouse.code, position: w.position, isActive: w.isActive })),
    rider: u.deliveryPartner,
    stats: { orders, activeSessions, tickets },
    recentOrders: recentOrders.map((o) => ({ ...o, placedAt: o.placedAt.toISOString() })),
  });
});

/** Active super admins other than the internal system account. */
async function countSuperAdmins(db: Prisma.TransactionClient | typeof prisma) {
  return db.user.count({
    where: { status: 'ACTIVE', deletedAt: null, OR: [{ email: null }, { email: { not: SYSTEM_EMAIL } }], roles: { some: { role: { code: 'SUPER_ADMIN' } } } },
  });
}

/** Suspend / reactivate. Suspending revokes every session immediately (auth context is rebuilt per request). */
usersRouter.patch('/users/:id/status', requirePermission(PERMISSIONS.USER_MANAGE), validate({ params: idParam, body: userStatusSchema }), async (req, res) => {
  const ctx = auth(req);
  const id = param(req, 'id');
  const { status, reason } = req.body as z.infer<typeof userStatusSchema>;
  if (id === ctx.userId) throw forbidden('You cannot change your own account status');
  const result = await tx(async (db) => {
    const u = await db.user.findFirst({ where: { id, deletedAt: null }, include: userInclude });
    if (!u) throw notFound('User');
    if (u.email === SYSTEM_EMAIL) throw forbidden('The system account cannot be changed');
    if (u.status === status) return userRow(u);
    if (status === 'SUSPENDED' && u.roles.some((r) => r.role.code === 'SUPER_ADMIN') && (await countSuperAdmins(db)) <= 1) {
      throw conflict('You cannot suspend the last super admin', 'LAST_SUPER_ADMIN');
    }
    const updated = await db.user.update({ where: { id }, data: { status }, include: userInclude });
    let revoked = 0;
    if (status === 'SUSPENDED') {
      revoked = (await db.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } })).count;
      // A suspended rider must stop receiving offers.
      await db.deliveryPartner.updateMany({ where: { userId: id }, data: { isOnline: false } });
      await db.deliveryAssignment.updateMany({ where: { partnerId: id, status: 'OFFERED' }, data: { status: 'REJECTED', rejectReason: 'Account suspended', respondedAt: new Date() } });
    }
    await audit(
      {
        req,
        action: status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
        entityType: 'User',
        entityId: id,
        before: { status: u.status },
        after: { status, reason, sessionsRevoked: revoked },
      },
      db,
    );
    return userRow(updated);
  });
  ok(res, result);
});

/** Replace a user's roles. The super admin role cannot be removed from yourself or from the last super admin. */
usersRouter.put('/users/:id/roles', requirePermission(PERMISSIONS.ROLE_MANAGE), validate({ params: idParam, body: userRolesSchema }), async (req, res) => {
  const ctx = auth(req);
  const id = param(req, 'id');
  const codes = [...new Set((req.body as z.infer<typeof userRolesSchema>).roles)];
  const roles = await prisma.role.findMany({ where: { code: { in: codes } } });
  const unknown = codes.filter((c) => !roles.some((r) => r.code === c));
  if (unknown.length) throw badRequest(`Unknown role: ${unknown.join(', ')}`, { unknown }, 'UNKNOWN_ROLE');

  const result = await tx(async (db) => {
    const u = await db.user.findFirst({ where: { id, deletedAt: null }, include: userInclude });
    if (!u) throw notFound('User');
    if (u.email === SYSTEM_EMAIL) throw forbidden('The system account cannot be changed');
    const before = u.roles.map((r) => r.role.code);
    const losingAdmin = before.includes('SUPER_ADMIN') && !codes.includes('SUPER_ADMIN');
    if (losingAdmin && id === ctx.userId) throw forbidden('You cannot remove your own super admin role');
    if (losingAdmin && u.status === 'ACTIVE' && (await countSuperAdmins(db)) <= 1) {
      throw conflict('At least one super admin must remain', 'LAST_SUPER_ADMIN');
    }
    const keep = roles.map((r) => r.id);
    await db.userRole.deleteMany({ where: { userId: id, roleId: { notIn: keep } } });
    for (const roleId of keep) {
      await db.userRole.upsert({
        where: { userId_roleId: { userId: id, roleId } },
        update: {},
        create: { userId: id, roleId, grantedBy: ctx.userId },
      });
    }
    await audit({ req, action: 'USER_ROLES_CHANGED', entityType: 'User', entityId: id, before: { roles: before }, after: { roles: codes } }, db);
    return db.user.findUniqueOrThrow({ where: { id }, include: userInclude });
  });
  ok(res, userRow(result));
});

// ── Roles & permissions ──

usersRouter.get('/roles', requirePermission(PERMISSIONS.ROLE_MANAGE, PERMISSIONS.USER_MANAGE), async (_req, res) => {
  const roles = await prisma.role.findMany({
    orderBy: { code: 'asc' },
    include: { permissions: { include: { permission: { select: { code: true } } } }, _count: { select: { users: true } } },
  });
  ok(
    res,
    roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      immutable: r.code === 'SUPER_ADMIN',
      userCount: r._count.users,
      permissions: r.permissions.map((p) => p.permission.code).sort(),
    })),
  );
});

usersRouter.get('/permissions', requirePermission(PERMISSIONS.ROLE_MANAGE, PERMISSIONS.USER_MANAGE), async (_req, res) => {
  const perms = await prisma.permission.findMany({ orderBy: { code: 'asc' } });
  ok(res, perms.map((p) => ({ id: p.id, code: p.code, description: p.description })));
});

const rolePermissionsBody = z.object({ permissions: z.array(z.string().min(3).max(80)).max(200) });

usersRouter.put(
  '/roles/:id/permissions',
  requirePermission(PERMISSIONS.ROLE_MANAGE),
  validate({ params: idParam, body: rolePermissionsBody }),
  async (req, res) => {
    const id = param(req, 'id');
    const codes = [...new Set((req.body as z.infer<typeof rolePermissionsBody>).permissions)];
    const role = await prisma.role.findUnique({ where: { id }, include: { permissions: { include: { permission: true } } } });
    if (!role) throw notFound('Role');
    if (role.code === 'SUPER_ADMIN') throw forbidden('The super admin role always has every permission and cannot be edited');
    const perms = await prisma.permission.findMany({ where: { code: { in: codes } } });
    const unknown = codes.filter((c) => !perms.some((p) => p.code === c));
    if (unknown.length) throw badRequest(`Unknown permission: ${unknown.join(', ')}`, { unknown }, 'UNKNOWN_PERMISSION');
    const before = role.permissions.map((p) => p.permission.code).sort();
    await tx(async (db) => {
      await db.rolePermission.deleteMany({ where: { roleId: id } });
      if (perms.length) await db.rolePermission.createMany({ data: perms.map((p) => ({ roleId: id, permissionId: p.id })) });
      await audit({ req, action: 'ROLE_PERMISSIONS_CHANGED', entityType: 'Role', entityId: id, before: { code: role.code, permissions: before }, after: { permissions: codes.sort() } }, db);
    });
    ok(res, { id, code: role.code, permissions: codes.sort() });
  },
);
