import rateLimit from 'express-rate-limit';
import { isTest } from '../config/env.js';

const common = { standardHeaders: 'draft-7' as const, legacyHeaders: false, skip: () => isTest };
const message = (msg: string) => ({ error: { code: 'RATE_LIMITED', message: msg } });

/** General API budget per IP. */
export const apiLimiter = rateLimit({ ...common, windowMs: 60_000, limit: 300, message: message('Too many requests') });

/** Login / OTP endpoints – slows brute force and SMS pumping. */
export const authLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: 20,
  message: message('Too many sign-in attempts. Try again in a few minutes.'),
});

/** Sensitive money actions (payment verification, reversal). */
export const sensitiveLimiter = rateLimit({ ...common, windowMs: 60_000, limit: 30, message: message('Slow down') });
