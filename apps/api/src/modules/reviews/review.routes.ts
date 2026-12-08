import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, reviewSchema } from '@santhe/shared';
import { auth, requireAuth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, paged, query } from '../../lib/http.js';
import { createReview, listReviews, reviewTargets } from './review.service.js';

export const reviewRouter = Router();

const listQuery = z
  .object({
    productId: z.string().uuid().optional(),
    shopId: z.string().uuid().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
  })
  .refine((v) => !!v.productId !== !!v.shopId, { message: 'Pass either productId or shopId', path: ['productId'] });

type ListQ = z.infer<typeof listQuery>;

/** Public: visible reviews for a product or a shop. */
reviewRouter.get('/', validate({ query: listQuery }), async (req, res) => {
  const q = query<ListQ>(req);
  const { items, total } = await listReviews(q, q.page, q.pageSize);
  paged(res, items, q.page, q.pageSize, total);
});

/** Reviewable products/shop of one of the signed-in customer's orders, with their existing ratings. */
reviewRouter.get('/orders/:orderId', requireAuth, validate({ params: z.object({ orderId: z.string().uuid() }) }), async (req, res) => {
  ok(res, await reviewTargets(auth(req).userId, req.params.orderId as string));
});

reviewRouter.post('/', requireAuth, requirePermission(PERMISSIONS.REVIEW_CREATE), validate({ body: reviewSchema }), async (req, res) => {
  ok(res, await createReview(auth(req).userId, req.body), 201);
});
