import type { FulfilmentSourceType } from '@prisma/client';
import {
  calculatePricing,
  type CartDTO,
  type CartItemDTO,
  type LatLng,
  type PricingLine,
  type PricingResult,
} from '@santhe/shared';
import { prisma, type Db } from '../../lib/prisma.js';
import { badRequest, notFound, unprocessable } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { findZoneForPoint, type ZoneWithLocation } from '../locations/zone.service.js';
import { distanceTo, estimateEta, getSource, type FulfilmentSource } from '../orders/source.service.js';
import { checkCoupon } from '../coupons/coupon.service.js';

const cartInclude = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: { variant: { include: { product: { include: { category: true } } } } },
  },
};

type CartWithItems = NonNullable<Awaited<ReturnType<typeof loadCart>>>;

export function loadCart(cartId: string, db: Db = prisma) {
  return db.cart.findUnique({ where: { id: cartId }, include: cartInclude });
}

async function inventoryFor(source: { sourceType: FulfilmentSourceType; id: string }, variantIds: string[], db: Db) {
  const rows =
    source.sourceType === 'SHOP'
      ? await db.shopInventory.findMany({ where: { shopId: source.id, variantId: { in: variantIds } } })
      : await db.warehouseInventory.findMany({ where: { warehouseId: source.id, variantId: { in: variantIds } } });
  return new Map(rows.map((r) => [r.variantId, r]));
}

/** Weighted commission rate: shop override, else each line's category rate. */
export function commissionBpsFor(source: FulfilmentSource, lines: Array<PricingLine & { categoryCommissionBps: number }>): number {
  if (source.sourceType === 'WAREHOUSE') return 0;
  if (source.commissionBps != null) return source.commissionBps;
  const total = lines.reduce((s, l) => s + l.unitPricePaise * l.quantity, 0);
  if (total === 0) return 0;
  const weighted = lines.reduce((s, l) => s + l.unitPricePaise * l.quantity * l.categoryCommissionBps, 0);
  return Math.round(weighted / total);
}

export interface PricedCart {
  dto: CartDTO;
  source: FulfilmentSource;
  zone: ZoneWithLocation | null;
  pricing: PricingResult | null;
  lines: Array<PricingLine & { categoryCommissionBps: number; productName: string; variantLabel: string }>;
}

/**
 * Prices a cart entirely from database values for a delivery point.
 * Used both for the cart screen and – inside the checkout transaction – for the real order.
 */
export async function priceCart(
  cart: CartWithItems,
  userId: string,
  point: LatLng | null,
  opts: { couponCode?: string | null; db?: Db } = {},
): Promise<PricedCart> {
  const db = opts.db ?? prisma;
  const sourceId = (cart.sourceType === 'SHOP' ? cart.shopId : cart.warehouseId)!;
  const source = await getSource(cart.sourceType, sourceId, db);
  const active = cart.items.filter((i) => !i.savedForLater);
  const inv = await inventoryFor(source, cart.items.map((i) => i.variantId), db);

  const items: CartItemDTO[] = cart.items.map((i) => {
    const row = inv.get(i.variantId);
    const available = row?.availableQty ?? 0;
    const problem: CartItemDTO['problem'] = !row || !row.isListed ? 'UNLISTED' : available === 0 ? 'OUT_OF_STOCK' : available < i.quantity ? 'INSUFFICIENT_STOCK' : null;
    const price = row ? row.pricePaise - Math.round((row.pricePaise * row.discountBps) / 10_000) : i.variant.basePricePaise;
    return {
      id: i.id,
      variantId: i.variantId,
      productId: i.variant.productId,
      productName: i.variant.product.name,
      productNameKn: i.variant.product.nameKn,
      imageUrl: i.variant.product.images[0] ?? null,
      variantLabel: i.variant.label,
      quantity: i.quantity,
      unitMrpPaise: i.variant.mrpPaise,
      unitPricePaise: price,
      availableQty: available,
      savedForLater: i.savedForLater,
      problem,
    };
  });

  const lines = active
    .filter((i) => inv.get(i.variantId)?.isListed)
    .map((i) => {
      const row = inv.get(i.variantId)!;
      return {
        variantId: i.variantId,
        quantity: i.quantity,
        unitMrpPaise: i.variant.mrpPaise,
        unitPricePaise: row.pricePaise,
        discountBps: row.discountBps,
        taxBps: i.variant.product.category.taxBps,
        categoryCommissionBps: i.variant.product.category.commissionBps,
        productName: i.variant.product.name,
        variantLabel: i.variant.label,
      };
    });

  let zone: ZoneWithLocation | null = null;
  let distanceKm: number | null = null;
  let etaMinutes: number | null = null;
  let blockingReason: string | null = null;
  let pricing: PricingResult | null = null;

  if (!point) {
    blockingReason = 'Choose a delivery address';
  } else {
    zone = await findZoneForPoint(point, db);
    distanceKm = distanceTo(source, point);
    const rules = await getSetting('allocation.rules');
    const maxKm = Math.min(source.serviceRadiusKm, rules.maxDistanceKm);
    if (!zone) blockingReason = 'We do not deliver to this location yet';
    else if (distanceKm > maxKm) blockingReason = `${source.name} does not deliver this far (${distanceKm.toFixed(1)} km)`;
    else if (!source.operational) blockingReason = source.closedReason;

    if (zone) {
      const couponCode = opts.couponCode !== undefined ? opts.couponCode : cart.couponCode;
      let coupon = null;
      let couponError: string | null = null;
      if (couponCode) {
        const check = await checkCoupon(couponCode, userId, { sourceType: source.sourceType, shopId: source.shopId }, db);
        if (check.ok) coupon = check.rule;
        else couponError = check.message;
      }
      pricing = calculatePricing({
        lines,
        zone,
        distanceKm,
        coupon,
        commissionBps: commissionBpsFor(source, lines),
        settings: await getSetting('pricing'),
      });
      if (couponError) pricing = { ...pricing, couponError, couponCode: null };
      etaMinutes = await estimateEta(source, distanceKm, db);
      if (!blockingReason && !pricing.meetsMinimumOrder && lines.length > 0) {
        blockingReason = `Add items worth ₹${(pricing.minOrderShortfallPaise / 100).toFixed(0)} more to place this order`;
      }
    }
  }
  if (!blockingReason && items.some((i) => !i.savedForLater && i.problem)) {
    blockingReason = 'Some items are unavailable – update quantities or remove them';
  }
  if (!blockingReason && lines.length === 0) blockingReason = 'Your cart is empty';

  return {
    source,
    zone,
    pricing,
    lines,
    dto: {
      id: cart.id,
      sourceType: cart.sourceType,
      sourceId,
      sourceName: source.name,
      items,
      couponCode: cart.couponCode,
      pricing,
      distanceKm,
      etaMinutes,
      serviceable: !!zone,
      blockingReason,
    },
  };
}

export async function resolvePoint(userId: string, q: { addressId?: string; lat?: number; lng?: number }): Promise<LatLng | null> {
  if (q.addressId) {
    const a = await prisma.customerAddress.findFirst({ where: { id: q.addressId, userId, deletedAt: null } });
    if (!a) throw notFound('Address');
    return { lat: a.lat, lng: a.lng };
  }
  if (q.lat != null && q.lng != null) return { lat: q.lat, lng: q.lng };
  const def = await prisma.customerAddress.findFirst({ where: { userId, deletedAt: null, isDefault: true } });
  return def ? { lat: def.lat, lng: def.lng } : null;
}

export async function listCarts(userId: string, point: LatLng | null): Promise<CartDTO[]> {
  const carts = await prisma.cart.findMany({ where: { userId, items: { some: {} } }, include: cartInclude, orderBy: { updatedAt: 'desc' } });
  const priced = await Promise.all(carts.map((c) => priceCart(c, userId, point)));
  return priced.map((p) => p.dto);
}

/** Set quantity for a variant in the cart of its source. quantity 0 removes the line. */
export async function setCartItem(
  userId: string,
  input: { sourceType: FulfilmentSourceType; sourceId: string; variantId: string; quantity: number },
) {
  const source = await getSource(input.sourceType, input.sourceId);
  if (input.sourceType === 'SHOP') {
    const shop = await prisma.shop.findUnique({ where: { id: input.sourceId }, select: { status: true } });
    if (shop?.status !== 'APPROVED') throw unprocessable('This shop is not accepting orders', 'SOURCE_UNAVAILABLE');
  }
  const inv = await inventoryFor(source, [input.variantId], prisma);
  const row = inv.get(input.variantId);
  if (input.quantity > 0 && (!row || !row.isListed)) throw unprocessable('This item is not sold here', 'NOT_LISTED');
  if (row && input.quantity > row.availableQty) {
    throw unprocessable(`Only ${row.availableQty} left in stock`, 'INSUFFICIENT_STOCK', { availableQty: row.availableQty });
  }

  const key = {
    userId,
    sourceType: input.sourceType,
    shopId: input.sourceType === 'SHOP' ? input.sourceId : null,
    warehouseId: input.sourceType === 'WAREHOUSE' ? input.sourceId : null,
  };
  // Prisma cannot upsert on a compound unique containing NULLs, so find-or-create explicitly.
  let cart = await prisma.cart.findFirst({ where: key });
  if (!cart) {
    if (input.quantity === 0) return null;
    try {
      cart = await prisma.cart.create({ data: key });
    } catch (err) {
      // Two taps at once: the partial unique index lets only one cart exist; use the winner's.
      cart = await prisma.cart.findFirst({ where: key });
      if (!cart) throw err;
    }
  }
  if (input.quantity === 0) {
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id, variantId: input.variantId } });
  } else {
    await prisma.cartItem.upsert({
      where: { cartId_variantId: { cartId: cart.id, variantId: input.variantId } },
      create: { cartId: cart.id, variantId: input.variantId, quantity: input.quantity },
      update: { quantity: input.quantity, savedForLater: false },
    });
  }
  await prisma.cart.update({ where: { id: cart.id }, data: { updatedAt: new Date() } });
  return cart.id;
}

export async function ownedCart(userId: string, cartId: string, db: Db = prisma) {
  const cart = await loadCart(cartId, db);
  if (!cart || cart.userId !== userId) throw notFound('Cart');
  return cart;
}

export async function setSavedForLater(userId: string, itemId: string, saved: boolean) {
  const item = await prisma.cartItem.findUnique({ where: { id: itemId }, include: { cart: true } });
  if (!item || item.cart.userId !== userId) throw notFound('Cart item');
  await prisma.cartItem.update({ where: { id: itemId }, data: { savedForLater: saved } });
}

export async function removeCartItem(userId: string, itemId: string) {
  const item = await prisma.cartItem.findUnique({ where: { id: itemId }, include: { cart: true } });
  if (!item || item.cart.userId !== userId) throw notFound('Cart item');
  await prisma.cartItem.delete({ where: { id: itemId } });
}

export async function applyCoupon(userId: string, cartId: string, code: string | null, point: LatLng | null) {
  const cart = await ownedCart(userId, cartId);
  if (code) {
    const sourceId = (cart.sourceType === 'SHOP' ? cart.shopId : cart.warehouseId)!;
    const check = await checkCoupon(code, userId, { sourceType: cart.sourceType, shopId: cart.sourceType === 'SHOP' ? sourceId : null });
    if (!check.ok) throw badRequest(check.message, undefined, 'COUPON_INVALID');
  }
  const updated = await prisma.cart.update({ where: { id: cartId }, data: { couponCode: code }, include: cartInclude });
  const priced = await priceCart(updated, userId, point);
  if (code && priced.pricing?.couponError) {
    await prisma.cart.update({ where: { id: cartId }, data: { couponCode: null } });
    throw badRequest(priced.pricing.couponError, undefined, 'COUPON_INVALID');
  }
  return priced.dto;
}
