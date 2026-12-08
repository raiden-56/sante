import type { Request } from 'express';
import { SOCKET_EVENTS, haversineKm, type AssignmentDTO } from '@santhe/shared';
import { prisma, tx as transaction } from '../../lib/prisma.js';
import { conflict, forbidden, notFound, tooMany, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { getSetting } from '../../lib/settings.js';
import { deliveryOtpFor, safeEqual } from '../../lib/otp.js';
import { emit } from '../../realtime/socket.js';
import type { AuthContext } from '../../middleware/auth.js';
import { orderDetailInclude, toOrderDetail } from '../orders/order.mapper.js';
import { afterStatusChange, linesOf, orderRooms, sourceOf } from '../orders/order.service.js';
import { commitStock } from '../inventory/stock.service.js';
import { notify, sourceRecipients } from '../notifications/notify.js';

const MAX_OTP_ATTEMPTS = 5;
const ACTIVE = ['ACCEPTED', 'PICKED_UP'] as const;

async function earningFor(distanceKm: number) {
  const cfg = await getSetting('delivery.earnings');
  const extraKm = Math.max(0, Math.ceil(distanceKm - cfg.includedKm));
  return { basePaise: cfg.basePaise, distancePaise: extraKm * cfg.perKmPaise, totalPaise: cfg.basePaise + extraKm * cfg.perKmPaise };
}

function requireRider(ctx: AuthContext) {
  if (!ctx.isRider) throw forbidden('Your delivery partner account is not approved yet');
}

/**
 * Offer a packed order to the nearest online, approved, idle rider who has not already declined it.
 * Called automatically when an order is packed, after a rejection, and on demand by the store.
 */
export async function offerToNextRider(orderId: string, preferredPartnerId?: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { shop: true, warehouse: true, assignments: true },
  });
  if (!order || order.status !== 'PACKED') return null;
  if (order.assignments.some((a) => a.status === 'OFFERED' || (ACTIVE as readonly string[]).includes(a.status))) return null;

  const declined = new Set(order.assignments.filter((a) => a.status === 'REJECTED').map((a) => a.partnerId));
  const src = order.shop ?? order.warehouse!;
  const riders = await prisma.deliveryPartner.findMany({
    where: {
      status: 'APPROVED',
      isOnline: true,
      deletedAt: null,
      user: { status: 'ACTIVE' },
      ...(preferredPartnerId ? { userId: preferredPartnerId } : {}),
      assignments: { none: { status: { in: ['OFFERED', 'ACCEPTED', 'PICKED_UP'] } } },
    },
  });
  const ranked = riders
    .filter((r) => !declined.has(r.userId))
    .map((r) => ({ r, d: r.currentLat != null && r.currentLng != null ? haversineKm({ lat: r.currentLat, lng: r.currentLng }, src) : 999 }))
    .sort((a, b) => a.d - b.d);
  const pick = ranked[0];
  if (!pick) {
    void sourceRecipients(order).then((ids) => notify(ids, 'DELIVERY_ASSIGNMENT', 'No rider available', `No delivery partner is free for ${order.orderNumber}. We will keep trying.`, { orderId }));
    return null;
  }
  const assignment = await prisma.deliveryAssignment.create({ data: { orderId, partnerId: pick.r.userId, status: 'OFFERED' } });
  emit(`user:${pick.r.userId}`, SOCKET_EVENTS.ASSIGNMENT_OFFERED, { assignmentId: assignment.id, orderId });
  void notify(pick.r.userId, 'DELIVERY_ASSIGNMENT', 'New delivery', `Pickup from ${src.name} · ${order.distanceKm.toFixed(1)} km`, { orderId, assignmentId: assignment.id, url: '/delivery' });
  return assignment;
}

async function myAssignment(ctx: AuthContext, assignmentId: string) {
  requireRider(ctx);
  const a = await prisma.deliveryAssignment.findUnique({ where: { id: assignmentId } });
  // Never reveal another partner's assignment.
  if (!a || a.partnerId !== ctx.userId) throw notFound('Assignment');
  return a;
}

async function assignmentDTO(assignmentId: string, ctx: AuthContext): Promise<AssignmentDTO> {
  const a = await prisma.deliveryAssignment.findUniqueOrThrow({ where: { id: assignmentId } });
  const order = await prisma.order.findUniqueOrThrow({ where: { id: a.orderId }, include: orderDetailInclude });
  const earning = await earningFor(order.distanceKm);
  const relation = a.status === 'OFFERED' ? 'DELIVERY_PARTNER' : 'DELIVERY_PARTNER';
  const detail = toOrderDetail(order, relation);
  // An offered (not yet accepted) task shows no customer phone or exact address line.
  if (a.status === 'OFFERED') {
    detail.contactPhone = '';
    detail.address = { ...detail.address, line1: detail.address.city, line2: null, contactPhone: '', landmark: null };
  }
  void ctx;
  return { id: a.id, status: a.status, offeredAt: a.offeredAt.toISOString(), order: detail, earningPaise: earning.totalPaise };
}

export async function listMyAssignments(ctx: AuthContext, scope: 'active' | 'history') {
  requireRider(ctx);
  const rows = await prisma.deliveryAssignment.findMany({
    where: {
      partnerId: ctx.userId,
      status: scope === 'active' ? { in: ['OFFERED', 'ACCEPTED', 'PICKED_UP'] } : { in: ['DELIVERED', 'CANCELLED', 'REJECTED', 'REASSIGNED'] },
    },
    orderBy: { offeredAt: 'desc' },
    take: scope === 'active' ? 20 : 100,
  });
  return Promise.all(rows.map((r) => assignmentDTO(r.id, ctx)));
}

export async function getMyAssignment(ctx: AuthContext, assignmentId: string) {
  await myAssignment(ctx, assignmentId);
  return assignmentDTO(assignmentId, ctx);
}

/** Accept: conditional updates on both rows ensure exactly one rider gets the order. */
export async function respondToAssignment(ctx: AuthContext, assignmentId: string, accept: boolean, reason?: string, req?: Request) {
  const a = await myAssignment(ctx, assignmentId);
  if (a.status !== 'OFFERED') throw conflict('This offer is no longer open', 'OFFER_CLOSED');

  if (!accept) {
    await transaction(async (tx) => {
      const res = await tx.deliveryAssignment.updateMany({ where: { id: a.id, status: 'OFFERED' }, data: { status: 'REJECTED', respondedAt: new Date(), rejectReason: reason ?? null } });
      if (res.count === 0) throw conflict('This offer is no longer open', 'OFFER_CLOSED');
      await audit({ req, action: 'ASSIGNMENT_REJECTED', entityType: 'DeliveryAssignment', entityId: a.id, after: { reason } }, tx);
    });
    void offerToNextRider(a.orderId);
    return null;
  }

  const order = await transaction(async (tx) => {
    const res = await tx.deliveryAssignment.updateMany({ where: { id: a.id, status: 'OFFERED' }, data: { status: 'ACCEPTED', respondedAt: new Date() } });
    if (res.count === 0) throw conflict('This offer is no longer open', 'OFFER_CLOSED');
    const o = await tx.order.updateMany({ where: { id: a.orderId, status: 'PACKED' }, data: { status: 'RIDER_ASSIGNED' } });
    if (o.count === 0) throw conflict('Order is no longer waiting for a rider', 'ORDER_TAKEN');
    await tx.orderStatusHistory.create({ data: { orderId: a.orderId, fromStatus: 'PACKED', toStatus: 'RIDER_ASSIGNED', actorId: ctx.userId, actorRole: 'DELIVERY_PARTNER' } });
    await audit({ req, action: 'ASSIGNMENT_ACCEPTED', entityType: 'DeliveryAssignment', entityId: a.id }, tx);
    return tx.order.findUniqueOrThrow({ where: { id: a.orderId }, include: orderDetailInclude });
  });
  await afterStatusChange(order, 'DELIVERY_PARTNER');
  void notify(order.customerId, 'RIDER_ASSIGNED', 'Delivery partner assigned', `${ctx.fullName} will deliver ${order.orderNumber}.`, { orderId: order.id, url: `/orders/${order.id}` });
  return assignmentDTO(a.id, ctx);
}

/** Generic rider step: pickup (RIDER_ASSIGNED → PICKED_UP) or start trip (PICKED_UP → OUT_FOR_DELIVERY). */
async function riderStep(ctx: AuthContext, assignmentId: string, step: 'pickup' | 'start', req?: Request) {
  const a = await myAssignment(ctx, assignmentId);
  const [from, to, assignFrom] =
    step === 'pickup' ? (['RIDER_ASSIGNED', 'PICKED_UP', 'ACCEPTED'] as const) : (['PICKED_UP', 'OUT_FOR_DELIVERY', 'PICKED_UP'] as const);
  if (a.status !== assignFrom) throw conflict('This step is not available now', 'INVALID_STEP');
  const order = await transaction(async (tx) => {
    const res = await tx.order.updateMany({ where: { id: a.orderId, status: from }, data: { status: to, ...(step === 'pickup' ? { pickedUpAt: new Date() } : {}) } });
    if (res.count === 0) throw conflict('Order status changed – refresh', 'CONCURRENT_UPDATE');
    if (step === 'pickup') await tx.deliveryAssignment.update({ where: { id: a.id }, data: { status: 'PICKED_UP', pickedUpAt: new Date() } });
    await tx.orderStatusHistory.create({ data: { orderId: a.orderId, fromStatus: from, toStatus: to, actorId: ctx.userId, actorRole: 'DELIVERY_PARTNER' } });
    await audit({ req, action: `ORDER_${to}`, entityType: 'Order', entityId: a.orderId }, tx);
    return tx.order.findUniqueOrThrow({ where: { id: a.orderId }, include: orderDetailInclude });
  });
  await afterStatusChange(order, 'DELIVERY_PARTNER');
  const copy = step === 'pickup' ? ['Order picked up', 'has been picked up'] : ['Out for delivery', 'is on the way. Share the OTP only when you receive it'];
  void notify(order.customerId, step === 'pickup' ? 'ORDER_PICKED_UP' : 'OUT_FOR_DELIVERY', copy[0]!, `Order ${order.orderNumber} ${copy[1]}.`, { orderId: order.id, url: `/orders/${order.id}` });
  return assignmentDTO(a.id, ctx);
}

export const confirmPickup = (ctx: AuthContext, id: string, req?: Request) => riderStep(ctx, id, 'pickup', req);
export const startTrip = (ctx: AuthContext, id: string, req?: Request) => riderStep(ctx, id, 'start', req);

/**
 * Handover. Requires: the rider's own active assignment, OUT_FOR_DELIVERY, the customer's OTP,
 * and a VERIFIED payment (UPI confirmed or COD cash recorded). Commits stock and books earnings + commission.
 */
export async function completeDelivery(ctx: AuthContext, assignmentId: string, otp: string, req?: Request) {
  const a = await myAssignment(ctx, assignmentId);
  if (a.status !== 'PICKED_UP') throw conflict('Pick up the order before completing delivery', 'INVALID_STEP');
  const order = await prisma.order.findUniqueOrThrow({ where: { id: a.orderId }, include: orderDetailInclude });
  if (order.status !== 'OUT_FOR_DELIVERY') throw conflict('Start the trip before completing delivery', 'INVALID_STEP');
  if (order.deliveryOtpAttempts >= MAX_OTP_ATTEMPTS) throw tooMany('Too many wrong OTP attempts. Contact support to complete this delivery.');

  if (!safeEqual(otp, deliveryOtpFor(order.id))) {
    await prisma.order.update({ where: { id: order.id }, data: { deliveryOtpAttempts: { increment: 1 } } });
    await audit({ req, action: 'DELIVERY_OTP_FAILED', entityType: 'Order', entityId: order.id });
    throw unprocessable(`Incorrect OTP. ${MAX_OTP_ATTEMPTS - order.deliveryOtpAttempts - 1} attempts left.`, 'OTP_INVALID');
  }
  if (order.paymentStatus !== 'VERIFIED') {
    throw conflict(order.paymentType === 'COD' ? 'Record the cash collected before completing delivery' : 'Payment has not been verified yet', 'PAYMENT_NOT_VERIFIED');
  }

  const earning = await earningFor(order.distanceKm);
  const updated = await transaction(async (tx) => {
    const res = await tx.order.updateMany({ where: { id: order.id, status: 'OUT_FOR_DELIVERY' }, data: { status: 'DELIVERED', deliveredAt: new Date(), stockCommitted: true, stockReserved: false } });
    if (res.count === 0) throw conflict('Order already completed', 'CONCURRENT_UPDATE');
    if (order.stockReserved && !order.stockCommitted) await commitStock(tx, sourceOf(order), linesOf(order), order.id, ctx.userId);
    await tx.deliveryAssignment.update({ where: { id: a.id }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
    await tx.deliveryEarning.create({ data: { partnerId: ctx.userId, orderId: order.id, basePaise: earning.basePaise, distancePaise: earning.distancePaise, totalPaise: earning.totalPaise } });
    if (order.sourceType === 'SHOP') {
      await tx.commission.create({
        data: {
          orderId: order.id,
          shopId: order.shopId,
          rateBps: order.itemsTotalPaise > 0 ? Math.round((order.commissionPaise * 10_000) / Math.max(1, order.itemsTotalPaise - order.couponDiscountPaise)) : 0,
          basePaise: order.itemsTotalPaise - order.couponDiscountPaise,
          amountPaise: order.commissionPaise,
        },
      });
    }
    await tx.orderStatusHistory.create({ data: { orderId: order.id, fromStatus: 'OUT_FOR_DELIVERY', toStatus: 'DELIVERED', actorId: ctx.userId, actorRole: 'DELIVERY_PARTNER' } });
    await audit({ req, action: 'ORDER_DELIVERED', entityType: 'Order', entityId: order.id, after: { earningPaise: earning.totalPaise } }, tx);
    return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderDetailInclude });
  });
  emit(orderRooms(updated), SOCKET_EVENTS.ORDER_UPDATED, { id: updated.id, status: 'DELIVERED' });
  void notify(updated.customerId, 'ORDER_DELIVERED', 'Delivered', `Order ${updated.orderNumber} has been delivered. Enjoy!`, { orderId: updated.id, url: `/orders/${updated.id}` });
  void sourceRecipients(updated).then((ids) => notify(ids, 'ORDER_DELIVERED', 'Order delivered', `${updated.orderNumber} delivered.`, { orderId: updated.id }));
  return assignmentDTO(a.id, ctx);
}

export async function setAvailability(ctx: AuthContext, isOnline: boolean) {
  requireRider(ctx);
  if (!isOnline) {
    const active = await prisma.deliveryAssignment.count({ where: { partnerId: ctx.userId, status: { in: ['ACCEPTED', 'PICKED_UP'] } } });
    if (active > 0) throw conflict('Finish your active delivery before going offline', 'ACTIVE_DELIVERY');
    // Release any pending offers so they go to someone else.
    const offers = await prisma.deliveryAssignment.findMany({ where: { partnerId: ctx.userId, status: 'OFFERED' } });
    await prisma.deliveryAssignment.updateMany({ where: { partnerId: ctx.userId, status: 'OFFERED' }, data: { status: 'REJECTED', rejectReason: 'Went offline', respondedAt: new Date() } });
    offers.forEach((o) => void offerToNextRider(o.orderId));
  }
  const dp = await prisma.deliveryPartner.update({ where: { userId: ctx.userId }, data: { isOnline, lastSeenAt: new Date() } });
  if (isOnline) {
    // Pick up any packed orders that were waiting for a rider.
    const waiting = await prisma.order.findMany({ where: { status: 'PACKED', assignments: { none: { status: { in: ['OFFERED', 'ACCEPTED', 'PICKED_UP'] } } } }, select: { id: true }, take: 5 });
    for (const w of waiting) await offerToNextRider(w.id);
  }
  return { isOnline: dp.isOnline };
}

export async function updateLocation(ctx: AuthContext, lat: number, lng: number) {
  requireRider(ctx);
  await prisma.deliveryPartner.update({ where: { userId: ctx.userId }, data: { currentLat: lat, currentLng: lng, lastSeenAt: new Date() } });
  const active = await prisma.deliveryAssignment.findMany({ where: { partnerId: ctx.userId, status: { in: ['ACCEPTED', 'PICKED_UP'] } }, select: { orderId: true } });
  for (const a of active) {
    await prisma.deliveryTracking.create({ data: { orderId: a.orderId, partnerId: ctx.userId, lat, lng } });
    emit(`order:${a.orderId}`, SOCKET_EVENTS.RIDER_LOCATION, { orderId: a.orderId, lat, lng, at: new Date().toISOString() });
  }
}

export async function earnings(ctx: AuthContext) {
  requireRider(ctx);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [today, week, all, dp, recent] = await Promise.all([
    prisma.deliveryEarning.aggregate({ where: { partnerId: ctx.userId, createdAt: { gte: startOfDay } }, _sum: { totalPaise: true }, _count: true }),
    prisma.deliveryEarning.aggregate({ where: { partnerId: ctx.userId, createdAt: { gte: weekAgo } }, _sum: { totalPaise: true }, _count: true }),
    prisma.deliveryEarning.aggregate({ where: { partnerId: ctx.userId }, _sum: { totalPaise: true }, _count: true }),
    prisma.deliveryPartner.findUniqueOrThrow({ where: { userId: ctx.userId } }),
    prisma.deliveryEarning.findMany({ where: { partnerId: ctx.userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
  ]);
  return {
    todayPaise: today._sum.totalPaise ?? 0,
    todayDeliveries: today._count,
    weekPaise: week._sum.totalPaise ?? 0,
    weekDeliveries: week._count,
    totalPaise: all._sum.totalPaise ?? 0,
    totalDeliveries: all._count,
    cashInHandPaise: dp.cashInHandPaise,
    isOnline: dp.isOnline,
    recent: recent.map((r) => ({ orderId: r.orderId, totalPaise: r.totalPaise, createdAt: r.createdAt.toISOString(), isPaidOut: r.isPaidOut })),
  };
}

/** Admin/store reassignment: cancels the current rider's assignment with a recorded reason. */
export async function reassign(ctx: AuthContext, orderId: string, partnerId: string | undefined, reason: string, req?: Request) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { assignments: true } });
  if (!order) throw notFound('Order');
  if (!['PACKED', 'RIDER_ASSIGNED'].includes(order.status)) throw conflict('Order can only be reassigned before pickup', 'INVALID_STATE');
  await transaction(async (tx) => {
    await tx.deliveryAssignment.updateMany({ where: { orderId, status: { in: ['OFFERED', 'ACCEPTED'] } }, data: { status: 'REASSIGNED', reassignedById: ctx.userId } });
    if (order.status === 'RIDER_ASSIGNED') {
      await tx.order.update({ where: { id: orderId }, data: { status: 'PACKED' } });
      await tx.orderStatusHistory.create({ data: { orderId, fromStatus: 'RIDER_ASSIGNED', toStatus: 'PACKED', actorId: ctx.userId, actorRole: 'SUPER_ADMIN', note: reason } });
    }
    await audit({ req, action: 'ORDER_REASSIGNED', entityType: 'Order', entityId: orderId, after: { partnerId, reason } }, tx);
  });
  return offerToNextRider(orderId, partnerId);
}
