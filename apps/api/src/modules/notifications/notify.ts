import type { Prisma } from '@prisma/client';
import { SOCKET_EVENTS } from '@santhe/shared';
import { prisma } from '../../lib/prisma.js';
import { emit } from '../../realtime/socket.js';
import { sendPush } from '../../integrations/push.js';
import { logger } from '../../lib/logger.js';

export type NotificationType =
  | 'ORDER_PLACED'
  | 'ORDER_NEW'
  | 'ORDER_ACCEPTED'
  | 'ORDER_REJECTED'
  | 'ORDER_PACKED'
  | 'RIDER_ASSIGNED'
  | 'ORDER_PICKED_UP'
  | 'OUT_FOR_DELIVERY'
  | 'ORDER_DELIVERED'
  | 'ORDER_CANCELLED'
  | 'PAYMENT_VERIFIED'
  | 'PAYMENT_DISPUTED'
  | 'PAYMENT_REVERSED'
  | 'REFUND_UPDATE'
  | 'LOW_STOCK'
  | 'RETAILER_APPROVAL'
  | 'SHOP_DECISION'
  | 'DELIVERY_ASSIGNMENT'
  | 'TICKET_UPDATE'
  | 'BROADCAST';

const PROMOTIONAL: NotificationType[] = ['BROADCAST'];
/** Customer order-progress updates; the `orderUpdates` preference turns off their push (they stay in-app). */
const ORDER_UPDATES = new Set<NotificationType>([
  'ORDER_PLACED',
  'ORDER_ACCEPTED',
  'ORDER_PACKED',
  'RIDER_ASSIGNED',
  'ORDER_PICKED_UP',
  'OUT_FOR_DELIVERY',
  'ORDER_DELIVERED',
]);

/**
 * In-app notification + socket push + web push, respecting user preferences.
 * Called after the business transaction commits; failures here never roll back an order.
 */
export async function notify(
  userIds: string | string[],
  type: NotificationType,
  title: string,
  body: string,
  data?: Record<string, unknown>,
) {
  const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])].filter(Boolean);
  if (ids.length === 0) return;
  try {
    const prefs = await prisma.notificationPreference.findMany({ where: { userId: { in: ids } } });
    const prefMap = new Map(prefs.map((p) => [p.userId, p]));
    for (const userId of ids) {
      const pref = prefMap.get(userId);
      if (PROMOTIONAL.includes(type) && pref && !pref.promotions) continue;
      const n = await prisma.notification.create({
        data: { userId, type, title, body, data: (data ?? undefined) as Prisma.InputJsonValue | undefined },
      });
      emit(`user:${userId}`, SOCKET_EVENTS.NOTIFICATION, { ...n, createdAt: n.createdAt.toISOString(), readAt: null });
      // SMS / email channels are pending configuration; only in-app and web push are delivered today.
      const pushAllowed = !pref || (pref.push && (pref.orderUpdates || !ORDER_UPDATES.has(type)));
      if (pushAllowed) void sendPush(userId, { title, body, url: typeof data?.url === 'string' ? data.url : undefined });
    }
  } catch (err) {
    logger.error({ err, type }, 'notify failed');
  }
}

/** Users who should hear about a fulfilment location's events (shop owner / warehouse staff). */
export async function sourceRecipients(order: { shopId: string | null; warehouseId: string | null }): Promise<string[]> {
  if (order.shopId) {
    const shop = await prisma.shop.findUnique({ where: { id: order.shopId }, select: { ownerId: true } });
    return shop ? [shop.ownerId] : [];
  }
  if (order.warehouseId) {
    const staff = await prisma.warehouseStaff.findMany({ where: { warehouseId: order.warehouseId, isActive: true }, select: { userId: true } });
    return staff.map((s) => s.userId);
  }
  return [];
}

export async function adminRecipients(): Promise<string[]> {
  const admins = await prisma.userRole.findMany({ where: { role: { code: 'SUPER_ADMIN' } }, select: { userId: true } });
  return admins.map((a) => a.userId);
}
