import type { Prisma } from '@prisma/client';
import type { ReviewDTO } from '@santhe/shared';
import { prisma, tx, type Tx } from '../../lib/prisma.js';
import { badRequest, conflict, notFound, unprocessable } from '../../lib/errors.js';
import { toReviewDTO } from '../catalog/catalog.service.js';

export interface ReviewInput {
  orderId: string;
  productId?: string | null;
  shopId?: string | null;
  rating: number;
  comment?: string | null;
}

/** Recompute the denormalised rating + ratingCount from visible reviews (same transaction as the write). */
async function recompute(db: Tx, target: { productId?: string | null; shopId?: string | null }) {
  if (target.productId) {
    const agg = await db.review.aggregate({ where: { productId: target.productId, isHidden: false }, _avg: { rating: true }, _count: { _all: true } });
    await db.product.update({
      where: { id: target.productId },
      data: { rating: Math.round((agg._avg.rating ?? 0) * 100) / 100, ratingCount: agg._count._all },
    });
  }
  if (target.shopId) {
    const agg = await db.review.aggregate({ where: { shopId: target.shopId, isHidden: false }, _avg: { rating: true }, _count: { _all: true } });
    await db.shop.update({
      where: { id: target.shopId },
      data: { rating: Math.round((agg._avg.rating ?? 0) * 100) / 100, ratingCount: agg._count._all },
    });
  }
}

/**
 * Only the customer of a DELIVERED order may review it.
 *  - productId must be one of the order's items; shopId must be the order's shop.
 *  - one review per (user, order, product); one shop review per (user, order).
 */
export async function createReview(userId: string, input: ReviewInput): Promise<ReviewDTO> {
  if (!input.productId && !input.shopId) throw badRequest('Choose a product or the shop to review', undefined, 'VALIDATION_ERROR');

  const order = await prisma.order.findFirst({
    where: { id: input.orderId, customerId: userId },
    select: { id: true, status: true, shopId: true, items: { select: { variant: { select: { productId: true } } } } },
  });
  if (!order) throw notFound('Order');
  if (order.status !== 'DELIVERED') throw unprocessable('You can review an order after it is delivered', 'NOT_DELIVERED');
  if (input.productId && !order.items.some((i) => i.variant.productId === input.productId)) {
    throw unprocessable('This product is not part of the order', 'PRODUCT_NOT_IN_ORDER');
  }
  if (input.shopId && order.shopId !== input.shopId) throw unprocessable('This order was not from that shop', 'SHOP_NOT_IN_ORDER');

  try {
    return await tx(async (db) => {
      // NULL productId never collides on the unique index, so shop-only reviews are checked explicitly.
      const existing = await db.review.findFirst({
        where: { userId, orderId: order.id, productId: input.productId ?? null, ...(input.productId ? {} : { shopId: input.shopId }) },
        select: { id: true },
      });
      if (existing) throw conflict('You have already reviewed this', 'ALREADY_REVIEWED');
      const review = await db.review.create({
        data: {
          userId,
          orderId: order.id,
          productId: input.productId ?? null,
          shopId: input.shopId ?? null,
          rating: input.rating,
          comment: input.comment?.trim() || null,
        },
        include: { user: { select: { fullName: true } } },
      });
      await recompute(db, review);
      return toReviewDTO(review);
    });
  } catch (err) {
    if ((err as Prisma.PrismaClientKnownRequestError)?.code === 'P2002') throw conflict('You have already reviewed this', 'ALREADY_REVIEWED');
    throw err;
  }
}

export async function listReviews(filter: { productId?: string; shopId?: string }, page: number, pageSize: number) {
  const where: Prisma.ReviewWhereInput = { isHidden: false, ...(filter.productId ? { productId: filter.productId } : { shopId: filter.shopId }) };
  const [rows, total] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { fullName: true } } },
    }),
    prisma.review.count({ where }),
  ]);
  return { items: rows.map(toReviewDTO), total };
}

/**
 * What the customer can review on one of their orders, and what they already reviewed.
 * (OrderItemDTO carries no productId, so the review prompt needs this.)
 */
export async function reviewTargets(userId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, customerId: userId },
    select: {
      id: true,
      status: true,
      shop: { select: { id: true, name: true, nameKn: true } },
      items: { select: { variant: { select: { product: { select: { id: true, slug: true, name: true, nameKn: true, images: true } } } } } },
    },
  });
  if (!order) throw notFound('Order');
  const reviews = await prisma.review.findMany({ where: { userId, orderId }, select: { productId: true, shopId: true, rating: true } });
  const byProduct = new Map(reviews.filter((r) => r.productId).map((r) => [r.productId!, r.rating]));
  const shopRating = reviews.find((r) => !r.productId && r.shopId)?.rating ?? null;
  const seen = new Set<string>();
  const products = [];
  for (const i of order.items) {
    const p = i.variant.product;
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    products.push({ productId: p.id, slug: p.slug, name: p.name, nameKn: p.nameKn, imageUrl: p.images[0] ?? null, myRating: byProduct.get(p.id) ?? null });
  }
  return {
    orderId: order.id,
    canReview: order.status === 'DELIVERED',
    shop: order.shop ? { shopId: order.shop.id, name: order.shop.name, nameKn: order.shop.nameKn, myRating: shopRating } : null,
    products,
  };
}
