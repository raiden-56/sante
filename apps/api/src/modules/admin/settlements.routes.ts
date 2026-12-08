import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { PERMISSIONS, paginationQuery } from '@santhe/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { iso, ok, pageArgs, query } from '../../lib/http.js';
import { prisma, tx } from '../../lib/prisma.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { notify } from '../notifications/notify.js';
import { generateSettlements } from '../retailers/settlement.service.js';
import { DAY_MS, SETTLEMENT_TRANSITIONS } from './admin.utils.js';
import { idParam, optionalRange, param, rangeQuery } from './admin.common.js';

export const settlementsRouter = Router();
const canManage = requirePermission(PERMISSIONS.SETTLEMENT_MANAGE);

const listQuery = paginationQuery.merge(rangeQuery).extend({
  status: z.enum(['PENDING', 'PROCESSING', 'PAID', 'ON_HOLD']).optional(),
  shopId: z.string().uuid().optional(),
});

settlementsRouter.get('/settlements', canManage, validate({ query: listQuery }), async (req, res) => {
  const q = query<z.infer<typeof listQuery>>(req);
  const where: Prisma.RetailerSettlementWhereInput = {};
  if (q.status) where.status = q.status;
  if (q.shopId) where.shopId = q.shopId;
  const range = optionalRange(q);
  if (range) where.periodStart = range;
  if (q.q) where.OR = [{ shop: { name: { contains: q.q, mode: 'insensitive' } } }, { reference: { contains: q.q } }];
  const [rows, total, sums] = await Promise.all([
    prisma.retailerSettlement.findMany({
      where,
      orderBy: [{ periodStart: 'desc' }, { netPaise: 'desc' }],
      include: { shop: { select: { id: true, name: true, code: true } }, _count: { select: { commissions: true } } },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.retailerSettlement.count({ where }),
    prisma.retailerSettlement.groupBy({ by: ['status'], where, _sum: { netPaise: true }, _count: true }),
  ]);
  res.json({
    data: rows.map((s) => ({
      id: s.id,
      shopId: s.shopId,
      shopName: s.shop.name,
      shopCode: s.shop.code,
      periodStart: s.periodStart.toISOString(),
      periodEnd: s.periodEnd.toISOString(),
      grossPaise: s.grossPaise,
      commissionPaise: s.commissionPaise,
      adjustmentsPaise: s.adjustmentsPaise,
      netPaise: s.netPaise,
      status: s.status,
      reference: s.reference,
      paidAt: iso(s.paidAt),
      orderCount: s._count.commissions,
      createdAt: s.createdAt.toISOString(),
    })),
    meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
    summary: sums.map((s) => ({ status: s.status, count: s._count, netPaise: s._sum.netPaise ?? 0 })),
  });
});

settlementsRouter.get('/settlements/:id', canManage, validate({ params: idParam }), async (req, res) => {
  const s = await prisma.retailerSettlement.findUnique({
    where: { id: param(req, 'id') },
    include: {
      shop: { select: { id: true, name: true, code: true, owner: { select: { bankIfsc: true, bankHolder: true, bankAccountNo: true } } } },
      commissions: { include: { order: { select: { id: true, orderNumber: true, totalPaise: true, itemsTotalPaise: true, deliveredAt: true } } }, orderBy: { createdAt: 'asc' } },
    },
  });
  if (!s) throw notFound('Settlement');
  const acct = s.shop.owner.bankAccountNo;
  ok(res, {
    ...s,
    shop: { id: s.shop.id, name: s.shop.name, code: s.shop.code, bank: { ifsc: s.shop.owner.bankIfsc, holder: s.shop.owner.bankHolder, accountMasked: acct ? `••••${acct.slice(-4)}` : null } },
    commissions: s.commissions.map((c) => ({
      id: c.id,
      orderId: c.orderId,
      orderNumber: c.order.orderNumber,
      deliveredAt: iso(c.order.deliveredAt),
      basePaise: c.basePaise,
      rateBps: c.rateBps,
      amountPaise: c.amountPaise,
      orderTotalPaise: c.order.totalPaise,
    })),
  });
});

const generateBody = z
  .object({ periodStart: z.coerce.date(), periodEnd: z.coerce.date() })
  .refine((v) => v.periodEnd > v.periodStart, { message: 'Period end must be after the start', path: ['periodEnd'] })
  .refine((v) => v.periodEnd.getTime() - v.periodStart.getTime() <= 92 * DAY_MS, { message: 'A settlement period can be at most 92 days', path: ['periodEnd'] });

/** Builds settlements for delivered shop orders in [periodStart, periodEnd). Idempotent per period. */
settlementsRouter.post('/settlements/generate', canManage, validate({ body: generateBody }), async (req, res) => {
  const { periodStart, periodEnd } = req.body as z.infer<typeof generateBody>;
  if (periodEnd.getTime() > Date.now() + 60_000) throw unprocessable('The period cannot end in the future', 'PERIOD_IN_FUTURE');
  const created = await generateSettlements(periodStart, periodEnd);
  await audit({ req, action: 'SETTLEMENTS_GENERATED', entityType: 'RetailerSettlement', entityId: `${periodStart.toISOString()}..${periodEnd.toISOString()}`, after: { created } });
  ok(res, { created, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString() });
});

const payBody = z.object({ reference: z.string().trim().min(4, 'Enter the bank / UPI reference').max(60), note: z.string().trim().max(300).optional() });

settlementsRouter.post('/settlements/:id/pay', canManage, validate({ params: idParam, body: payBody }), async (req, res) => {
  const id = param(req, 'id');
  const { reference, note } = req.body as z.infer<typeof payBody>;
  const s = await tx(async (db) => {
    const cur = await db.retailerSettlement.findUnique({ where: { id }, include: { shop: { select: { ownerId: true, name: true } } } });
    if (!cur) throw notFound('Settlement');
    if (!SETTLEMENT_TRANSITIONS[cur.status]?.includes('PAID')) throw conflict('This settlement is already paid', 'ALREADY_PAID');
    const r = await db.retailerSettlement.updateMany({ where: { id, status: cur.status }, data: { status: 'PAID', reference, paidAt: new Date() } });
    if (r.count === 0) throw conflict('This settlement was just updated by someone else', 'CONCURRENT_UPDATE');
    await audit({ req, action: 'SETTLEMENT_PAID', entityType: 'RetailerSettlement', entityId: id, before: { status: cur.status }, after: { status: 'PAID', reference, note: note ?? null, netPaise: cur.netPaise } }, db);
    return { ...cur, reference };
  });
  void notify(s.shop.ownerId, 'SHOP_DECISION', 'Settlement paid', `₹${(s.netPaise / 100).toFixed(2)} for ${s.shop.name} has been paid (ref ${reference}).`, { settlementId: id, url: '/retailer/settlements' });
  ok(res, { id, status: 'PAID', reference });
});

const statusBody = z.object({ status: z.enum(['PENDING', 'PROCESSING', 'ON_HOLD']), reason: z.string().trim().min(5).max(500) });

settlementsRouter.patch('/settlements/:id/status', canManage, validate({ params: idParam, body: statusBody }), async (req, res) => {
  const id = param(req, 'id');
  const { status, reason } = req.body as z.infer<typeof statusBody>;
  await tx(async (db) => {
    const cur = await db.retailerSettlement.findUnique({ where: { id } });
    if (!cur) throw notFound('Settlement');
    if (!SETTLEMENT_TRANSITIONS[cur.status]?.includes(status)) throw conflict(`A ${cur.status.toLowerCase()} settlement cannot move to ${status.toLowerCase()}`, 'INVALID_TRANSITION');
    const r = await db.retailerSettlement.updateMany({ where: { id, status: cur.status }, data: { status } });
    if (r.count === 0) throw conflict('This settlement was just updated by someone else', 'CONCURRENT_UPDATE');
    await audit({ req, action: `SETTLEMENT_${status}`, entityType: 'RetailerSettlement', entityId: id, before: { status: cur.status }, after: { status, reason } }, db);
  });
  ok(res, { id, status });
});
