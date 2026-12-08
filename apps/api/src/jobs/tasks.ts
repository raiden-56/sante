import { SOCKET_EVENTS } from '@santhe/shared';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { getSetting } from '../lib/settings.js';
import { emit } from '../realtime/socket.js';
import { notify } from '../modules/notifications/notify.js';
import { offerToNextRider } from '../modules/delivery/delivery.service.js';
import { transitionOrder } from '../modules/orders/order.service.js';
import { generateSettlements } from '../modules/retailers/settlement.service.js';
import { systemContext } from './systemUser.js';
import { LOW_STOCK_COOLDOWN_MS, autoRejectCutoff, cleanupCutoffs, lowStockKey, offerExpiryCutoff, settlementWindow } from './time.js';

const OPEN_ASSIGNMENT = ['OFFERED', 'ACCEPTED', 'PICKED_UP'] as const;

/**
 * (1) Withdraw rider offers nobody answered within 90 s and offer the order to the next rider.
 * Also re-offers PACKED orders that have no open assignment, but only when an idle online rider who has
 * not declined that order exists (otherwise offerToNextRider would notify the store every minute).
 */
export async function expireRiderOffers(now = new Date()) {
  const stale = await prisma.deliveryAssignment.findMany({
    where: { status: 'OFFERED', offeredAt: { lt: offerExpiryCutoff(now) } },
    select: { id: true, orderId: true, partnerId: true },
  });
  let expired = 0;
  for (const a of stale) {
    const res = await prisma.deliveryAssignment.updateMany({
      where: { id: a.id, status: 'OFFERED' },
      data: { status: 'REJECTED', rejectReason: 'No response', respondedAt: now },
    });
    if (res.count === 0) continue; // the rider answered meanwhile
    expired++;
    emit(`user:${a.partnerId}`, SOCKET_EVENTS.ASSIGNMENT_OFFERED, { assignmentId: a.id, orderId: a.orderId, expired: true });
    await offerToNextRider(a.orderId).catch((err) => logger.warn({ err, orderId: a.orderId }, 'offerToNextRider failed'));
  }

  const rules = await getSetting('allocation.rules');
  let reoffered = 0;
  if (rules.autoAssignRiders) {
    const idle = await prisma.deliveryPartner.findMany({
      where: { status: 'APPROVED', isOnline: true, deletedAt: null, user: { status: 'ACTIVE' }, assignments: { none: { status: { in: [...OPEN_ASSIGNMENT] } } } },
      select: { userId: true },
    });
    if (idle.length) {
      const idleIds = idle.map((r) => r.userId);
      const waiting = await prisma.order.findMany({
        where: { status: 'PACKED', assignments: { none: { status: { in: [...OPEN_ASSIGNMENT] } } } },
        select: { id: true, assignments: { where: { status: 'REJECTED' }, select: { partnerId: true } } },
        orderBy: { packedAt: 'asc' },
        take: 25,
      });
      for (const o of waiting) {
        const declined = new Set(o.assignments.map((a) => a.partnerId));
        if (!idleIds.some((id) => !declined.has(id))) continue;
        const offered = await offerToNextRider(o.id).catch((err) => (logger.warn({ err, orderId: o.id }, 're-offer failed'), null));
        if (offered) reoffered++;
      }
    }
  }
  return { expired, reoffered };
}

/** (2) Reject PLACED orders the store did not accept in time, through the normal state machine as the system user. */
export async function autoRejectStaleOrders(now = new Date()) {
  const { autoRejectAfterMinutes } = await getSetting('orders.cancellation');
  const stale = await prisma.order.findMany({
    where: { status: 'PLACED', placedAt: { lt: autoRejectCutoff(now, autoRejectAfterMinutes) } },
    select: { id: true, orderNumber: true },
    orderBy: { placedAt: 'asc' },
    take: 50,
  });
  if (!stale.length) return { rejected: 0 };
  const ctx = await systemContext();
  let rejected = 0;
  for (const o of stale) {
    try {
      await transitionOrder(ctx, o.id, 'REJECTED', { reason: 'Store did not respond in time' });
      rejected++;
    } catch (err) {
      // Usually a race with the store accepting at the same moment (CONCURRENT_UPDATE) – fine to skip.
      logger.warn({ err, orderId: o.id }, 'auto-reject skipped');
    }
  }
  if (rejected) logger.info({ rejected }, 'auto-rejected stale orders');
  return { rejected };
}

interface LowItem {
  sourceType: 'SHOP' | 'WAREHOUSE';
  sourceId: string;
  sourceName: string;
  variantId: string;
  label: string;
  availableQty: number;
}

/** (3) Low-stock alerts for shop and warehouse inventory, at most once per item per 12 h. */
export async function scanLowStock(now = new Date()) {
  const [shopRows, whRows] = await Promise.all([
    prisma.shopInventory.findMany({
      where: { isListed: true, availableQty: { lte: prisma.shopInventory.fields.lowStockAt }, shop: { deletedAt: null, status: 'APPROVED' }, variant: { isActive: true, deletedAt: null } },
      select: { shopId: true, variantId: true, availableQty: true, shop: { select: { name: true, ownerId: true } }, variant: { select: { label: true, product: { select: { name: true } } } } },
      take: 2000,
    }),
    prisma.warehouseInventory.findMany({
      where: { isListed: true, availableQty: { lte: prisma.warehouseInventory.fields.lowStockAt }, warehouse: { deletedAt: null, isActive: true }, variant: { isActive: true, deletedAt: null } },
      select: { warehouseId: true, variantId: true, availableQty: true, warehouse: { select: { name: true } }, variant: { select: { label: true, product: { select: { name: true } } } } },
      take: 2000,
    }),
  ]);
  if (!shopRows.length && !whRows.length) return { alerted: 0 };

  const recent = await prisma.notification.findMany({
    where: { type: 'LOW_STOCK', createdAt: { gte: new Date(now.getTime() - LOW_STOCK_COOLDOWN_MS) } },
    select: { data: true },
  });
  const seen = new Set<string>();
  for (const n of recent) {
    const d = n.data as { sourceId?: string; variantId?: string } | null;
    if (d?.sourceId && d.variantId) seen.add(lowStockKey(d.sourceId, d.variantId));
  }

  const items: LowItem[] = [
    ...shopRows.map((r) => ({ sourceType: 'SHOP' as const, sourceId: r.shopId, sourceName: r.shop.name, variantId: r.variantId, label: `${r.variant.product.name} (${r.variant.label})`, availableQty: r.availableQty })),
    ...whRows.map((r) => ({ sourceType: 'WAREHOUSE' as const, sourceId: r.warehouseId, sourceName: r.warehouse.name, variantId: r.variantId, label: `${r.variant.product.name} (${r.variant.label})`, availableQty: r.availableQty })),
  ].filter((i) => !seen.has(lowStockKey(i.sourceId, i.variantId)));

  const shopOwners = new Map(shopRows.map((r) => [r.shopId, r.shop.ownerId]));
  const whIds = [...new Set(items.filter((i) => i.sourceType === 'WAREHOUSE').map((i) => i.sourceId))];
  const staff = await prisma.warehouseStaff.findMany({ where: { warehouseId: { in: whIds }, isActive: true }, select: { warehouseId: true, userId: true } });
  const whStaff = new Map<string, string[]>();
  for (const s of staff) whStaff.set(s.warehouseId, [...(whStaff.get(s.warehouseId) ?? []), s.userId]);

  // Cap per location per run so a mass stock-out does not flood the inbox; the rest follow in later runs.
  const perSource = new Map<string, number>();
  let alerted = 0;
  for (const i of items) {
    const count = perSource.get(i.sourceId) ?? 0;
    if (count >= 25) continue;
    perSource.set(i.sourceId, count + 1);
    const recipients = i.sourceType === 'SHOP' ? [shopOwners.get(i.sourceId)!].filter(Boolean) : whStaff.get(i.sourceId) ?? [];
    if (!recipients.length) continue;
    const url = i.sourceType === 'SHOP' ? '/retailer/inventory' : '/warehouse/inventory';
    await notify(recipients, 'LOW_STOCK', 'Low stock', `${i.label}: ${i.availableQty} left at ${i.sourceName}`, {
      sourceType: i.sourceType,
      sourceId: i.sourceId,
      variantId: i.variantId,
      availableQty: i.availableQty,
      url,
    });
    emit(i.sourceType === 'SHOP' ? `shop:${i.sourceId}` : `warehouse:${i.sourceId}`, SOCKET_EVENTS.INVENTORY_LOW, { variantId: i.variantId, availableQty: i.availableQty });
    alerted++;
  }
  return { alerted };
}

/** (4) Monday after 02:00 IST: settle last week if it has not been settled yet. */
export async function weeklySettlements(now = new Date()) {
  const win = settlementWindow(now);
  if (!win) return { created: 0, skipped: 'not-due' as const };
  const existing = await prisma.retailerSettlement.count({ where: { periodStart: win.start, periodEnd: win.end } });
  if (existing > 0) return { created: 0, skipped: 'already-generated' as const };
  const created = await generateSettlements(win.start, win.end);
  logger.info({ created, start: win.start, end: win.end }, 'weekly settlements generated');
  return { created };
}

/** (5) Housekeeping for short-lived security rows. */
export async function cleanup(now = new Date()) {
  const c = cleanupCutoffs(now);
  const [otp, challenges, resets, sessions, idem] = await Promise.all([
    prisma.otpCode.deleteMany({ where: { expiresAt: { lt: c.expiredBefore } } }),
    prisma.webAuthnChallenge.deleteMany({ where: { expiresAt: { lt: c.expiredBefore } } }),
    prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: c.expiredBefore } } }),
    prisma.session.deleteMany({ where: { expiresAt: { lt: c.sessionsExpiredBefore } } }),
    prisma.idempotencyRecord.deleteMany({ where: { createdAt: { lt: c.idempotencyBefore } } }),
  ]);
  const result = { otp: otp.count, challenges: challenges.count, resets: resets.count, sessions: sessions.count, idempotency: idem.count };
  logger.info(result, 'cleanup done');
  return result;
}
