import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { PermissionCode, RoleCode } from '@santhe/shared';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
  fullName: string;
  roles: RoleCode[];
  permissions: Set<string>;
  /** Shops this user owns (retailer). Used for ownership checks. */
  shopIds: string[];
  /** Warehouses this user is active staff of. */
  warehouseIds: string[];
  isRider: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface AccessClaims {
  sub: string;
  sid: string;
}

export function signAccessToken(userId: string, sessionId: string): string {
  return jwt.sign({ sid: sessionId } satisfies Omit<AccessClaims, 'sub'>, env.JWT_ACCESS_SECRET, {
    subject: userId,
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'santhe-api',
    audience: 'santhe-web',
  });
}

export function verifyAccessToken(token: string): AccessClaims {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: 'santhe-api', audience: 'santhe-web' }) as AccessClaims;
}

/**
 * Builds the authorisation context from the database on every request.
 * Roles/permissions are never taken from the token or the client, so suspensions
 * and role changes take effect immediately.
 */
export async function loadAuthContext(userId: string, sessionId: string): Promise<AuthContext | null> {
  const [user, session] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
        retailerProfile: { include: { shops: { where: { deletedAt: null }, select: { id: true } } } },
        warehouseStaff: { where: { isActive: true }, select: { warehouseId: true } },
        deliveryPartner: { select: { status: true } },
      },
    }),
    prisma.session.findUnique({ where: { id: sessionId }, select: { revokedAt: true, expiresAt: true, userId: true } }),
  ]);
  if (!user || user.deletedAt || user.status === 'SUSPENDED') return null;
  if (!session || session.userId !== userId || session.revokedAt || session.expiresAt < new Date()) return null;

  const permissions = new Set<string>();
  for (const ur of user.roles) for (const rp of ur.role.permissions) permissions.add(rp.permission.code);

  return {
    userId: user.id,
    sessionId,
    fullName: user.fullName,
    roles: user.roles.map((r) => r.role.code as RoleCode),
    permissions,
    shopIds: user.retailerProfile?.shops.map((s) => s.id) ?? [],
    warehouseIds: user.warehouseStaff.map((w) => w.warehouseId),
    isRider: user.deliveryPartner?.status === 'APPROVED',
  };
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : null;
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (!token) return next();
  try {
    const claims = verifyAccessToken(token);
    req.auth = (await loadAuthContext(claims.sub, claims.sid)) ?? undefined;
  } catch {
    /* anonymous */
  }
  next();
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (!token) return next(unauthorized());
  let claims: AccessClaims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    return next(unauthorized('Your session has expired'));
  }
  const ctx = await loadAuthContext(claims.sub, claims.sid);
  if (!ctx) return next(unauthorized('Your session is no longer valid'));
  req.auth = ctx;
  next();
}

/** Require at least one of the given permissions. */
export function requirePermission(...perms: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
    if (!perms.some((p) => req.auth!.permissions.has(p))) return next(forbidden());
    next();
  };
}

export function requireRole(...roles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
    if (!roles.some((r) => req.auth!.roles.includes(r))) return next(forbidden());
    next();
  };
}

export const auth = (req: Request): AuthContext => {
  if (!req.auth) throw unauthorized();
  return req.auth;
};

export const isAdmin = (ctx: AuthContext) => ctx.roles.includes('SUPER_ADMIN');

/** Ownership guards — the core of "a retailer can never see another retailer's data". */
export function assertShopAccess(ctx: AuthContext, shopId: string) {
  if (isAdmin(ctx)) return;
  if (!ctx.shopIds.includes(shopId)) throw forbidden('This shop does not belong to you');
}

export function assertWarehouseAccess(ctx: AuthContext, warehouseId: string) {
  if (isAdmin(ctx)) return;
  if (!ctx.warehouseIds.includes(warehouseId)) throw forbidden('You are not assigned to this warehouse');
}
