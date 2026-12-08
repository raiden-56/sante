import type { Request } from 'express';
import type { NotificationDTO, PasskeyDTO, PaymentStatus, PaymentType, SessionDTO } from '@santhe/shared';
import { prisma, tx } from '../../lib/prisma.js';
import { conflict, notFound } from '../../lib/errors.js';
import { iso, pageArgs } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';

// ── Profile ──

export async function updateProfile(userId: string, input: { fullName?: string; email?: string; locale?: 'en' | 'kn' }, req: Request) {
  const current = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, fullName: true, locale: true } });
  const emailChanged = input.email !== undefined && input.email !== current.email;
  if (emailChanged) {
    const taken = await prisma.user.findFirst({ where: { email: input.email, id: { not: userId } }, select: { id: true } });
    if (taken) throw conflict('This email is already used by another account.', 'EMAIL_TAKEN');
  }
  await tx(async (db) => {
    await db.user.update({
      where: { id: userId },
      data: {
        fullName: input.fullName,
        locale: input.locale,
        ...(emailChanged ? { email: input.email, emailVerified: false } : {}),
      },
    });
    if (emailChanged || (input.fullName && input.fullName !== current.fullName)) {
      await audit(
        {
          actorId: userId,
          action: 'PROFILE_UPDATED',
          entityType: 'User',
          entityId: userId,
          before: { fullName: current.fullName, email: current.email },
          after: { fullName: input.fullName ?? current.fullName, email: emailChanged ? input.email : current.email },
          req,
        },
        db,
      );
    }
  });
}

// ── Sessions ──

/** Active devices. Each device is one refresh-token family; rows rotate but the family is stable. */
export async function listSessions(userId: string, currentSessionId: string): Promise<SessionDTO[]> {
  const rows = await prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastUsedAt: 'desc' },
  });
  return rows.map((s) => ({
    id: s.id,
    deviceName: s.deviceName,
    userAgent: s.userAgent,
    ipAddress: s.ipAddress,
    lastUsedAt: s.lastUsedAt.toISOString(),
    createdAt: s.createdAt.toISOString(),
    current: s.id === currentSessionId,
  }));
}

export async function revokeSession(userId: string, sessionId: string, req: Request) {
  const session = await prisma.session.findFirst({ where: { id: sessionId, userId }, select: { id: true, familyId: true } });
  if (!session) throw notFound('Session');
  await tx(async (db) => {
    await db.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({ actorId: userId, action: 'SESSION_REVOKED', entityType: 'Session', entityId: session.id, req }, db);
  });
}

export async function revokeOtherSessions(userId: string, currentSessionId: string, req: Request): Promise<number> {
  const current = await prisma.session.findUniqueOrThrow({ where: { id: currentSessionId }, select: { familyId: true } });
  return tx(async (db) => {
    const res = await db.session.updateMany({
      where: { userId, revokedAt: null, familyId: { not: current.familyId } },
      data: { revokedAt: new Date() },
    });
    await audit(
      { actorId: userId, action: 'SESSIONS_REVOKED_OTHERS', entityType: 'User', entityId: userId, after: { revoked: res.count }, req },
      db,
    );
    return res.count;
  });
}

// ── Passkeys ──

const passkeyDto = (p: {
  id: string;
  nickname: string | null;
  deviceType: string | null;
  backedUp: boolean;
  lastUsedAt: Date | null;
  createdAt: Date;
}): PasskeyDTO => ({
  id: p.id,
  nickname: p.nickname,
  deviceType: p.deviceType,
  backedUp: p.backedUp,
  lastUsedAt: iso(p.lastUsedAt),
  createdAt: p.createdAt.toISOString(),
});

export async function listPasskeys(userId: string): Promise<PasskeyDTO[]> {
  const rows = await prisma.passkey.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
  return rows.map(passkeyDto);
}

export async function renamePasskey(userId: string, id: string, nickname: string, req: Request): Promise<PasskeyDTO> {
  const existing = await prisma.passkey.findFirst({ where: { id, userId } });
  if (!existing) throw notFound('Passkey');
  return tx(async (db) => {
    const updated = await db.passkey.update({ where: { id }, data: { nickname: nickname || null } });
    await audit(
      { actorId: userId, action: 'PASSKEY_RENAMED', entityType: 'Passkey', entityId: id, before: { nickname: existing.nickname }, after: { nickname }, req },
      db,
    );
    return passkeyDto(updated);
  });
}

export async function deletePasskey(userId: string, id: string, req: Request) {
  const existing = await prisma.passkey.findFirst({ where: { id, userId }, select: { id: true, nickname: true } });
  if (!existing) throw notFound('Passkey');
  await tx(async (db) => {
    await db.passkey.delete({ where: { id } });
    await audit({ actorId: userId, action: 'PASSKEY_REMOVED', entityType: 'Passkey', entityId: id, before: { nickname: existing.nickname }, req }, db);
  });
}

// ── Notifications ──

export async function listNotifications(userId: string, page: number, pageSize: number, unreadOnly: boolean) {
  const where = { userId, ...(unreadOnly ? { readAt: null } : {}) };
  const [rows, total] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(page, pageSize) }),
    prisma.notification.count({ where }),
  ]);
  const data: NotificationDTO[] = rows.map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    data: (n.data as Record<string, unknown> | null) ?? null,
    readAt: iso(n.readAt),
    createdAt: n.createdAt.toISOString(),
  }));
  return { data, total };
}

export const unreadCount = (userId: string) => prisma.notification.count({ where: { userId, readAt: null } });

export async function markRead(userId: string, ids?: string[]): Promise<number> {
  const res = await prisma.notification.updateMany({
    where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  return res.count;
}

// ── Notification preferences ──

export interface NotificationPrefs {
  orderUpdates: boolean;
  promotions: boolean;
  push: boolean;
  sms: boolean;
  email: boolean;
}

/** Same defaults as the Prisma model, used until the user saves preferences. */
export const DEFAULT_PREFS: NotificationPrefs = { orderUpdates: true, promotions: true, push: true, sms: false, email: false };

export async function getPrefs(userId: string): Promise<NotificationPrefs> {
  const row = await prisma.notificationPreference.findUnique({ where: { userId } });
  if (!row) return DEFAULT_PREFS;
  return { orderUpdates: row.orderUpdates, promotions: row.promotions, push: row.push, sms: row.sms, email: row.email };
}

export async function savePrefs(userId: string, prefs: NotificationPrefs): Promise<NotificationPrefs> {
  await prisma.notificationPreference.upsert({ where: { userId }, create: { userId, ...prefs }, update: prefs });
  return getPrefs(userId);
}

// ── Web push ──

export async function subscribePush(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  // An endpoint identifies one browser profile; if another account used it before, it now belongs to this user.
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  });
}

export async function unsubscribePush(userId: string, endpoint: string): Promise<number> {
  const res = await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  return res.count;
}

// ── Payments ──

export interface MyPaymentDTO {
  id: string;
  orderId: string;
  orderNumber: string;
  sourceName: string;
  type: PaymentType;
  status: PaymentStatus;
  amountPaise: number;
  createdAt: string;
}

/** The signed-in user's own orders' payment transactions, newest first. */
export async function listMyPayments(userId: string, page: number, pageSize: number) {
  const where = { order: { customerId: userId } };
  const [rows, total] = await Promise.all([
    prisma.paymentTransaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...pageArgs(page, pageSize),
      include: {
        order: { select: { orderNumber: true, shop: { select: { name: true } }, warehouse: { select: { name: true } } } },
      },
    }),
    prisma.paymentTransaction.count({ where }),
  ]);
  const data: MyPaymentDTO[] = rows.map((p) => ({
    id: p.id,
    orderId: p.orderId,
    orderNumber: p.order.orderNumber,
    sourceName: p.order.shop?.name ?? p.order.warehouse?.name ?? 'SANTHE',
    type: p.type as PaymentType,
    status: p.status as PaymentStatus,
    amountPaise: p.amountPaise,
    createdAt: p.createdAt.toISOString(),
  }));
  return { data, total };
}
