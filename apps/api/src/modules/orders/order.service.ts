import type { Request } from 'express';
import { Prisma, type OrderStatus } from '@prisma/client';
import {
  SOCKET_EVENTS,
  canTransitionOrder,
  type CheckoutInput,
  type RoleCode,
} from '@santhe/shared';
import { prisma, tx as transaction, type Tx } from '../../lib/prisma.js';
import { conflict, notFound, unprocessable, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { getSetting } from '../../lib/settings.js';
import { randomCode } from '../../lib/http.js';
import { emit } from '../../realtime/socket.js';
import type { AuthContext } from '../../middleware/auth.js';
import { ownedCart, priceCart } from '../cart/cart.service.js';
import { estimateEta } from './source.service.js';
import { consumeCoupon, releaseCoupon } from '../coupons/coupon.service.js';
import { releaseStock, reserveStock, type StockSource } from '../inventory/stock.service.js';
import { notify, sourceRecipients } from '../notifications/notify.js';
import { loadOrderFor, orderDetailInclude, relationToOrder, toOrderDetail, type OrderWithDetail } from './order.mapper.js';

export const sourceOf = (o: { sourceType: StockSource['sourceType']; shopId: string | null; warehouseId: string | null }): StockSource => ({
  sourceType: o.sourceType,
  shopId: o.shopId,
  warehouseId: o.warehouseId,
});

export const linesOf = (o: { items: Array<{ variantId: string; quantity: number; isUnavailable: boolean }> }) =>
  o.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));

/** Rooms that should receive live updates about an order. */
export function orderRooms(o: { id: string; customerId: string; shopId: string | null; warehouseId: string | null }) {
  return [`order:${o.id}`, `user:${o.customerId}`, o.shopId ? `shop:${o.shopId}` : `warehouse:${o.warehouseId}`, 'admin'];
}

export async function activeMerchantQr(sourceType: 'SHOP' | 'WAREHOUSE', sourceId: string, db: Tx | typeof prisma = prisma) {
  return db.paymentMethod.findFirst({
    where: {
      ...(sourceType === 'SHOP' ? { shopId: sourceId } : { warehouseId: sourceId }),
      isActive: true,
      deletedAt: null,
      ownershipStatus: 'APPROVED',
    },
    orderBy: { updatedAt: 'desc' },
  });
}

function orderNumber() {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return randomCode(`SN${ymd}`);
}

/**
 * Checkout: one cart (one fulfilment source) → one order.
 *
 * Guarantees
 *  - Idempotent: the same idempotencyKey always yields the same order (network retry safe).
 *  - Server-priced: totals come from database prices; a mismatch with what the customer saw is refused.
 *  - No oversell: stock is reserved with conditional updates inside the same transaction.
 *  - Service area enforced: the address must fall inside an active zone and the source's radius.
 */
export async function checkout(ctx: AuthContext, input: CheckoutInput, req?: Request) {
  const existing = await prisma.order.findUnique({
    where: { customerId_idempotencyKey: { customerId: ctx.userId, idempotencyKey: input.idempotencyKey } },
    include: orderDetailInclude,
  });
  if (existing) return { order: toOrderDetail(existing, 'CUSTOMER'), replayed: true };

  const address = await prisma.customerAddress.findFirst({ where: { id: input.addressId, userId: ctx.userId, deletedAt: null } });
  if (!address) throw notFound('Address');
  const point = { lat: address.lat, lng: address.lng };

  const codSettings = await getSetting('payments.cod');
  const reservation = await getSetting('inventory.reservation');

  let created: OrderWithDetail;
  try {
    created = await transaction(async (tx) => {
      const cart = await ownedCart(ctx.userId, input.cartId, tx);
      const couponCode = input.couponCode !== undefined ? input.couponCode : cart.couponCode;
      const priced = await priceCart(cart, ctx.userId, point, { couponCode, db: tx });
      const { source, zone, pricing, dto } = priced;

      if (!zone) throw unprocessable('We do not deliver to this address yet', 'OUT_OF_SERVICE_AREA');
      if (!pricing || priced.lines.length === 0) throw unprocessable('Your cart is empty', 'EMPTY_CART');
      if (dto.blockingReason) {
        const code = dto.items.some((i) => !i.savedForLater && i.problem) ? 'OUT_OF_STOCK' : 'CHECKOUT_BLOCKED';
        throw unprocessable(dto.blockingReason, code, { cart: dto });
      }
      if (couponCode && pricing.couponError) throw unprocessable(pricing.couponError, 'COUPON_INVALID', { cart: dto });
      if (pricing.totalPaise !== input.expectedTotalPaise) {
        throw conflict('Prices changed since you opened checkout. Please review the new total.', 'PRICE_CHANGED', { cart: dto });
      }

      let paymentMethodId: string | null = null;
      if (input.paymentType === 'UPI_QR') {
        const qr = await activeMerchantQr(source.sourceType, source.id, tx);
        if (!qr) throw unprocessable(`${source.name} cannot accept UPI right now. Choose cash on delivery.`, 'PAYMENT_UNAVAILABLE');
        paymentMethodId = qr.id;
      } else if (input.paymentType === 'COD') {
        if (!codSettings.enabled) throw unprocessable('Cash on delivery is not available', 'PAYMENT_UNAVAILABLE');
        if (pricing.totalPaise > codSettings.maxOrderPaise) {
          throw unprocessable(`Cash on delivery is available up to ₹${codSettings.maxOrderPaise / 100}`, 'PAYMENT_UNAVAILABLE');
        }
      }

      if (pricing.couponCode) {
        const ok = await consumeCoupon(pricing.couponCode, tx);
        if (!ok) throw unprocessable('This coupon has just been fully redeemed', 'COUPON_INVALID');
      }

      const eta = await estimateEta(source, dto.distanceKm!, tx);
      const order = await tx.order.create({
        data: {
          orderNumber: orderNumber(),
          customerId: ctx.userId,
          idempotencyKey: input.idempotencyKey,
          sourceType: source.sourceType,
          shopId: source.shopId,
          warehouseId: source.warehouseId,
          zoneId: zone.id,
          status: 'PLACED',
          addressSnapshot: {
            id: address.id,
            label: address.label,
            contactName: address.contactName,
            contactPhone: address.contactPhone,
            line1: address.line1,
            line2: address.line2,
            landmark: address.landmark,
            pincode: address.pincode,
            city: address.city,
            lat: address.lat,
            lng: address.lng,
            isDefault: address.isDefault,
          },
          deliveryInstructions: input.deliveryInstructions ?? null,
          contactPhone: address.contactPhone,
          itemsTotalPaise: pricing.itemsTotalPaise,
          discountPaise: pricing.productSavingsPaise,
          couponCode: pricing.couponCode,
          couponDiscountPaise: pricing.couponDiscountPaise,
          deliveryFeePaise: pricing.deliveryFeePaise,
          handlingFeePaise: pricing.handlingFeePaise,
          taxPaise: pricing.taxPaise,
          totalPaise: pricing.totalPaise,
          commissionPaise: pricing.commissionPaise,
          distanceKm: dto.distanceKm!,
          etaMinutes: eta,
          paymentType: input.paymentType,
          paymentStatus: 'PENDING',
          items: {
            create: pricing.lines.map((l) => {
              const meta = priced.lines.find((x) => x.variantId === l.variantId)!;
              return {
                variantId: l.variantId,
                productName: meta.productName,
                variantLabel: meta.variantLabel,
                quantity: l.quantity,
                unitMrpPaise: l.unitMrpPaise,
                unitPricePaise: l.finalUnitPricePaise,
                lineTotalPaise: l.lineTotalPaise,
                taxBps: l.taxBps,
              };
            }),
          },
          statusHistory: { create: { toStatus: 'PLACED', actorId: ctx.userId, actorRole: 'CUSTOMER' } },
          payments: {
            create: { type: input.paymentType, status: 'PENDING', amountPaise: pricing.totalPaise, paymentMethodId },
          },
        },
      });

      if (reservation.policy === 'ON_PLACE') {
        await reserveStock(tx, sourceOf(order), pricing.lines, order.id, ctx.userId);
        await tx.order.update({ where: { id: order.id }, data: { stockReserved: true } });
      }

      // Remove purchased lines from the cart; saved-for-later items stay.
      await tx.cartItem.deleteMany({ where: { cartId: cart.id, savedForLater: false } });
      await tx.cart.update({ where: { id: cart.id }, data: { couponCode: null } });

      await audit({ req, action: 'ORDER_PLACED', entityType: 'Order', entityId: order.id, after: { total: order.totalPaise, source: source.id } }, tx);
      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderDetailInclude });
    });
  } catch (err) {
    // Two identical requests raced: the loser hits the unique (customerId, idempotencyKey) constraint.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const winner = await prisma.order.findUnique({
        where: { customerId_idempotencyKey: { customerId: ctx.userId, idempotencyKey: input.idempotencyKey } },
        include: orderDetailInclude,
      });
      if (winner) return { order: toOrderDetail(winner, 'CUSTOMER'), replayed: true };
    }
    throw err;
  }

  const detail = toOrderDetail(created, 'CUSTOMER');
  emit(created.shopId ? `shop:${created.shopId}` : `warehouse:${created.warehouseId}`, SOCKET_EVENTS.ORDER_NEW, detail);
  emit('admin', SOCKET_EVENTS.ORDER_NEW, detail);
  void notify(ctx.userId, 'ORDER_PLACED', 'Order placed', `Order ${created.orderNumber} has been sent to ${detail.sourceName}.`, { orderId: created.id, url: `/orders/${created.id}` });
  void sourceRecipients(created).then((ids) =>
    notify(ids, 'ORDER_NEW', 'New order', `${created.orderNumber} · ${created.items.length} items · ₹${created.totalPaise / 100}`, { orderId: created.id }),
  );
  return { order: detail, replayed: false };
}

const STATUS_COPY: Partial<Record<OrderStatus, [string, string]>> = {
  ACCEPTED: ['Order accepted', 'is confirmed and will be prepared shortly'],
  REJECTED: ['Order could not be accepted', 'was declined by the store'],
  PREPARING: ['Being prepared', 'is being packed'],
  PACKED: ['Packed', 'is packed and waiting for a delivery partner'],
  CANCELLED: ['Order cancelled', 'has been cancelled'],
};

/**
 * Generic transition for store-side and cancellation steps.
 * The conditional update (WHERE status = from) makes concurrent clicks safe: only the first wins.
 */
export async function transitionOrder(
  ctx: AuthContext,
  orderId: string,
  to: OrderStatus,
  opts: { note?: string; prepMinutes?: number; reason?: string; req?: Request } = {},
) {
  const { order, relation } = await loadOrderFor(ctx, orderId);
  if (['RIDER_ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(to)) {
    throw forbidden('Use the delivery flow for this step');
  }
  if (!canTransitionOrder(order.status, to, relation)) {
    throw conflict(`Order is ${order.status.toLowerCase().replace(/_/g, ' ')} and cannot move to ${to.toLowerCase().replace(/_/g, ' ')}`, 'INVALID_TRANSITION');
  }
  if (to === 'CANCELLED' && relation === 'CUSTOMER') {
    const rules = await getSetting('orders.cancellation');
    if (!rules.customerCancellableStatuses.includes(order.status)) {
      throw conflict('This order is already being prepared and can no longer be cancelled', 'NOT_CANCELLABLE');
    }
  }
  const reservation = await getSetting('inventory.reservation');

  const updated = await transaction(async (tx) => {
    const now = new Date();
    const data: Prisma.OrderUpdateManyMutationInput = { status: to };
    if (to === 'ACCEPTED') {
      data.acceptedAt = now;
      if (opts.prepMinutes) data.prepMinutes = opts.prepMinutes;
    }
    if (to === 'PACKED') data.packedAt = now;
    if (to === 'CANCELLED' || to === 'REJECTED') {
      data.cancelledAt = now;
      data.cancelReason = opts.reason ?? opts.note ?? null;
      data.cancelledById = ctx.userId;
    }
    const res = await tx.order.updateMany({ where: { id: orderId, status: order.status }, data });
    if (res.count === 0) throw conflict('This order was just updated by someone else. Refresh to see the latest status.', 'CONCURRENT_UPDATE');

    if (to === 'ACCEPTED' && reservation.policy === 'ON_ACCEPT' && !order.stockReserved) {
      await reserveStock(tx, sourceOf(order), linesOf(order), order.id, ctx.userId);
      await tx.order.update({ where: { id: orderId }, data: { stockReserved: true } });
    }

    if ((to === 'CANCELLED' || to === 'REJECTED') && order.stockReserved && !order.stockCommitted) {
      await releaseStock(tx, sourceOf(order), linesOf(order), order.id, ctx.userId, `Order ${to.toLowerCase()}`);
      await tx.order.update({ where: { id: orderId }, data: { stockReserved: false } });
      if (order.couponCode) await releaseCoupon(order.couponCode, tx);
    }

    if (to === 'CANCELLED' || to === 'REJECTED') {
      // Withdraw any open rider offers.
      await tx.deliveryAssignment.updateMany({ where: { orderId, status: { in: ['OFFERED', 'ACCEPTED'] } }, data: { status: 'CANCELLED' } });
      const payment = order.payments[0];
      if (payment && (payment.status === 'VERIFIED' || payment.status === 'PARTIALLY_PAID')) {
        // Money was received: open a refund automatically so it cannot be forgotten.
        await tx.refund.create({
          data: { orderId, amountPaise: payment.receivedPaise || payment.amountPaise, reason: `Order ${to.toLowerCase()}: ${data.cancelReason ?? ''}`.trim(), requestedById: ctx.userId },
        });
      } else if (payment && payment.status !== 'REFUNDED') {
        await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
        await tx.order.update({ where: { id: orderId }, data: { paymentStatus: 'FAILED' } });
      }
    }

    await tx.orderStatusHistory.create({
      data: { orderId, fromStatus: order.status, toStatus: to, actorId: ctx.userId, actorRole: relation, note: opts.reason ?? opts.note },
    });
    await audit({ req: opts.req, actorId: ctx.userId, actorRole: relation, action: `ORDER_${to}`, entityType: 'Order', entityId: orderId, before: { status: order.status }, after: { status: to } }, tx);
    return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderDetailInclude });
  });

  await afterStatusChange(updated, relation);
  return toOrderDetail(updated, relation);
}

/** Fan-out after any status change: sockets, notifications, rider dispatch. */
export async function afterStatusChange(order: OrderWithDetail, actorRelation: RoleCode | null) {
  emit(orderRooms(order), SOCKET_EVENTS.ORDER_UPDATED, { id: order.id, status: order.status, paymentStatus: order.paymentStatus });
  const copy = STATUS_COPY[order.status];
  if (copy && actorRelation !== 'CUSTOMER') {
    void notify(order.customerId, `ORDER_${order.status}` as never, copy[0], `Order ${order.orderNumber} ${copy[1]}.`, { orderId: order.id, url: `/orders/${order.id}` });
  }
  if (order.status === 'CANCELLED' && actorRelation === 'CUSTOMER') {
    void sourceRecipients(order).then((ids) => notify(ids, 'ORDER_CANCELLED', 'Order cancelled by customer', `${order.orderNumber} was cancelled.`, { orderId: order.id }));
  }
  if (order.status === 'PACKED') {
    const rules = await getSetting('allocation.rules');
    if (rules.autoAssignRiders) {
      const { offerToNextRider } = await import('../delivery/delivery.service.js');
      void offerToNextRider(order.id).catch(() => undefined);
    }
  }
}

export async function markItems(ctx: AuthContext, orderId: string, items: Array<{ orderItemId: string; isUnavailable: boolean; replacementVariantId?: string | null }>) {
  const { order, relation } = await loadOrderFor(ctx, orderId);
  if (!['RETAILER', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'SUPER_ADMIN'].includes(relation)) throw forbidden();
  if (!['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status)) throw conflict('Items can only be changed before packing', 'INVALID_STATE');
  await transaction(async (tx) => {
    for (const i of items) {
      const res = await tx.orderItem.updateMany({
        where: { id: i.orderItemId, orderId },
        data: { isUnavailable: i.isUnavailable, replacementVariantId: i.replacementVariantId ?? null },
      });
      if (res.count === 0) throw notFound('Order item');
    }
    await audit({ actorId: ctx.userId, action: 'ORDER_ITEMS_MARKED', entityType: 'Order', entityId: orderId, after: items }, tx);
  });
  const fresh = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderDetailInclude });
  const unavailable = fresh.items.filter((i) => i.isUnavailable).map((i) => i.productName);
  if (unavailable.length) {
    void notify(order.customerId, 'ORDER_ACCEPTED', 'Some items are unavailable', `${unavailable.join(', ')} could not be found. The store will contact you or suggest a replacement.`, { orderId });
  }
  emit(orderRooms(fresh), SOCKET_EVENTS.ORDER_UPDATED, { id: orderId, status: fresh.status });
  return toOrderDetail(fresh, relation);
}

export { relationToOrder };
