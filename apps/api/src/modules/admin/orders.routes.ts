import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ORDER_STATUSES, PAYMENT_STATUSES, PAYMENT_TYPES, PERMISSIONS, SOURCE_TYPES, paginationQuery } from '@santhe/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { pageArgs, paged, query } from '../../lib/http.js';
import { prisma } from '../../lib/prisma.js';
import { toOrderSummary } from '../orders/order.mapper.js';
import { optionalRange, rangeQuery } from './admin.common.js';

/**
 * Read-only order search for admins and support agents. Actions (cancel, reassign, payment reversal)
 * reuse the order/payment endpoints, which already authorise SUPER_ADMIN; detail is GET /orders/:id.
 */
export const ordersRouter = Router();

const csv = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined))
    .pipe(z.array(z.enum(values)).optional());

const orderQuery = paginationQuery.merge(rangeQuery).extend({
  status: csv(ORDER_STATUSES),
  sourceType: z.enum(SOURCE_TYPES).optional(),
  shopId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  zoneId: z.string().uuid().optional(),
  paymentStatus: csv(PAYMENT_STATUSES),
  paymentType: z.enum(PAYMENT_TYPES).optional(),
  customerId: z.string().uuid().optional(),
  riderId: z.string().uuid().optional(),
  sort: z.enum(['placedAt', 'totalPaise']).default('placedAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
});

ordersRouter.get('/orders', requirePermission(PERMISSIONS.ORDER_MANAGE_ALL), validate({ query: orderQuery }), async (req, res) => {
  const q = query<z.infer<typeof orderQuery>>(req);
  const where: Prisma.OrderWhereInput = {};
  if (q.status?.length) where.status = { in: q.status };
  if (q.sourceType) where.sourceType = q.sourceType;
  if (q.shopId) where.shopId = q.shopId;
  if (q.warehouseId) where.warehouseId = q.warehouseId;
  if (q.zoneId) where.zoneId = q.zoneId;
  if (q.paymentStatus?.length) where.paymentStatus = { in: q.paymentStatus };
  if (q.paymentType) where.paymentType = q.paymentType;
  if (q.customerId) where.customerId = q.customerId;
  if (q.riderId) where.assignments = { some: { partnerId: q.riderId } };
  const range = optionalRange(q);
  if (range) where.placedAt = range;
  if (q.q) {
    const term = q.q.trim();
    where.OR = [
      { orderNumber: { contains: term.toUpperCase() } },
      { customer: { fullName: { contains: term, mode: 'insensitive' } } },
      { contactPhone: { contains: term.replace(/\s/g, '') } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { [q.sort]: q.dir },
      include: {
        shop: { select: { name: true } },
        warehouse: { select: { name: true } },
        customer: { select: { fullName: true } },
        zone: { select: { name: true } },
        _count: { select: { items: true } },
        assignments: {
          where: { status: { in: ['ACCEPTED', 'PICKED_UP', 'DELIVERED'] } },
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: { partner: { include: { user: { select: { fullName: true } } } } },
        },
      },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.order.count({ where }),
  ]);
  paged(
    res,
    rows.map((o) => ({
      ...toOrderSummary(o),
      zoneName: o.zone.name,
      riderName: o.assignments[0]?.partner.user.fullName ?? null,
      cancelReason: o.cancelReason,
    })),
    q.page,
    q.pageSize,
    total,
  );
});
