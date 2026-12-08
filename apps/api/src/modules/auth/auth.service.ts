import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma, tx, type Db } from '../../lib/prisma.js';
import { AppError, badRequest, conflict } from '../../lib/errors.js';
import { sha256 } from '../../lib/otp.js';
import { audit } from '../../lib/audit.js';
import { logger } from '../../lib/logger.js';
import { randomToken } from './auth.policy.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.js';
import { assertCanSignIn, revokeAllSessions } from './session.service.js';
import { checkOtp, consumeOtp } from './otp.service.js';

const RESET_TTL_MS = 30 * 60_000;

/** Creates a customer account with the CUSTOMER role and an empty customer profile. */
export async function createCustomer(
  db: Db,
  data: Pick<Prisma.UserCreateInput, 'fullName' | 'phone' | 'email' | 'passwordHash' | 'phoneVerified' | 'emailVerified' | 'googleSub'>,
) {
  const role = await db.role.findUnique({ where: { code: 'CUSTOMER' }, select: { id: true } });
  if (!role) throw new AppError(500, 'ROLE_MISSING', 'The CUSTOMER role is not seeded. Run the database seed.');
  return db.user.create({
    data: {
      ...data,
      roles: { create: { roleId: role.id } },
      customerProfile: { create: {} },
    },
    select: { id: true },
  });
}

/**
 * OTP sign-in / sign-up. The code is checked first; a brand-new number without a name gets
 * NAME_REQUIRED and the code stays valid so the client can resubmit with the name.
 */
export async function verifyOtpLogin(phone: string, code: string, fullName: string | undefined): Promise<string> {
  const otpId = await checkOtp(phone, code);
  const existing = await prisma.user.findUnique({ where: { phone }, select: { id: true, status: true, deletedAt: true } });
  if (existing) {
    assertCanSignIn(existing);
    await tx(async (db) => {
      await consumeOtp(otpId, db);
      await db.user.update({ where: { id: existing.id }, data: { phoneVerified: true } });
    });
    return existing.id;
  }
  if (!fullName) throw badRequest('Tell us your name to create your account.', undefined, 'NAME_REQUIRED');
  return tx(async (db) => {
    await consumeOtp(otpId, db);
    const user = await createCustomer(db, { fullName, phone, phoneVerified: true });
    await audit({ actorId: user.id, action: 'USER_REGISTERED', entityType: 'User', entityId: user.id, after: { method: 'OTP' } }, db);
    return user.id;
  });
}

export async function registerWithPassword(
  input: { fullName: string; email: string; phone?: string; password: string },
  req: Request,
): Promise<string> {
  const [byEmail, byPhone] = await Promise.all([
    prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
    input.phone ? prisma.user.findUnique({ where: { phone: input.phone }, select: { id: true } }) : null,
  ]);
  if (byEmail) throw conflict('An account with this email already exists. Try signing in.', 'EMAIL_TAKEN');
  if (byPhone) throw conflict('This mobile number is already registered. Sign in with OTP instead.', 'PHONE_TAKEN');
  const passwordHash = await hashPassword(input.password);
  return tx(async (db) => {
    const user = await createCustomer(db, {
      fullName: input.fullName,
      email: input.email,
      phone: input.phone ?? null,
      passwordHash,
    });
    await audit({ actorId: user.id, action: 'USER_REGISTERED', entityType: 'User', entityId: user.id, after: { method: 'PASSWORD' }, req }, db);
    return user.id;
  });
}

const INVALID_LOGIN = () => new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');

export async function loginWithPassword(email: string, password: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, status: true, deletedAt: true },
  });
  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    throw INVALID_LOGIN();
  }
  if (!(await verifyPassword(user.passwordHash, password))) throw INVALID_LOGIN();
  // Only reveal the account state to someone who knows the password.
  assertCanSignIn(user);
  return user.id;
}

/** Always succeeds from the caller's point of view, so it cannot be used to discover accounts. */
export async function forgotPassword(email: string, req: Request) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, status: true, deletedAt: true } });
  if (!user || user.deletedAt || user.status === 'SUSPENDED') return;
  const token = randomToken(32);
  await tx(async (db) => {
    // Older unused links stop working when a new one is requested.
    await db.passwordResetToken.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } });
    await db.passwordResetToken.create({
      data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
    });
    await audit({ actorId: user.id, action: 'PASSWORD_RESET_REQUESTED', entityType: 'User', entityId: user.id, req }, db);
  });
  const link = `${env.WEB_ORIGIN.split(',')[0]!.trim()}/reset-password?token=${token}`;
  if (env.NODE_ENV === 'development') {
    logger.warn({ userId: user.id }, `[Email pending configuration] Password reset link: ${link}`);
  } else {
    logger.warn({ userId: user.id }, 'Password reset requested but email delivery is pending configuration');
  }
}

export async function resetPassword(token: string, password: string, req: Request) {
  const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.consumedAt || row.expiresAt <= new Date()) {
    throw badRequest('This reset link has expired or was already used. Please request a new one.', undefined, 'RESET_TOKEN_INVALID');
  }
  const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { status: true, deletedAt: true } });
  if (!user) throw badRequest('This reset link is no longer valid.', undefined, 'RESET_TOKEN_INVALID');
  assertCanSignIn(user);
  const passwordHash = await hashPassword(password);
  await tx(async (db) => {
    const claimed = await db.passwordResetToken.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (claimed.count !== 1) throw badRequest('This reset link was already used.', undefined, 'RESET_TOKEN_INVALID');
    await db.user.update({ where: { id: row.userId }, data: { passwordHash } });
    const revoked = await revokeAllSessions(row.userId, db);
    await audit(
      { actorId: row.userId, action: 'PASSWORD_RESET', entityType: 'User', entityId: row.userId, after: { sessionsRevoked: revoked }, req },
      db,
    );
  });
}

/** Sets or changes the password. Other devices are signed out; the current one stays. */
export async function changePassword(
  userId: string,
  currentFamilyId: string | null,
  input: { currentPassword?: string; newPassword: string },
  req: Request,
) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  if (user.passwordHash) {
    if (!input.currentPassword) throw badRequest('Enter your current password.', undefined, 'CURRENT_PASSWORD_REQUIRED');
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw badRequest('Your current password is not correct.', undefined, 'INVALID_PASSWORD');
    }
  }
  const passwordHash = await hashPassword(input.newPassword);
  await tx(async (db) => {
    await db.user.update({ where: { id: userId }, data: { passwordHash } });
    const revoked = await revokeAllSessions(userId, db, currentFamilyId ?? undefined);
    await audit(
      {
        actorId: userId,
        action: user.passwordHash ? 'PASSWORD_CHANGED' : 'PASSWORD_SET',
        entityType: 'User',
        entityId: userId,
        after: { otherSessionsRevoked: revoked },
        req,
      },
      db,
    );
  });
}

/** Signs in (or signs up) with a verified Google identity. Returns the user id. */
export async function googleLogin(identity: { sub: string; email: string | null; emailVerified: boolean; name: string | null }) {
  const bySub = await prisma.user.findUnique({ where: { googleSub: identity.sub }, select: { id: true, status: true, deletedAt: true } });
  if (bySub) {
    assertCanSignIn(bySub);
    return bySub.id;
  }
  if (!identity.email || !identity.emailVerified) {
    throw badRequest('Your Google account has no verified email address.', undefined, 'GOOGLE_EMAIL_UNVERIFIED');
  }
  const byEmail = await prisma.user.findUnique({ where: { email: identity.email }, select: { id: true, status: true, deletedAt: true } });
  if (byEmail) {
    assertCanSignIn(byEmail);
    await prisma.user.update({ where: { id: byEmail.id }, data: { googleSub: identity.sub, emailVerified: true } });
    return byEmail.id;
  }
  return tx(async (db) => {
    const user = await createCustomer(db, {
      fullName: identity.name?.trim() || identity.email!.split('@')[0]!,
      email: identity.email,
      emailVerified: true,
      googleSub: identity.sub,
    });
    await audit({ actorId: user.id, action: 'USER_REGISTERED', entityType: 'User', entityId: user.id, after: { method: 'GOOGLE' } }, db);
    return user.id;
  });
}
