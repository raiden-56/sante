import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { ApprovalStatus, AuthResponseDTO, AuthUserDTO, RoleCode } from '@santhe/shared';
import { env, isProd } from '../../config/env.js';
import { prisma, tx, type Db } from '../../lib/prisma.js';
import { AppError, notFound } from '../../lib/errors.js';
import { clientIp } from '../../lib/http.js';
import { sha256 } from '../../lib/otp.js';
import { audit } from '../../lib/audit.js';
import { signAccessToken } from '../../middleware/auth.js';
import {
  CSRF_COOKIE,
  REFRESH_COOKIE,
  clearOptions,
  csrfCookieOptions,
  deviceLabel,
  randomToken,
  refreshCookieOptions,
  refreshVerdict,
  type CookieContext,
} from './auth.policy.js';

const DAY_MS = 86_400_000;
const refreshTtlMs = () => env.REFRESH_TOKEN_TTL_DAYS * DAY_MS;
const cookieCtx = (): CookieContext => ({ secure: isProd, maxAgeMs: refreshTtlMs() });

export type LoginMethod = 'OTP' | 'PASSWORD' | 'PASSKEY' | 'GOOGLE' | 'REGISTER';

// ── AuthUserDTO ──

const authUserInclude = {
  roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
  retailerProfile: { include: { shops: { where: { deletedAt: null }, select: { id: true } } } },
  warehouseStaff: { where: { isActive: true }, select: { warehouseId: true } },
  deliveryPartner: { select: { status: true } },
  _count: { select: { passkeys: true } },
} as const;

/** Everything the web app needs to decide what to show, always read from the database. */
export async function buildAuthUser(userId: string, db: Db = prisma): Promise<AuthUserDTO> {
  const user = await db.user.findUnique({ where: { id: userId }, include: authUserInclude });
  if (!user || user.deletedAt) throw notFound('User');
  const permissions = new Set<string>();
  for (const ur of user.roles) for (const rp of ur.role.permissions) permissions.add(rp.permission.code);
  return {
    id: user.id,
    fullName: user.fullName,
    phone: user.phone,
    email: user.email,
    locale: user.locale,
    roles: user.roles.map((r) => r.role.code as RoleCode),
    permissions: [...permissions].sort(),
    hasPassword: Boolean(user.passwordHash),
    passkeyCount: user._count.passkeys,
    shopIds: user.retailerProfile?.shops.map((s) => s.id) ?? [],
    warehouseIds: user.warehouseStaff.map((w) => w.warehouseId),
    riderStatus: (user.deliveryPartner?.status as ApprovalStatus | undefined) ?? null,
  };
}

/** Blocks sign-in for suspended or closed accounts. */
export function assertCanSignIn(user: { status: string; deletedAt: Date | null }) {
  if (user.deletedAt) throw new AppError(403, 'ACCOUNT_CLOSED', 'This account has been closed.');
  if (user.status === 'SUSPENDED') {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Please contact SANTHE support.');
  }
}

// ── Cookies ──

function setAuthCookies(req: Request, res: Response, refreshToken: string) {
  const ctx = cookieCtx();
  res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions(ctx));
  // Keep an existing CSRF value so other open tabs keep working; mint one if absent.
  const existing = req.cookies?.[CSRF_COOKIE];
  const csrf = typeof existing === 'string' && existing.length >= 32 ? existing : randomToken(32);
  res.cookie(CSRF_COOKIE, csrf, csrfCookieOptions(ctx));
}

export function clearAuthCookies(res: Response) {
  const ctx = cookieCtx();
  res.clearCookie(REFRESH_COOKIE, clearOptions(refreshCookieOptions(ctx)));
  res.clearCookie(CSRF_COOKIE, clearOptions(csrfCookieOptions(ctx)));
}

// ── Sessions ──

/**
 * Creates a session row (new family), records the login and sets both cookies.
 * Returns the AuthResponseDTO the route sends as `{ data }`.
 */
export async function signIn(
  req: Request,
  res: Response,
  userId: string,
  method: LoginMethod,
  opts: { deviceName?: unknown } = {},
): Promise<AuthResponseDTO> {
  const refreshToken = randomToken(48);
  const userAgent = req.headers['user-agent']?.slice(0, 300) ?? null;
  const session = await tx(async (db) => {
    const s = await db.session.create({
      data: {
        userId,
        familyId: crypto.randomUUID(),
        refreshTokenHash: sha256(refreshToken),
        deviceName: deviceLabel(opts.deviceName, userAgent),
        userAgent,
        ipAddress: clientIp(req),
        expiresAt: new Date(Date.now() + refreshTtlMs()),
      },
    });
    await db.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    await audit(
      { actorId: userId, action: 'AUTH_LOGIN', entityType: 'User', entityId: userId, after: { method, sessionId: s.id }, req },
      db,
    );
    return s;
  });
  setAuthCookies(req, res, refreshToken);
  return {
    accessToken: signAccessToken(userId, session.id),
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    user: await buildAuthUser(userId),
  };
}

const refreshError = (code: string, message: string) => new AppError(401, code, message);

/**
 * Rotates the refresh token. The old row is marked rotated+revoked and a new row joins the same family.
 * Presenting an already-rotated token again (after the benign multi-tab window) revokes the whole family.
 */
export async function rotateRefresh(req: Request, res: Response, presented: string): Promise<AuthResponseDTO> {
  const now = new Date();
  const session = await prisma.session.findUnique({
    where: { refreshTokenHash: sha256(presented) },
    include: { user: { select: { status: true, deletedAt: true } } },
  });
  if (!session) {
    clearAuthCookies(res);
    throw refreshError('UNAUTHORIZED', 'Please sign in again');
  }

  const verdict = refreshVerdict(session, now);
  if (verdict.kind === 'race') {
    // Another tab refreshed a moment ago and already holds the new cookie – do not clear it.
    throw refreshError('TOKEN_RACE', 'Session was just refreshed in another tab');
  }
  if (verdict.kind === 'reuse') {
    await tx(async (db) => {
      await db.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: now } });
      await audit(
        {
          actorId: session.userId,
          action: 'AUTH_TOKEN_REUSE',
          entityType: 'Session',
          entityId: session.id,
          after: { familyId: session.familyId },
          req,
        },
        db,
      );
    });
    clearAuthCookies(res);
    throw refreshError('TOKEN_REUSE', 'For your security you have been signed out. Please sign in again.');
  }
  if (verdict.kind !== 'ok') {
    clearAuthCookies(res);
    throw refreshError('UNAUTHORIZED', 'Your session has expired. Please sign in again.');
  }
  try {
    assertCanSignIn(session.user);
  } catch (err) {
    await prisma.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: now } });
    clearAuthCookies(res);
    throw err;
  }

  const nextToken = randomToken(48);
  const next = await tx(async (db) => {
    // Conditional update: only one concurrent request can rotate a given row.
    const claimed = await db.session.updateMany({
      where: { id: session.id, rotatedAt: null, revokedAt: null },
      data: { rotatedAt: now, revokedAt: now },
    });
    if (claimed.count !== 1) return null;
    return db.session.create({
      data: {
        userId: session.userId,
        familyId: session.familyId,
        refreshTokenHash: sha256(nextToken),
        deviceName: session.deviceName,
        userAgent: req.headers['user-agent']?.slice(0, 300) ?? session.userAgent,
        ipAddress: clientIp(req),
        expiresAt: new Date(now.getTime() + refreshTtlMs()),
        lastUsedAt: now,
        createdAt: session.createdAt,
      },
    });
  });
  if (!next) throw refreshError('TOKEN_RACE', 'Session was just refreshed in another tab');

  setAuthCookies(req, res, nextToken);
  return {
    accessToken: signAccessToken(session.userId, next.id),
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    user: await buildAuthUser(session.userId),
  };
}

/** Revokes the session that owns the presented refresh token (logout). Silent when unknown. */
export async function revokeByRefreshToken(req: Request, presented: string | undefined) {
  if (!presented) return;
  const session = await prisma.session.findUnique({ where: { refreshTokenHash: sha256(presented) } });
  if (!session) return;
  await tx(async (db) => {
    await db.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(
      { actorId: session.userId, action: 'AUTH_LOGOUT', entityType: 'Session', entityId: session.id, req },
      db,
    );
  });
}

/** Revoke every session of a user, optionally keeping one family (the caller's current device). */
export async function revokeAllSessions(userId: string, db: Db = prisma, keepFamilyId?: string) {
  const res = await db.session.updateMany({
    where: { userId, revokedAt: null, ...(keepFamilyId ? { familyId: { not: keepFamilyId } } : {}) },
    data: { revokedAt: new Date() },
  });
  return res.count;
}

export async function familyOf(sessionId: string): Promise<string | null> {
  const s = await prisma.session.findUnique({ where: { id: sessionId }, select: { familyId: true } });
  return s?.familyId ?? null;
}
