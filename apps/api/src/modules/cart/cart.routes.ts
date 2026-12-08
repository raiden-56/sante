import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, applyCouponSchema, cartItemSchema, cartQuery } from '@santhe/shared';
import { auth, requireAuth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, query } from '../../lib/http.js';
import { applyCoupon, listCarts, removeCartItem, resolvePoint, setCartItem, setSavedForLater } from './cart.service.js';

export const cartRouter = Router();
cartRouter.use(requireAuth, requirePermission(PERMISSIONS.CART_MANAGE_OWN));

type CartQ = z.infer<typeof cartQuery>;

cartRouter.get('/', validate({ query: cartQuery }), async (req, res) => {
  const ctx = auth(req);
  const point = await resolvePoint(ctx.userId, query<CartQ>(req));
  ok(res, await listCarts(ctx.userId, point));
});

cartRouter.put('/items', validate({ body: cartItemSchema, query: cartQuery }), async (req, res) => {
  const ctx = auth(req);
  await setCartItem(ctx.userId, req.body);
  ok(res, await listCarts(ctx.userId, await resolvePoint(ctx.userId, query<CartQ>(req))));
});

cartRouter.patch(
  '/items/:id',
  validate({ body: z.object({ savedForLater: z.boolean() }), params: z.object({ id: z.string().uuid() }), query: cartQuery }),
  async (req, res) => {
    const ctx = auth(req);
    await setSavedForLater(ctx.userId, req.params.id as string, req.body.savedForLater);
    ok(res, await listCarts(ctx.userId, await resolvePoint(ctx.userId, query<CartQ>(req))));
  },
);

cartRouter.delete('/items/:id', validate({ params: z.object({ id: z.string().uuid() }), query: cartQuery }), async (req, res) => {
  const ctx = auth(req);
  await removeCartItem(ctx.userId, req.params.id as string);
  ok(res, await listCarts(ctx.userId, await resolvePoint(ctx.userId, query<CartQ>(req))));
});

cartRouter.post('/coupon', validate({ body: applyCouponSchema, query: cartQuery }), async (req, res) => {
  const ctx = auth(req);
  const point = await resolvePoint(ctx.userId, query<CartQ>(req));
  ok(res, await applyCoupon(ctx.userId, req.body.cartId, req.body.code, point));
});
