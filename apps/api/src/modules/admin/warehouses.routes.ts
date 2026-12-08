import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ACTIVE_ORDER_STATUSES, PERMISSIONS, paginationQuery, warehouseSchema, warehouseStaffSchema } from '@santhe/shared';
import { auth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx, type Tx } from '../../lib/prisma.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { notify } from '../notifications/notify.js';
import { boolQuery, idParam, param, reasonBody } from './admin.common.js';

export const warehousesRouter = Router();
const canManage = requirePermission(PERMISSIONS.WAREHOUSE_MANAGE);

const listQuery = paginationQuery.extend({ active: boolQuery, zoneId: z.string().uuid().optional() });

async function assertZone(zoneId: string | null | undefined, db: Tx | typeof prisma = prisma) {
  if (!zoneId) return;
  const z = await db.serviceZone.findFirst({ where: { id: zoneId, deletedAt: null } });
  if (!z) throw unprocessable('Choose an existing service zone', 'ZONE_NOT_FOUND');
}

warehousesRouter.get('/warehouses', canManage, validate({ query: listQuery }), async (req, res) => {
  const q = query<z.infer<typeof listQuery>>(req);
  const where: Prisma.WarehouseWhereInput = { deletedAt: null };
  if (q.active !== undefined) where.isActive = q.active;
  if (q.zoneId) where.zoneId = q.zoneId;
  if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }, { pincode: { startsWith: q.q } }];
  const [rows, total] = await Promise.all([
    prisma.warehouse.findMany({
      where,
      orderBy: { code: 'asc' },
      include: { zone: { select: { id: true, name: true } }, _count: { select: { staff: { where: { isActive: true } }, inventory: true } } },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.warehouse.count({ where }),
  ]);
  const active = await prisma.order.groupBy({
    by: ['warehouseId'],
    where: { warehouseId: { in: rows.map((r) => r.id) }, status: { in: ACTIVE_ORDER_STATUSES } },
    _count: true,
  });
  const activeMap = new Map(active.map((a) => [a.warehouseId, a._count]));
  paged(
    res,
    rows.map((w) => ({
      id: w.id,
      code: w.code,
      name: w.name,
      addressLine: w.addressLine,
      pincode: w.pincode,
      lat: w.lat,
      lng: w.lng,
      zoneId: w.zoneId,
      zoneName: w.zone?.name ?? null,
      serviceRadiusKm: w.serviceRadiusKm,
      isActive: w.isActive,
      openingTime: w.openingTime,
      closingTime: w.closingTime,
      maxOrdersPerHour: w.maxOrdersPerHour,
      avgPickMinutes: w.avgPickMinutes,
      staffCount: w._count.staff,
      skuCount: w._count.inventory,
      activeOrders: activeMap.get(w.id) ?? 0,
    })),
    q.page,
    q.pageSize,
    total,
  );
});

warehousesRouter.get('/warehouses/:id', canManage, validate({ params: idParam }), async (req, res) => {
  const id = param(req, 'id');
  const w = await prisma.warehouse.findFirst({
    where: { id, deletedAt: null },
    include: {
      zone: { select: { id: true, name: true } },
      staff: { orderBy: [{ isActive: 'desc' }, { position: 'asc' }], include: { user: { select: { id: true, fullName: true, phone: true, status: true } } } },
      merchantQrs: { where: { deletedAt: null }, select: { id: true, merchantName: true, provider: true, ownershipStatus: true, isActive: true } },
    },
  });
  if (!w) throw notFound('Warehouse');
  const [lowStock, delivered] = await Promise.all([
    prisma.warehouseInventory.count({ where: { warehouseId: id, isListed: true, availableQty: { lte: prisma.warehouseInventory.fields.lowStockAt } } }),
    prisma.order.aggregate({ where: { warehouseId: id, status: 'DELIVERED' }, _sum: { totalPaise: true }, _count: true }),
  ]);
  ok(res, {
    ...w,
    staff: w.staff.map(staffRow),
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
    stats: { lowStockItems: lowStock, deliveredOrders: delivered._count, gmvPaise: delivered._sum.totalPaise ?? 0 },
  });
});

warehousesRouter.post('/warehouses', canManage, validate({ body: warehouseSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof warehouseSchema>;
  const created = await tx(async (db) => {
    await assertZone(body.zoneId, db);
    if (await db.warehouse.findUnique({ where: { code: body.code } })) throw conflict('A warehouse with this code already exists', 'DUPLICATE_CODE');
    const w = await db.warehouse.create({ data: body });
    await audit({ req, action: 'WAREHOUSE_CREATED', entityType: 'Warehouse', entityId: w.id, after: body }, db);
    return w;
  });
  ok(res, created, 201);
});

warehousesRouter.patch('/warehouses/:id', canManage, validate({ params: idParam, body: warehouseSchema.partial() }), async (req, res) => {
  const id = param(req, 'id');
  const body = req.body as Partial<z.infer<typeof warehouseSchema>>;
  const updated = await tx(async (db) => {
    const w = await db.warehouse.findFirst({ where: { id, deletedAt: null } });
    if (!w) throw notFound('Warehouse');
    await assertZone(body.zoneId, db);
    if (body.code && body.code !== w.code && (await db.warehouse.findUnique({ where: { code: body.code } }))) {
      throw conflict('A warehouse with this code already exists', 'DUPLICATE_CODE');
    }
    const u = await db.warehouse.update({ where: { id }, data: body });
    const before = Object.fromEntries(Object.keys(body).map((k) => [k, (w as Record<string, unknown>)[k]]));
    await audit({ req, action: 'WAREHOUSE_UPDATED', entityType: 'Warehouse', entityId: id, before, after: body }, db);
    return u;
  });
  ok(res, updated);
});

/** Soft delete. Refused while the warehouse still has orders in progress. */
warehousesRouter.delete('/warehouses/:id', canManage, validate({ params: idParam, body: reasonBody }), async (req, res) => {
  const id = param(req, 'id');
  const { reason } = req.body as z.infer<typeof reasonBody>;
  await tx(async (db) => {
    const w = await db.warehouse.findFirst({ where: { id, deletedAt: null } });
    if (!w) throw notFound('Warehouse');
    const active = await db.order.count({ where: { warehouseId: id, status: { in: ACTIVE_ORDER_STATUSES } } });
    if (active > 0) throw conflict(`${active} orders are still in progress at this warehouse`, 'HAS_ACTIVE_ORDERS');
    await db.warehouse.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await db.warehouseStaff.updateMany({ where: { warehouseId: id }, data: { isActive: false } });
    await audit({ req, action: 'WAREHOUSE_DELETED', entityType: 'Warehouse', entityId: id, before: { isActive: w.isActive }, after: { deleted: true, reason } }, db);
  });
  ok(res, { id, deleted: true });
});

// ── Staff ──

type StaffWithUser = Prisma.WarehouseStaffGetPayload<{ include: { user: { select: { id: true; fullName: true; phone: true; status: true } } } }>;
function staffRow(s: StaffWithUser) {
  return {
    id: s.id,
    userId: s.userId,
    fullName: s.user.fullName,
    phone: s.user.phone,
    userStatus: s.user.status,
    position: s.position,
    isActive: s.isActive,
    createdAt: s.createdAt.toISOString(),
  };
}

warehousesRouter.get('/warehouses/:id/staff', canManage, validate({ params: idParam }), async (req, res) => {
  const id = param(req, 'id');
  const w = await prisma.warehouse.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!w) throw notFound('Warehouse');
  const staff = await prisma.warehouseStaff.findMany({
    where: { warehouseId: id },
    orderBy: [{ isActive: 'desc' }, { position: 'asc' }],
    include: { user: { select: { id: true, fullName: true, phone: true, status: true } } },
  });
  ok(res, staff.map(staffRow));
});

const roleForPosition = (position: string) => (position === 'MANAGER' ? 'WAREHOUSE_MANAGER' : 'WAREHOUSE_STAFF');

/**
 * Adds a staff member by phone. An unknown phone creates a new account (CUSTOMER + staff role) that signs in with OTP.
 * Grants WAREHOUSE_MANAGER for managers, WAREHOUSE_STAFF otherwise.
 */
warehousesRouter.post('/warehouses/:id/staff', canManage, validate({ params: idParam, body: warehouseStaffSchema }), async (req, res) => {
  const ctx = auth(req);
  const id = param(req, 'id');
  const body = req.body as z.infer<typeof warehouseStaffSchema>;
  const result = await tx(async (db) => {
    const w = await db.warehouse.findFirst({ where: { id, deletedAt: null } });
    if (!w) throw notFound('Warehouse');
    let user = await db.user.findUnique({ where: { phone: body.phone } });
    let createdUser = false;
    if (user?.deletedAt) throw conflict('This phone number belongs to a deleted account', 'USER_DELETED');
    if (user?.status === 'SUSPENDED') throw conflict('This user is suspended. Reactivate the account first.', 'USER_SUSPENDED');
    if (!user) {
      user = await db.user.create({ data: { phone: body.phone, fullName: body.fullName, status: 'ACTIVE' } });
      createdUser = true;
      const customer = await db.role.findUniqueOrThrow({ where: { code: 'CUSTOMER' } });
      await db.userRole.create({ data: { userId: user.id, roleId: customer.id, grantedBy: ctx.userId } });
    }
    const roleCode = roleForPosition(body.position);
    const role = await db.role.findUniqueOrThrow({ where: { code: roleCode } });
    await db.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: role.id } },
      update: {},
      create: { userId: user.id, roleId: role.id, grantedBy: ctx.userId },
    });
    const existing = await db.warehouseStaff.findUnique({ where: { warehouseId_userId: { warehouseId: id, userId: user.id } } });
    const staff = await db.warehouseStaff.upsert({
      where: { warehouseId_userId: { warehouseId: id, userId: user.id } },
      update: { position: body.position, isActive: true },
      create: { warehouseId: id, userId: user.id, position: body.position },
      include: { user: { select: { id: true, fullName: true, phone: true, status: true } } },
    });
    await audit(
      {
        req,
        action: 'WAREHOUSE_STAFF_ADDED',
        entityType: 'WarehouseStaff',
        entityId: staff.id,
        before: existing ? { position: existing.position, isActive: existing.isActive } : null,
        after: { warehouseId: id, userId: user.id, position: body.position, role: roleCode, createdUser },
      },
      db,
    );
    return { staff, warehouseName: w.name, createdUser };
  });
  void notify(result.staff.userId, 'SHOP_DECISION', 'Added to warehouse team', `You have been added to ${result.warehouseName} as ${body.position.toLowerCase()}.`, { warehouseId: id, url: '/warehouse' });
  ok(res, { ...staffRow(result.staff), createdUser: result.createdUser }, 201);
});

/** Deactivates the staff link; the warehouse role is removed when the user has no other active assignment needing it. */
warehousesRouter.delete(
  '/warehouses/:id/staff/:staffId',
  canManage,
  validate({ params: z.object({ id: z.string().uuid(), staffId: z.string().uuid() }), body: reasonBody }),
  async (req, res) => {
    const id = param(req, 'id');
    const staffId = param(req, 'staffId');
    const { reason } = req.body as z.infer<typeof reasonBody>;
    await tx(async (db) => {
      const s = await db.warehouseStaff.findFirst({ where: { id: staffId, warehouseId: id } });
      if (!s) throw notFound('Staff member');
      await db.warehouseStaff.update({ where: { id: staffId }, data: { isActive: false } });
      const remaining = await db.warehouseStaff.findMany({ where: { userId: s.userId, isActive: true } });
      const keepManager = remaining.some((r) => r.position === 'MANAGER');
      const keepStaff = remaining.some((r) => r.position !== 'MANAGER');
      const drop = [...(keepManager ? [] : ['WAREHOUSE_MANAGER']), ...(keepStaff ? [] : ['WAREHOUSE_STAFF'])];
      if (drop.length) await db.userRole.deleteMany({ where: { userId: s.userId, role: { code: { in: drop } } } });
      await audit(
        { req, action: 'WAREHOUSE_STAFF_REMOVED', entityType: 'WarehouseStaff', entityId: staffId, before: { isActive: s.isActive, position: s.position }, after: { isActive: false, reason, rolesRemoved: drop } },
        db,
      );
    });
    ok(res, { id: staffId, isActive: false });
  },
);
