import { Router } from 'express';
import { z } from 'zod';
import type { Prisma, RefundStatus } from '@prisma/client';
import {
  PAYMENT_STATUSES,
  PAYMENT_TYPES,
  PERMISSIONS,
  REFUND_STATUSES,
  SOCKET_EVENTS,
  SOURCE_TYPES,
  canTransitionPayment,
  paginationQuery,
  refundDecisionSchema,
  refundRequestSchema,
} from '@santhe/shared';
import { auth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { iso, ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx } from '../../lib/prisma.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { emit } from '../../realtime/socket.js';
import { notify } from '../notifications/notify.js';
import { orderRooms } from '../orders/order.service.js';
import { idParam, optionalRange, param, rangeOf, rangeQuery } from './admin.common.js';
import { REFUND_TRANSITIONS, refundableAmount } from './admin.utils.js';

export const paymentsRouter = Router();

// ── Reconciliation ──

const paymentQuery = paginationQuery.merge(rangeQuery).extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
  type: z.enum(PAYMENT_TYPES).optional(),
  sourceType: z.enum(SOURCE_TYPES).optional(),
  shopId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  /** Only rows where the received amount differs from the order amount. */
  mismatch: z.enum(['true', 'false']).optional(),
});

paymentsRouter.get('/payments', requirePermission(PERMISSIONS.PAYMENT_RECONCILE), validate({ query: paymentQuery }), async (req, res) => {
  const q = query<z.infer<typeof paymentQuery>>(req);
  const where: Prisma.PaymentTransactionWhereInput = {};
  const orderWhere: Prisma.OrderWhereInput = {};
  if (q.status) where.status = q.status;
  if (q.type) where.type = q.type;
  if (q.sourceType) orderWhere.sourceType = q.sourceType;
  if (q.shopId) orderWhere.shopId = q.shopId;
  if (q.warehouseId) orderWhere.warehouseId = q.warehouseId;
  const range = optionalRange(q);
  if (range) where.createdAt = range;
  if (q.q) {
    where.OR = [
      { order: { orderNumber: { contains: q.q.toUpperCase() } } },
      { customerReference: { contains: q.q } },
      { verifications: { some: { transactionRef: { contains: q.q } } } },
    ];
  }
  if (Object.keys(orderWhere).length) where.order = orderWhere;
  if (q.mismatch === 'true') {
    // Column-to-column comparison via a Prisma field reference.
    const amount = prisma.paymentTransaction.fields.amountPaise;
    where.AND = [{ OR: [{ receivedPaise: { lt: amount } }, { receivedPaise: { gt: amount } }] }];
  }
  const [rows, total] = await Promise.all([
    prisma.paymentTransaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        order: { select: { id: true, orderNumber: true, sourceType: true, status: true, customer: { select: { fullName: true } }, shop: { select: { name: true } }, warehouse: { select: { name: true } } } },
        paymentMethod: { select: { merchantName: true, provider: true } },
        verifications: { orderBy: { createdAt: 'desc' }, take: 1, include: { actor: { select: { fullName: true } } } },
      },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.paymentTransaction.count({ where }),
  ]);
  paged(
    res,
    rows.map((p) => {
      const v = p.verifications[0];
      return {
        id: p.id,
        orderId: p.orderId,
        orderNumber: p.order.orderNumber,
        orderStatus: p.order.status,
        customerName: p.order.customer.fullName,
        sourceType: p.order.sourceType,
        sourceName: p.order.shop?.name ?? p.order.warehouse?.name ?? '',
        type: p.type,
        status: p.status,
        amountPaise: p.amountPaise,
        receivedPaise: p.receivedPaise,
        differencePaise: p.receivedPaise - p.amountPaise,
        customerReference: p.customerReference,
        merchantName: p.paymentMethod?.merchantName ?? null,
        provider: p.paymentMethod?.provider ?? null,
        lastVerification: v
          ? { action: v.action, actorName: v.actor.fullName, actorRole: v.actorRole, amountPaise: v.amountPaise, transactionRef: v.transactionRef, reason: v.reason, at: v.createdAt.toISOString() }
          : null,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      };
    }),
    q.page,
    q.pageSize,
    total,
  );
});

/** Totals per status and per source for payments created in range, plus COD cash currently held by riders. */
paymentsRouter.get('/payments/summary', requirePermission(PERMISSIONS.PAYMENT_RECONCILE), validate({ query: rangeQuery }), async (req, res) => {
  const r = rangeOf(query<z.infer<typeof rangeQuery>>(req));
  const where = { createdAt: { gte: r.from, lt: r.to } };
  const [byStatus, byType, bySource, riders] = await Promise.all([
    prisma.paymentTransaction.groupBy({ by: ['status'], where, _count: true, _sum: { amountPaise: true, receivedPaise: true } }),
    prisma.paymentTransaction.groupBy({ by: ['type'], where, _count: true, _sum: { amountPaise: true, receivedPaise: true } }),
    prisma.$queryRaw<Array<{ sourceType: string; sourceId: string; sourceName: string; count: bigint; amount: bigint; received: bigint }>>`
      SELECT o."sourceType"::text AS "sourceType", COALESCE(o."shopId", o."warehouseId") AS "sourceId",
        COALESCE(s.name, w.name) AS "sourceName", COUNT(*)::bigint AS count,
        SUM(p."amountPaise")::bigint AS amount, SUM(p."receivedPaise")::bigint AS received
      FROM "PaymentTransaction" p JOIN "Order" o ON o.id = p."orderId"
      LEFT JOIN "Shop" s ON s.id = o."shopId" LEFT JOIN "Warehouse" w ON w.id = o."warehouseId"
      WHERE p."createdAt" >= ${r.from} AND p."createdAt" < ${r.to}
      GROUP BY 1, 2, 3 ORDER BY amount DESC`,
    prisma.deliveryPartner.findMany({
      where: { cashInHandPaise: { gt: 0 } },
      orderBy: { cashInHandPaise: 'desc' },
      include: { user: { select: { fullName: true, phone: true } } },
    }),
  ]);
  const totals = byStatus.reduce(
    (acc, s) => ({ count: acc.count + s._count, amountPaise: acc.amountPaise + (s._sum.amountPaise ?? 0), receivedPaise: acc.receivedPaise + (s._sum.receivedPaise ?? 0) }),
    { count: 0, amountPaise: 0, receivedPaise: 0 },
  );
  ok(res, {
    range: { from: r.from.toISOString(), to: r.to.toISOString() },
    totals: { ...totals, outstandingPaise: Math.max(0, totals.amountPaise - totals.receivedPaise) },
    byStatus: byStatus.map((s) => ({ status: s.status, count: s._count, amountPaise: s._sum.amountPaise ?? 0, receivedPaise: s._sum.receivedPaise ?? 0 })),
    byType: byType.map((s) => ({ type: s.type, count: s._count, amountPaise: s._sum.amountPaise ?? 0, receivedPaise: s._sum.receivedPaise ?? 0 })),
    bySource: bySource.map((s) => ({ sourceType: s.sourceType, sourceId: s.sourceId, sourceName: s.sourceName, count: Number(s.count), amountPaise: Number(s.amount), receivedPaise: Number(s.received) })),
    codCashInHand: riders.map((d) => ({ partnerId: d.userId, name: d.user.fullName, phone: d.user.phone, cashInHandPaise: d.cashInHandPaise, isOnline: d.isOnline })),
    codCashInHandTotalPaise: riders.reduce((a, d) => a + d.cashInHandPaise, 0),
  });
});

// ── Refunds ──

const refundQuery = paginationQuery.merge(rangeQuery).extend({ status: z.enum(REFUND_STATUSES).optional() });

async function processedRefunds(orderId: string, exceptId?: string, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const agg = await db.refund.aggregate({ where: { orderId, status: 'PROCESSED', ...(exceptId ? { id: { not: exceptId } } : {}) }, _sum: { amountPaise: true } });
  return agg._sum.amountPaise ?? 0;
}

paymentsRouter.get('/refunds', requirePermission(PERMISSIONS.REFUND_MANAGE), validate({ query: refundQuery }), async (req, res) => {
  const q = query<z.infer<typeof refundQuery>>(req);
  const where: Prisma.RefundWhereInput = {};
  if (q.status) where.status = q.status;
  const range = optionalRange(q);
  if (range) where.createdAt = range;
  if (q.q) where.OR = [{ order: { orderNumber: { contains: q.q.toUpperCase() } } }, { reference: { contains: q.q } }, { order: { customer: { fullName: { contains: q.q, mode: 'insensitive' } } } }];
  const [rows, total] = await Promise.all([
    prisma.refund.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            paymentType: true,
            paymentStatus: true,
            totalPaise: true,
            customer: { select: { fullName: true, phone: true } },
            payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { receivedPaise: true, status: true } },
          },
        },
      },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.refund.count({ where }),
  ]);
  const userIds = [...new Set(rows.flatMap((r) => [r.requestedById, r.processedById]).filter((v): v is string => !!v))];
  const names = new Map((await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  const orderIds = [...new Set(rows.map((r) => r.orderId))];
  const processed = await prisma.refund.groupBy({ by: ['orderId'], where: { orderId: { in: orderIds }, status: 'PROCESSED' }, _sum: { amountPaise: true } });
  const processedMap = new Map(processed.map((p) => [p.orderId, p._sum.amountPaise ?? 0]));
  paged(
    res,
    rows.map((r) => {
      const received = r.order.payments[0]?.receivedPaise ?? 0;
      return {
        id: r.id,
        orderId: r.orderId,
        orderNumber: r.order.orderNumber,
        orderStatus: r.order.status,
        orderTotalPaise: r.order.totalPaise,
        paymentType: r.order.paymentType,
        paymentStatus: r.order.paymentStatus,
        customerName: r.order.customer.fullName,
        customerPhone: r.order.customer.phone,
        amountPaise: r.amountPaise,
        reason: r.reason,
        status: r.status,
        method: r.method,
        reference: r.reference,
        requestedByName: names.get(r.requestedById) ?? null,
        processedByName: r.processedById ? names.get(r.processedById) ?? null : null,
        processedAt: iso(r.processedAt),
        createdAt: r.createdAt.toISOString(),
        receivedPaise: received,
        refundablePaise: refundableAmount(received, (processedMap.get(r.orderId) ?? 0) - (r.status === 'PROCESSED' ? r.amountPaise : 0)),
      };
    }),
    q.page,
    q.pageSize,
    total,
  );
});

const createRefundBody = refundRequestSchema.extend({ orderId: z.string().uuid() });

/** Opens a refund manually (e.g. damaged item reported to support). Cancellations open one automatically. */
paymentsRouter.post('/refunds', requirePermission(PERMISSIONS.REFUND_MANAGE), validate({ body: createRefundBody }), async (req, res) => {
  const ctx = auth(req);
  const { orderId, amountPaise, reason } = req.body as z.infer<typeof createRefundBody>;
  const refund = await tx(async (db) => {
    const order = await db.order.findUnique({ where: { id: orderId }, include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } } });
    if (!order) throw notFound('Order');
    const received = order.payments[0]?.receivedPaise ?? 0;
    const open = await db.refund.aggregate({ where: { orderId, status: { in: ['REQUESTED', 'APPROVED', 'PROCESSED'] } }, _sum: { amountPaise: true } });
    const available = refundableAmount(received, open._sum.amountPaise ?? 0);
    if (amountPaise > available) throw unprocessable(`At most ₹${(available / 100).toFixed(2)} can be refunded on this order`, 'REFUND_EXCEEDS_RECEIVED', { availablePaise: available });
    const r = await db.refund.create({ data: { orderId, amountPaise, reason, requestedById: ctx.userId } });
    await audit({ req, action: 'REFUND_REQUESTED', entityType: 'Refund', entityId: r.id, after: { orderId, amountPaise, reason } }, db);
    return r;
  });
  ok(res, refund, 201);
});

const refundDecisionBody = refundDecisionSchema
  .extend({ note: z.string().trim().max(500).optional() })
  .refine((v) => v.status !== 'REJECTED' || (v.note && v.note.length >= 5), { message: 'Give a reason for rejecting', path: ['note'] })
  .refine((v) => v.status !== 'PROCESSED' || !!v.method, { message: 'Choose how the money was returned', path: ['method'] });

/**
 * Approve / reject / mark processed. A refund can never exceed the money received minus refunds already processed.
 * Processing the full received amount marks the payment and the order REFUNDED.
 */
paymentsRouter.post('/refunds/:id/decision', requirePermission(PERMISSIONS.REFUND_MANAGE), validate({ params: idParam, body: refundDecisionBody }), async (req, res) => {
  const ctx = auth(req);
  const id = param(req, 'id');
  const body = req.body as z.infer<typeof refundDecisionBody>;
  const result = await tx(async (db) => {
    const r = await db.refund.findUnique({ where: { id }, include: { order: { include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } } } } });
    if (!r) throw notFound('Refund');
    if (!REFUND_TRANSITIONS[r.status]?.includes(body.status)) throw conflict(`A ${r.status.toLowerCase()} refund cannot be ${body.status.toLowerCase()}`, 'INVALID_TRANSITION');
    const payment = r.order.payments[0];
    const received = payment?.receivedPaise ?? 0;
    const already = await processedRefunds(r.orderId, r.id, db);
    const available = refundableAmount(received, already);
    if (body.status !== 'REJECTED' && r.amountPaise > available) {
      throw unprocessable(`Only ₹${(available / 100).toFixed(2)} of the received amount can still be refunded`, 'REFUND_EXCEEDS_RECEIVED', { availablePaise: available });
    }
    const res = await db.refund.updateMany({
      where: { id, status: r.status },
      data: {
        status: body.status as RefundStatus,
        method: body.method ?? r.method,
        reference: body.reference ?? r.reference,
        processedById: ctx.userId,
        processedAt: body.status === 'PROCESSED' ? new Date() : r.processedAt,
      },
    });
    if (res.count === 0) throw conflict('This refund was just updated by someone else', 'CONCURRENT_UPDATE');
    let fullyRefunded = false;
    if (body.status === 'PROCESSED' && payment) {
      fullyRefunded = already + r.amountPaise >= received;
      if (fullyRefunded && payment.status !== 'REFUNDED' && canTransitionPayment(payment.status, 'REFUNDED')) {
        await db.paymentTransaction.update({ where: { id: payment.id }, data: { status: 'REFUNDED' } });
        await db.order.update({ where: { id: r.orderId }, data: { paymentStatus: 'REFUNDED' } });
      }
    }
    await audit(
      {
        req,
        action: `REFUND_${body.status}`,
        entityType: 'Refund',
        entityId: id,
        before: { status: r.status },
        after: { status: body.status, method: body.method ?? null, reference: body.reference ?? null, note: body.note ?? null, amountPaise: r.amountPaise, fullyRefunded },
      },
      db,
    );
    return { refund: await db.refund.findUniqueOrThrow({ where: { id } }), order: r.order, fullyRefunded };
  });
  const { refund, order } = result;
  const copy = {
    APPROVED: `Your refund of ₹${(refund.amountPaise / 100).toFixed(2)} for ${order.orderNumber} is approved.`,
    REJECTED: `Your refund request for ${order.orderNumber} was not approved: ${body.note ?? ''}`,
    PROCESSED: `₹${(refund.amountPaise / 100).toFixed(2)} for ${order.orderNumber} has been refunded${refund.method ? ` via ${refund.method.toLowerCase().replace('_', ' ')}` : ''}${refund.reference ? ` (ref ${refund.reference})` : ''}.`,
  }[body.status];
  void notify(order.customerId, 'REFUND_UPDATE', 'Refund update', copy, { orderId: order.id, refundId: refund.id, url: `/orders/${order.id}` });
  if (result.fullyRefunded) emit(orderRooms(order), SOCKET_EVENTS.PAYMENT_UPDATED, { orderId: order.id, status: 'REFUNDED' });
  ok(res, { ...refund, processedAt: iso(refund.processedAt), fullyRefunded: result.fullyRefunded });
});
