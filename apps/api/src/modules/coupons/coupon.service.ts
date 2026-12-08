import type { FulfilmentSourceType } from '@prisma/client';
import type { CouponRule } from '@santhe/shared';
import { prisma, type Db } from '../../lib/prisma.js';

export type CouponCheck = { ok: true; rule: CouponRule } | { ok: false; message: string };

/** Validates eligibility (dates, scope, usage limits). Order-value rules are applied by the pricing engine. */
export async function checkCoupon(
  code: string,
  userId: string,
  source: { sourceType: FulfilmentSourceType; shopId: string | null },
  db: Db = prisma,
): Promise<CouponCheck> {
  const coupon = await db.coupon.findFirst({ where: { code: code.toUpperCase(), deletedAt: null } });
  const now = new Date();
  if (!coupon || !coupon.isActive) return { ok: false, message: 'This coupon code is not valid' };
  if (coupon.startsAt > now || coupon.endsAt < now) return { ok: false, message: 'This coupon has expired' };
  if (coupon.sourceType && coupon.sourceType !== source.sourceType) {
    return { ok: false, message: coupon.sourceType === 'WAREHOUSE' ? 'Valid only on SANTHE store orders' : 'Valid only on local shop orders' };
  }
  if (coupon.shopId && coupon.shopId !== source.shopId) return { ok: false, message: 'Not valid for this shop' };
  if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) return { ok: false, message: 'This coupon has been fully redeemed' };
  const used = await db.order.count({
    where: { customerId: userId, couponCode: coupon.code, status: { notIn: ['CANCELLED', 'REJECTED'] } },
  });
  if (used >= coupon.perUserLimit) return { ok: false, message: 'You have already used this coupon' };
  return {
    ok: true,
    rule: {
      code: coupon.code,
      type: coupon.type,
      valueBps: coupon.valueBps,
      flatPaise: coupon.flatPaise,
      maxDiscountPaise: coupon.maxDiscountPaise,
      minOrderPaise: coupon.minOrderPaise,
    },
  };
}

/** Atomically consume one global use; fails if the limit was reached concurrently. */
export async function consumeCoupon(code: string, db: Db): Promise<boolean> {
  const coupon = await db.coupon.findUnique({ where: { code } });
  if (!coupon) return false;
  const res = await db.coupon.updateMany({
    where: { code, ...(coupon.usageLimit != null ? { usedCount: { lt: coupon.usageLimit } } : {}) },
    data: { usedCount: { increment: 1 } },
  });
  return res.count === 1;
}

export async function releaseCoupon(code: string, db: Db) {
  await db.coupon.updateMany({ where: { code, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
}
