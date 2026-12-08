import { env, isProd } from '../../config/env.js';
import { prisma, tx, type Db } from '../../lib/prisma.js';
import { AppError, badRequest, tooMany } from '../../lib/errors.js';
import { hmac, numericCode, safeEqual } from '../../lib/otp.js';
import { logger } from '../../lib/logger.js';
import { sms } from '../../integrations/sms.js';
import {
  OTP_DIGITS,
  OTP_MAX_PER_HOUR,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  attemptsLeftAfterFailure,
  maskPhone,
  otpMaterial,
  otpState,
  resendWaitSeconds,
} from './auth.policy.js';

const PURPOSE = 'LOGIN';

export interface OtpRequestResult {
  sentTo: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  /** Only in development while the SMS provider is not live. Never in production. */
  devCode?: string;
}

/** Issues a fresh 6-digit login code for a phone, enforcing the resend cooldown and an hourly cap. */
export async function requestOtp(phone: string): Promise<OtpRequestResult> {
  // The console fallback would print live codes into production logs – refuse instead.
  if (isProd && !sms.live) {
    throw new AppError(503, 'PENDING_CONFIGURATION', 'SMS sign-in is not available yet. Please use email or a passkey.');
  }
  const now = new Date();
  const [latest, lastHour] = await Promise.all([
    prisma.otpCode.findFirst({ where: { phone, purpose: PURPOSE }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    prisma.otpCode.count({ where: { phone, purpose: PURPOSE, createdAt: { gt: new Date(now.getTime() - 3_600_000) } } }),
  ]);
  const wait = resendWaitSeconds(latest?.createdAt, now);
  if (wait > 0) {
    throw new AppError(429, 'OTP_COOLDOWN', `Please wait ${wait} seconds before requesting another code.`, {
      retryAfterSeconds: wait,
    });
  }
  if (lastHour >= OTP_MAX_PER_HOUR) throw tooMany('Too many codes requested for this number. Try again in an hour.');

  const code = numericCode(OTP_DIGITS);
  await tx(async (db) => {
    // Only the newest code is valid.
    await db.otpCode.updateMany({ where: { phone, purpose: PURPOSE, consumedAt: null }, data: { consumedAt: now } });
    await db.otpCode.create({
      data: { phone, purpose: PURPOSE, codeHash: hmac(otpMaterial(phone, code)), expiresAt: new Date(now.getTime() + OTP_TTL_MS) },
    });
  });

  try {
    await sms.send(phone, `${code} is your SANTHE sign-in code. It expires in 5 minutes. Do not share it with anyone.`);
  } catch (err) {
    logger.error({ err }, 'OTP SMS failed');
    throw new AppError(503, 'PENDING_CONFIGURATION', 'SMS sign-in is not available right now. Please use email or a passkey.');
  }

  const result: OtpRequestResult = {
    sentTo: maskPhone(phone),
    expiresInSeconds: OTP_TTL_MS / 1000,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
  };
  if (env.NODE_ENV === 'development' && !sms.live) result.devCode = code;
  return result;
}

/**
 * Checks a code without consuming it (so a new user can be asked for their name and resubmit).
 * Wrong codes count toward the attempt limit. Returns the OTP row id to consume later.
 */
export async function checkOtp(phone: string, code: string): Promise<string> {
  const now = new Date();
  const row = await prisma.otpCode.findFirst({ where: { phone, purpose: PURPOSE, consumedAt: null }, orderBy: { createdAt: 'desc' } });
  const state = otpState(row, now);
  if (!row || state === 'missing' || state === 'consumed' || state === 'expired') {
    throw badRequest('This code has expired. Please request a new one.', undefined, 'OTP_EXPIRED');
  }
  if (state === 'locked') {
    throw new AppError(429, 'OTP_LOCKED', 'Too many wrong attempts. Please request a new code.');
  }
  if (!safeEqual(row.codeHash, hmac(otpMaterial(phone, code)))) {
    // Conditional increment so parallel guesses cannot exceed the limit.
    await prisma.otpCode.updateMany({ where: { id: row.id, attempts: row.attempts }, data: { attempts: { increment: 1 } } });
    const left = attemptsLeftAfterFailure(row.attempts);
    throw badRequest(
      left > 0 ? `That code is not right. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong attempts. Please request a new code.',
      { attemptsLeft: left },
      'OTP_INVALID',
    );
  }
  return row.id;
}

/** Marks the code used. Fails if a parallel request consumed it first. */
export async function consumeOtp(id: string, db: Db = prisma) {
  const res = await db.otpCode.updateMany({ where: { id, consumedAt: null }, data: { consumedAt: new Date() } });
  if (res.count !== 1) throw badRequest('This code has already been used. Please request a new one.', undefined, 'OTP_EXPIRED');
}
