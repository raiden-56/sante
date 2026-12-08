import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { APPROVAL_STATUSES, PERMISSIONS, approvalDecisionSchema, paginationQuery, paise } from '@santhe/shared';
import { auth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { iso, ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx } from '../../lib/prisma.js';
import { conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { notify } from '../notifications/notify.js';
import { offerToNextRider } from '../delivery/delivery.service.js';
import { boolQuery, param, userIdParam } from './admin.common.js';
import { canDecide } from './admin.utils.js';

export const ridersRouter = Router();
const canManage = requirePermission(PERMISSIONS.RIDER_MANAGE);

const listQuery = paginationQuery.extend({ status: z.enum(APPROVAL_STATUSES).optional(), online: boolQuery, zoneId: z.string().uuid().optional() });

ridersRouter.get('/riders', canManage, validate({ query: listQuery }), async (req, res) => {
  const q = query<z.infer<typeof listQuery>>(req);
  const where: Prisma.DeliveryPartnerWhereInput = { deletedAt: null };
  if (q.status) where.status = q.status;
  if (q.online !== undefined) where.isOnline = q.online;
  if (q.zoneId) where.homeZoneId = q.zoneId;
  if (q.q) {
    where.OR = [
      { vehicleNumber: { contains: q.q.replace(/\s/g, ''), mode: 'insensitive' } },
      { user: { fullName: { contains: q.q, mode: 'insensitive' } } },
      { user: { phone: { contains: q.q } } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.deliveryPartner.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: { user: { select: { fullName: true, phone: true, status: true } }, homeZone: { select: { name: true } } },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.deliveryPartner.count({ where }),
  ]);
  const ids = rows.map((r) => r.userId);
  const [active, delivered] = await Promise.all([
    prisma.deliveryAssignment.groupBy({ by: ['partnerId'], where: { partnerId: { in: ids }, status: { in: ['ACCEPTED', 'PICKED_UP'] } }, _count: true }),
    prisma.deliveryAssignment.groupBy({ by: ['partnerId'], where: { partnerId: { in: ids }, status: 'DELIVERED' }, _count: true }),
  ]);
  const activeMap = new Map(active.map((a) => [a.partnerId, a._count]));
  const deliveredMap = new Map(delivered.map((a) => [a.partnerId, a._count]));
  paged(
    res,
    rows.map((r) => ({
      userId: r.userId,
      fullName: r.user.fullName,
      phone: r.user.phone,
      userStatus: r.user.status,
      status: r.status,
      vehicleType: r.vehicleType,
      vehicleNumber: r.vehicleNumber,
      isOnline: r.isOnline,
      lastSeenAt: iso(r.lastSeenAt),
      homeZoneName: r.homeZone?.name ?? null,
      rating: r.rating,
      cashInHandPaise: r.cashInHandPaise,
      activeAssignments: activeMap.get(r.userId) ?? 0,
      deliveries: deliveredMap.get(r.userId) ?? 0,
      createdAt: r.createdAt.toISOString(),
    })),
    q.page,
    q.pageSize,
    total,
  );
});

ridersRouter.get('/riders/:userId', canManage, validate({ params: userIdParam }), async (req, res) => {
  const userId = param(req, 'userId');
  const r = await prisma.deliveryPartner.findFirst({
    where: { userId, deletedAt: null },
    include: { user: { select: { fullName: true, phone: true, email: true, status: true, createdAt: true } }, homeZone: { select: { id: true, name: true } } },
  });
  if (!r) throw notFound('Delivery partner');
  const [assignments, earnings, unpaid, deposits] = await Promise.all([
    prisma.deliveryAssignment.findMany({
      where: { partnerId: userId },
      orderBy: { offeredAt: 'desc' },
      take: 15,
      include: { order: { select: { id: true, orderNumber: true, status: true, totalPaise: true, paymentType: true } } },
    }),
    prisma.deliveryEarning.aggregate({ where: { partnerId: userId }, _sum: { totalPaise: true }, _count: true }),
    prisma.deliveryEarning.aggregate({ where: { partnerId: userId, isPaidOut: false }, _sum: { totalPaise: true } }),
    prisma.auditLog.findMany({
      where: { entityType: 'DeliveryPartner', entityId: userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { actor: { select: { fullName: true } } },
    }),
  ]);
  ok(res, {
    userId: r.userId,
    fullName: r.user.fullName,
    phone: r.user.phone,
    email: r.user.email,
    userStatus: r.user.status,
    status: r.status,
    rejectionReason: r.rejectionReason,
    vehicleType: r.vehicleType,
    vehicleNumber: r.vehicleNumber,
    licenceNumber: r.licenceNumber,
    documents: r.documents,
    isOnline: r.isOnline,
    currentLat: r.currentLat,
    currentLng: r.currentLng,
    lastSeenAt: iso(r.lastSeenAt),
    homeZone: r.homeZone,
    rating: r.rating,
    cashInHandPaise: r.cashInHandPaise,
    createdAt: r.createdAt.toISOString(),
    earnings: { totalPaise: earnings._sum.totalPaise ?? 0, deliveries: earnings._count, unpaidPaise: unpaid._sum.totalPaise ?? 0 },
    assignments: assignments.map((a) => ({
      id: a.id,
      status: a.status,
      offeredAt: a.offeredAt.toISOString(),
      deliveredAt: iso(a.deliveredAt),
      rejectReason: a.rejectReason,
      order: a.order,
    })),
    history: deposits.map((a) => ({ action: a.action, actorName: a.actor?.fullName ?? null, at: a.createdAt.toISOString(), after: a.after })),
  });
});

/** Approve (grants DELIVERY_PARTNER) / reject / suspend (forces offline, withdraws open offers). */
ridersRouter.post('/riders/:userId/decision', canManage, validate({ params: userIdParam, body: approvalDecisionSchema }), async (req, res) => {
  const ctx = auth(req);
  const userId = param(req, 'userId');
  const { decision, reason } = req.body as z.infer<typeof approvalDecisionSchema>;
  const { rider, withdrawn } = await tx(async (db) => {
    const r = await db.deliveryPartner.findFirst({ where: { userId, deletedAt: null } });
    if (!r) throw notFound('Delivery partner');
    if (!canDecide(r.status, decision)) throw conflict(`A ${r.status.toLowerCase()} partner cannot be ${decision.toLowerCase()}`, 'INVALID_DECISION');
    let withdrawnOrders: string[] = [];
    if (decision === 'SUSPENDED') {
      const busy = await db.deliveryAssignment.count({ where: { partnerId: userId, status: { in: ['ACCEPTED', 'PICKED_UP'] } } });
      if (busy > 0) throw conflict('This partner has an active delivery. Reassign or complete it first.', 'ACTIVE_DELIVERY');
      const offers = await db.deliveryAssignment.findMany({ where: { partnerId: userId, status: 'OFFERED' }, select: { orderId: true } });
      await db.deliveryAssignment.updateMany({ where: { partnerId: userId, status: 'OFFERED' }, data: { status: 'REJECTED', rejectReason: 'Partner suspended', respondedAt: new Date() } });
      withdrawnOrders = offers.map((o) => o.orderId);
    }
    const updated = await db.deliveryPartner.update({
      where: { userId },
      data: decision === 'APPROVED' ? { status: 'APPROVED', rejectionReason: null } : { status: decision, rejectionReason: reason ?? null, isOnline: false },
    });
    if (decision === 'APPROVED') {
      const role = await db.role.findUniqueOrThrow({ where: { code: 'DELIVERY_PARTNER' } });
      await db.userRole.upsert({
        where: { userId_roleId: { userId, roleId: role.id } },
        update: {},
        create: { userId, roleId: role.id, grantedBy: ctx.userId },
      });
    }
    await audit(
      { req, action: `RIDER_${decision}`, entityType: 'DeliveryPartner', entityId: userId, before: { status: r.status, isOnline: r.isOnline }, after: { status: decision, reason: reason ?? null } },
      db,
    );
    return { rider: updated, withdrawn: withdrawnOrders };
  });
  withdrawn.forEach((orderId) => void offerToNextRider(orderId).catch(() => undefined));
  const copy = {
    APPROVED: ['You are approved', 'Welcome to SANTHE delivery. Go online to start receiving orders.'],
    REJECTED: ['Application not approved', reason ?? ''],
    SUSPENDED: ['Account suspended', reason ?? ''],
  }[decision];
  void notify(userId, 'SHOP_DECISION', copy[0]!, copy[1]!, { decision, url: decision === 'APPROVED' ? '/delivery' : '/delivery/status' });
  ok(res, { userId, status: rider.status, rejectionReason: rider.rejectionReason, isOnline: rider.isOnline });
});

const cashDepositBody = z.object({ amountPaise: paise.min(1), reference: z.string().trim().min(3).max(60) });

/** Records COD cash handed in by a rider. Conditional update: cash in hand can never go below zero. */
ridersRouter.post('/riders/:userId/cash-deposit', canManage, validate({ params: userIdParam, body: cashDepositBody }), async (req, res) => {
  const userId = param(req, 'userId');
  const { amountPaise, reference } = req.body as z.infer<typeof cashDepositBody>;
  const updated = await tx(async (db) => {
    const r = await db.deliveryPartner.findFirst({ where: { userId, deletedAt: null } });
    if (!r) throw notFound('Delivery partner');
    const res = await db.deliveryPartner.updateMany({
      where: { userId, cashInHandPaise: { gte: amountPaise } },
      data: { cashInHandPaise: { decrement: amountPaise } },
    });
    if (res.count === 0) throw conflict(`Only ₹${(r.cashInHandPaise / 100).toFixed(2)} is in hand`, 'EXCEEDS_CASH_IN_HAND', { cashInHandPaise: r.cashInHandPaise });
    const after = await db.deliveryPartner.findUniqueOrThrow({ where: { userId } });
    await audit(
      {
        req,
        action: 'RIDER_CASH_DEPOSIT',
        entityType: 'DeliveryPartner',
        entityId: userId,
        before: { cashInHandPaise: r.cashInHandPaise },
        after: { cashInHandPaise: after.cashInHandPaise, amountPaise, reference },
      },
      db,
    );
    return after;
  });
  void notify(userId, 'PAYMENT_VERIFIED', 'Cash deposit recorded', `₹${(amountPaise / 100).toFixed(2)} deposited (ref ${reference}).`, { url: '/delivery/earnings' });
  ok(res, { userId, cashInHandPaise: updated.cashInHandPaise });
});
