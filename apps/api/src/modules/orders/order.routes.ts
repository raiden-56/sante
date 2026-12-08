import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import {
  PERMISSIONS,
  cancelOrderSchema,
  checkoutSchema,
  markItemsSchema,
  orderListQuery,
  orderTransitionSchema,
  ACTIVE_ORDER_STATUSES,
} from '@santhe/shared';
import { auth, requireAuth, requirePermission, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma } from '../../lib/prisma.js';
import { forbidden } from '../../lib/errors.js';
import { checkout, markItems, transitionOrder } from './order.service.js';
import { loadOrderFor, toOrderDetail, toOrderSummary } from './order.mapper.js';
import { reassign, offerToNextRider } from '../delivery/delivery.service.js';
import { setCartItem } from '../cart/cart.service.js';
import { renderInvoice } from './invoice.js';

export const orderRouter = Router();
orderRouter.use(requireAuth);

const idParam = z.object({ id: z.string().uuid() });

/** Customer checkout. 201 on create, 200 when an idempotent retry returns the existing order. */
orderRouter.post('/checkout', requirePermission(PERMISSIONS.ORDER_CREATE), validate({ body: checkoutSchema }), async (req, res) => {
  const result = await checkout(auth(req), req.body, req);
  ok(res, result.order, result.replayed ? 200 : 201);
});

/** The signed-in customer's own orders. Store/rider/admin lists live in their modules. */
orderRouter.get('/', requirePermission(PERMISSIONS.ORDER_READ_OWN), validate({ query: orderListQuery }), async (req, res) => {
  const ctx = auth(req);
  const q = query<z.infer<typeof orderListQuery>>(req);
  const where: Prisma.OrderWhereInput = { customerId: ctx.userId };
  if (q.status) where.status = q.status;
  else if (q.scope === 'active') where.status = { in: ACTIVE_ORDER_STATUSES };
  else if (q.scope === 'completed') where.status = 'DELIVERED';
  else if (q.scope === 'cancelled') where.status = { in: ['CANCELLED', 'REJECTED'] };
  const [rows, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { placedAt: 'desc' },
      ...pageArgs(q.page, q.pageSize),
      include: { shop: { select: { name: true } }, warehouse: { select: { name: true } }, _count: { select: { items: true } } },
    }),
    prisma.order.count({ where }),
  ]);
  paged(res, rows.map(toOrderSummary), q.page, q.pageSize, total);
});

orderRouter.get('/:id', validate({ params: idParam }), async (req, res) => {
  const { order, relation } = await loadOrderFor(auth(req), req.params.id as string);
  let bins: Map<string, string | null> | undefined;
  if (order.warehouseId && relation !== 'CUSTOMER') {
    const inv = await prisma.warehouseInventory.findMany({
      where: { warehouseId: order.warehouseId, variantId: { in: order.items.map((i) => i.variantId) } },
      select: { variantId: true, binLocation: true },
    });
    bins = new Map(inv.map((i) => [i.variantId, i.binLocation]));
  }
  ok(res, toOrderDetail(order, relation, bins));
});

orderRouter.get('/:id/invoice', validate({ params: idParam }), async (req, res) => {
  const { order, relation } = await loadOrderFor(auth(req), req.params.id as string);
  res.type('html').send(renderInvoice(toOrderDetail(order, relation)));
});

orderRouter.post('/:id/transition', validate({ params: idParam, body: orderTransitionSchema }), async (req, res) => {
  ok(res, await transitionOrder(auth(req), req.params.id as string, req.body.to, { note: req.body.note, prepMinutes: req.body.prepMinutes, req }));
});

orderRouter.post('/:id/cancel', validate({ params: idParam, body: cancelOrderSchema }), async (req, res) => {
  ok(res, await transitionOrder(auth(req), req.params.id as string, 'CANCELLED', { reason: req.body.reason, req }));
});

orderRouter.post('/:id/items', validate({ params: idParam, body: markItemsSchema }), async (req, res) => {
  ok(res, await markItems(auth(req), req.params.id as string, req.body.items));
});

/** Copy a past order's items back into the cart of the same source (skipping unavailable lines). */
orderRouter.post('/:id/reorder', validate({ params: idParam }), async (req, res) => {
  const ctx = auth(req);
  const { order, relation } = await loadOrderFor(ctx, req.params.id as string);
  if (relation !== 'CUSTOMER') throw forbidden();
  const skipped: string[] = [];
  for (const item of order.items) {
    try {
      await setCartItem(ctx.userId, {
        sourceType: order.sourceType,
        sourceId: (order.shopId ?? order.warehouseId)!,
        variantId: item.variantId,
        quantity: item.quantity,
      });
    } catch {
      skipped.push(item.productName);
    }
  }
  ok(res, { skipped });
});

/** Store asks for a rider again (e.g. nobody was online when the order was packed). */
orderRouter.post('/:id/request-rider', validate({ params: idParam }), async (req, res) => {
  const { relation } = await loadOrderFor(auth(req), req.params.id as string);
  if (!['RETAILER', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'SUPER_ADMIN'].includes(relation)) throw forbidden();
  const a = await offerToNextRider(req.params.id as string);
  ok(res, { offered: !!a });
});

// Reassignment changes who handles goods and money, so it is limited to super admins (support agents can read orders only).
orderRouter.post(
  '/:id/reassign',
  requireRole('SUPER_ADMIN'),
  validate({ params: idParam, body: z.object({ partnerId: z.string().uuid().optional(), reason: z.string().trim().min(5).max(300) }) }),
  async (req, res) => {
    const a = await reassign(auth(req), req.params.id as string, req.body.partnerId, req.body.reason, req);
    ok(res, { offered: !!a });
  },
);
