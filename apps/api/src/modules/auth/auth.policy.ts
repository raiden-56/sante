/**
 * Pure auth rules (no database, no env) so they can be unit tested in isolation.
 * Everything time-dependent takes `now` explicitly.
 */
import crypto from 'node:crypto';
import type { CookieOptions } from 'express';

// ── Cookies / CSRF ──

export const REFRESH_COOKIE = 'santhe_rt';
export const CSRF_COOKIE = 'santhe_csrf';
export const CSRF_HEADER = 'x-csrf-token';
/** The refresh cookie is only ever sent to the auth endpoints. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export interface CookieContext {
  secure: boolean;
  maxAgeMs: number;
}

export function refreshCookieOptions(ctx: CookieContext): CookieOptions {
  return { httpOnly: true, sameSite: 'strict', secure: ctx.secure, path: REFRESH_COOKIE_PATH, maxAge: ctx.maxAgeMs };
}

/** Readable by JS on purpose: the web app copies it into the X-CSRF-Token header (double submit). */
export function csrfCookieOptions(ctx: CookieContext): CookieOptions {
  return { httpOnly: false, sameSite: 'strict', secure: ctx.secure, path: '/', maxAge: ctx.maxAgeMs };
}

/** Options used to clear a cookie must match path/flags of the original, minus maxAge. */
export function clearOptions(opts: CookieOptions): CookieOptions {
  const { maxAge: _maxAge, expires: _expires, ...rest } = opts;
  return rest;
}

/** Double-submit check: header must be present and equal (constant time) to the cookie. */
export function csrfMatches(cookieValue: unknown, headerValue: unknown): boolean {
  if (typeof cookieValue !== 'string' || typeof headerValue !== 'string') return false;
  if (cookieValue.length < 16 || headerValue.length !== cookieValue.length) return false;
  return crypto.timingSafeEqual(Buffer.from(cookieValue), Buffer.from(headerValue));
}

export const randomToken = (bytes: number) => crypto.randomBytes(bytes).toString('base64url');

// ── Refresh-token rotation ──

/** A second use of a rotated token this soon after rotation is two tabs refreshing at once, not theft. */
export const BENIGN_REUSE_WINDOW_MS = 20_000;

export type RefreshVerdict =
  | { kind: 'ok' }
  | { kind: 'expired' }
  | { kind: 'revoked' }
  | { kind: 'race' }
  | { kind: 'reuse' };

export function refreshVerdict(
  session: { rotatedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date,
): RefreshVerdict {
  if (session.rotatedAt) {
    return now.getTime() - session.rotatedAt.getTime() < BENIGN_REUSE_WINDOW_MS ? { kind: 'race' } : { kind: 'reuse' };
  }
  if (session.revokedAt) return { kind: 'revoked' };
  if (session.expiresAt.getTime() <= now.getTime()) return { kind: 'expired' };
  return { kind: 'ok' };
}

// ── OTP ──

export const OTP_DIGITS = 6;
export const OTP_TTL_MS = 5 * 60_000;
export const OTP_RESEND_COOLDOWN_MS = 30_000;
export const OTP_MAX_ATTEMPTS = 5;
/** Per-phone ceiling to stop SMS pumping from many IPs. */
export const OTP_MAX_PER_HOUR = 8;

/** Seconds until another code may be sent (0 = allowed now). */
export function resendWaitSeconds(lastSentAt: Date | null | undefined, now: Date): number {
  if (!lastSentAt) return 0;
  const remaining = OTP_RESEND_COOLDOWN_MS - (now.getTime() - lastSentAt.getTime());
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}

export type OtpState = 'missing' | 'consumed' | 'expired' | 'locked' | 'usable';

export function otpState(
  row: { expiresAt: Date; attempts: number; consumedAt: Date | null } | null | undefined,
  now: Date,
): OtpState {
  if (!row) return 'missing';
  if (row.consumedAt) return 'consumed';
  if (row.expiresAt.getTime() <= now.getTime()) return 'expired';
  if (row.attempts >= OTP_MAX_ATTEMPTS) return 'locked';
  return 'usable';
}

/** Attempts left after one more failure. */
export const attemptsLeftAfterFailure = (attempts: number) => Math.max(0, OTP_MAX_ATTEMPTS - (attempts + 1));

/** Material that is HMAC'd: binding the phone means a code can never be replayed for another number. */
export const otpMaterial = (phone: string, code: string) => `login:${phone}:${code}`;

export function maskPhone(phone: string): string {
  return phone.length > 4 ? `${phone.slice(0, 3)}••••••${phone.slice(-4)}` : phone;
}

// ── Devices ──

/** Short human label such as "Chrome on Android" for the active-devices list. */
export function describeUserAgent(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const os = /android/i.test(ua)
    ? 'Android'
    : /iphone|ipad|ipod/i.test(ua)
      ? 'iOS'
      : /windows/i.test(ua)
        ? 'Windows'
        : /mac os x|macintosh/i.test(ua)
          ? 'macOS'
          : /cros/i.test(ua)
            ? 'ChromeOS'
            : /linux/i.test(ua)
              ? 'Linux'
              : null;
  const browser = /edg\//i.test(ua)
    ? 'Edge'
    : /samsungbrowser/i.test(ua)
      ? 'Samsung Internet'
      : /opr\/|opera/i.test(ua)
        ? 'Opera'
        : /firefox|fxios/i.test(ua)
          ? 'Firefox'
          : /chrome|crios/i.test(ua)
            ? 'Chrome'
            : /safari/i.test(ua)
              ? 'Safari'
              : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? 'Unknown device';
}

export function deviceLabel(explicit: unknown, ua: string | null | undefined): string | null {
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim().slice(0, 60);
  return describeUserAgent(ua);
}

// ── WebAuthn ──

/** Reads the challenge the browser signed from clientDataJSON (base64url JSON). */
export function challengeFromClientData(clientDataJSON: unknown): string | null {
  if (typeof clientDataJSON !== 'string' || clientDataJSON.length > 4096) return null;
  try {
    const parsed = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8')) as { challenge?: unknown };
    return typeof parsed.challenge === 'string' && parsed.challenge.length > 0 ? parsed.challenge : null;
  } catch {
    return null;
  }
}
