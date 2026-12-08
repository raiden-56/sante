import type { Request } from 'express';
import type { PaymentStatus } from '@prisma/client';
import { SOCKET_EVENTS, type RoleCode } from '@santhe/shared';
import { prisma, tx as transaction } from '../../lib/prisma.js';
import { conflict, forbidden, notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { clientIp } from '../../lib/http.js';
import { emit } from '../../realtime/socket.js';
import type { AuthContext } from '../../middleware/auth.js';
import { loadOrderFor, orderDetailInclude, toOrderDetail, toPaymentDTO } from '../orders/order.mapper.js';
import { orderRooms } from '../orders/order.service.js';
import { adminRecipients, notify, sourceRecipients } from '../notifications/notify.js';

/** Statuses from which a manual confirmation may be recorded. */
const CONFIRMABLE: PaymentStatus[] = ['PENDING', 'AWAITING_VERIFICATION', 'PARTIALLY_PAID', 'DISPUTED'];

/** Who may confirm money for this order: the assigned rider, the shop owner, or staff of the warehouse. */
const VERIFIER_RELATIONS: RoleCode[] = ['DELIVERY_PARTNER', 'RETAILER', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF'];

export async function getPayment(ctx: AuthContext, orderId: string) {
  const { order } = await loadOrderFor(ctx, orderId);
  return toPaymentDTO(order.payments[0]);
}

/**
 * Customer says "I have paid" and optionally types the UPI reference.
 * This only moves the payment to AWAITING_VERIFICATION. It is never treated as proof of payment.
 */
export async function submitCustomerReference(ctx: AuthContext, orderId: string, transactionRef: string | null | undefined, req?: Request) {
  const { order, relation } = await loadOrderFor(ctx, orderId);
  if (relation !== 'CUSTOMER') throw forbidden();
  const payment = order.payments[0];
  if (!payment || payment.type !== 'UPI_QR') throw unprocessable('This order is not a UPI payment', 'NOT_UPI');
  if (!['PENDING', 'AWAITING_VERIFICATION', 'FAILED'].includes(payment.status)) {
    throw conflict('Payment is already being handled', 'PAYMENT_STATE');
  }
  await transaction(async (tx) => {
    await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: 'AWAITING_VERIFICATION', customerReference: transactionRef ?? payment.customerReference } });
    await tx.order.update({ where: { id: orderId }, data: { paymentStatus: 'AWAITING_VERIFICATION' } });
    await audit({ req, action: 'PAYMENT_CUSTOMER_REPORTED', entityType: 'PaymentTransaction', entityId: payment.id, after: { transactionRef } }, tx);
  });
  emit(orderRooms(order), SOCKET_EVENTS.PAYMENT_UPDATED, { orderId, status: 'AWAITING_VERIFICATION' });
  void sourceRecipients(order).then((ids) =>
    notify(ids, 'PAYMENT_VERIFIED', 'Customer reports payment', `Check your merchant app for ₹${payment.amountPaise / 100} on ${order.orderNumber}.`, { orderId }),
  );
  return getPayment(ctx, orderId);
}

/**
 * Manual confirmation by an authorised verifier (slide-to-confirm in the rider app, or the shop dashboard).
 * - Requires merchantSideConfirmed=true (enforced by the schema).
 * - Idempotent on idempotencyKey: repeating the same slide returns the existing result.
 * - The status update is conditional, so two verifiers confirming at once produce one CONFIRM row.
 * - Writes an immutable PaymentVerification row and an audit log entry.
 * For COD the rider records cash collected; it is added to their cash-in-hand for settlement.
 */
export async function verifyPayment(
  ctx: AuthContext,
  orderId: string,
  input: { amountReceivedPaise: number; transactionRef?: string | null; idempotencyKey: string },
  req?: Request,
) {
  const prior = await prisma.paymentVerification.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) {
    if (prior.orderId !== orderId || prior.actorId !== ctx.userId) throw conflict('Idempotency key reuse', 'IDEMPOTENCY_MISMATCH');
    return { payment: await getPayment(ctx, orderId), replayed: true };
  }

  const { order, relation } = await loadOrderFor(ctx, orderId);
  if (!VERIFIER_RELATIONS.includes(relation)) {
    throw forbidden('Only the assigned delivery partner or the merchant can confirm this payment');
  }
  if (relation === 'DELIVERY_PARTNER') {
    const mine = order.assignments.find((a) => a.partnerId === ctx.userId && (a.status === 'ACCEPTED' || a.status === 'PICKED_UP'));
    if (!mine) throw forbidden('This order is not assigned to you');
  }
  if (['CANCELLED', 'REJECTED'].includes(order.status)) throw conflict('Order is cancelled', 'ORDER_CLOSED');
  const payment = order.payments[0];
  if (!payment) throw notFound('Payment');
  if (payment.type === 'COD' && relation !== 'DELIVERY_PARTNER') throw forbidden('Cash is confirmed by the delivery partner at handover');
  if (payment.status === 'VERIFIED') throw conflict('Payment is already verified', 'ALREADY_VERIFIED');
  if (!CONFIRMABLE.includes(payment.status)) throw conflict(`Payment is ${payment.status.toLowerCase()}`, 'PAYMENT_STATE');

  const total = payment.receivedPaise + input.amountReceivedPaise;
  const newStatus: PaymentStatus = total >= payment.amountPaise ? 'VERIFIED' : 'PARTIALLY_PAID';

  await transaction(async (tx) => {
    const res = await tx.paymentTransaction.updateMany({
      where: { id: payment.id, status: payment.status, receivedPaise: payment.receivedPaise },
      data: { status: newStatus, receivedPaise: total },
    });
    if (res.count === 0) throw conflict('Payment was just updated by someone else', 'CONCURRENT_UPDATE');
    await tx.paymentVerification.create({
      data: {
        transactionId: payment.id,
        orderId,
        action: 'CONFIRM',
        actorId: ctx.userId,
        actorRole: relation,
        amountPaise: input.amountReceivedPaise,
        transactionRef: input.transactionRef ?? null,
        idempotencyKey: input.idempotencyKey,
        ipAddress: req ? clientIp(req) : null,
      },
    });
    await tx.order.update({ where: { id: orderId }, data: { paymentStatus: newStatus } });
    if (payment.type === 'COD') {
      await tx.deliveryPartner.update({ where: { userId: ctx.userId }, data: { cashInHandPaise: { increment: input.amountReceivedPaise } } });
    }
    await audit(
      {
        req,
        actorRole: relation,
        action: payment.type === 'COD' ? 'COD_CASH_COLLECTED' : 'PAYMENT_VERIFIED',
        entityType: 'PaymentTransaction',
        entityId: payment.id,
        before: { status: payment.status, receivedPaise: payment.receivedPaise },
        after: { status: newStatus, receivedPaise: total, transactionRef: input.transactionRef ?? null, orderId },
      },
      tx,
    );
  });

  emit(orderRooms(order), SOCKET_EVENTS.PAYMENT_UPDATED, { orderId, status: newStatus });
  void notify(order.customerId, 'PAYMENT_VERIFIED', newStatus === 'VERIFIED' ? 'Payment received' : 'Partial payment received',
    `₹${input.amountReceivedPaise / 100} confirmed for ${order.orderNumber}.`, { orderId, url: `/orders/${orderId}` });
  return { payment: await getPayment(ctx, orderId), replayed: false };
}

/** Admin-only reversal of an incorrect confirmation. Adds a REVERSE row; history is never edited. */
export async function reversePayment(
  ctx: AuthContext,
  orderId: string,
  input: { reason: string; newStatus: 'AWAITING_VERIFICATION' | 'DISPUTED' | 'FAILED'; idempotencyKey: string },
  req?: Request,
) {
  const prior = await prisma.paymentVerification.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) return getPayment(ctx, orderId);
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: orderDetailInclude });
  if (!order) throw notFound('Order');
  const payment = order.payments[0];
  if (!payment) throw notFound('Payment');
  if (!['VERIFIED', 'PARTIALLY_PAID', 'DISPUTED'].includes(payment.status)) {
    throw conflict('Only confirmed or disputed payments can be reversed', 'PAYMENT_STATE');
  }
  await transaction(async (tx) => {
    const res = await tx.paymentTransaction.updateMany({
      where: { id: payment.id, status: payment.status },
      data: { status: input.newStatus, receivedPaise: input.newStatus === 'DISPUTED' ? payment.receivedPaise : 0 },
    });
    if (res.count === 0) throw conflict('Payment was just updated', 'CONCURRENT_UPDATE');
    await tx.paymentVerification.create({
      data: {
        transactionId: payment.id,
        orderId,
        action: input.newStatus === 'DISPUTED' ? 'DISPUTE' : 'REVERSE',
        actorId: ctx.userId,
        actorRole: 'SUPER_ADMIN',
        amountPaise: -payment.receivedPaise,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        ipAddress: req ? clientIp(req) : null,
      },
    });
    await tx.order.update({ where: { id: orderId }, data: { paymentStatus: input.newStatus } });
    // Undo the rider's cash-in-hand if a COD collection is reversed.
    if (payment.type === 'COD' && input.newStatus !== 'DISPUTED') {
      const confirms = payment.verifications.filter((v) => v.action === 'CONFIRM' && v.actorRole === 'DELIVERY_PARTNER');
      for (const c of confirms) {
        await tx.deliveryPartner.update({ where: { userId: c.actorId }, data: { cashInHandPaise: { decrement: c.amountPaise } } });
      }
    }
    await audit({ req, action: 'PAYMENT_REVERSED', entityType: 'PaymentTransaction', entityId: payment.id, before: { status: payment.status }, after: { status: input.newStatus, reason: input.reason } }, tx);
  });
  emit(orderRooms(order), SOCKET_EVENTS.PAYMENT_UPDATED, { orderId, status: input.newStatus });
  const notifyIds = [order.customerId, ...(await sourceRecipients(order))];
  void notify(notifyIds, input.newStatus === 'DISPUTED' ? 'PAYMENT_DISPUTED' : 'PAYMENT_REVERSED', 'Payment status changed',
    `Payment for ${order.orderNumber} is now ${input.newStatus.toLowerCase().replace('_', ' ')}: ${input.reason}`, { orderId });
  return getPayment(ctx, orderId);
}

/** Customer raises a dispute ("I paid but it shows unpaid" / wrong amount). */
export async function disputePayment(ctx: AuthContext, orderId: string, reason: string, idempotencyKey: string, req?: Request) {
  const { order, relation } = await loadOrderFor(ctx, orderId);
  if (relation !== 'CUSTOMER' && relation !== 'SUPER_ADMIN') throw forbidden();
  const payment = order.payments[0];
  if (!payment) throw notFound('Payment');
  if (['REFUNDED', 'DISPUTED'].includes(payment.status)) throw conflict('Payment is already under review', 'PAYMENT_STATE');
  const prior = await prisma.paymentVerification.findUnique({ where: { idempotencyKey } });
  if (prior) return getPayment(ctx, orderId);
  await transaction(async (tx) => {
    await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: 'DISPUTED' } });
    await tx.order.update({ where: { id: orderId }, data: { paymentStatus: 'DISPUTED' } });
    await tx.paymentVerification.create({
      data: { transactionId: payment.id, orderId, action: 'DISPUTE', actorId: ctx.userId, actorRole: relation, amountPaise: 0, reason, idempotencyKey, ipAddress: req ? clientIp(req) : null },
    });
    await audit({ req, action: 'PAYMENT_DISPUTED', entityType: 'PaymentTransaction', entityId: payment.id, after: { reason } }, tx);
  });
  void adminRecipients().then((ids) => notify(ids, 'PAYMENT_DISPUTED', 'Payment disputed', `${order.orderNumber}: ${reason}`, { orderId }));
  return getPayment(ctx, orderId);
}

export async function orderDetailFor(ctx: AuthContext, orderId: string) {
  const { order, relation } = await loadOrderFor(ctx, orderId);
  return toOrderDetail(order, relation);
}
