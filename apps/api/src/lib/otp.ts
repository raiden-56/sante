import crypto from 'node:crypto';
import { env } from '../config/env.js';

/** Random numeric code using a CSPRNG. */
export function numericCode(digits: number): string {
  const max = 10 ** digits;
  return crypto.randomInt(0, max).toString().padStart(digits, '0');
}

export const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

/** HMAC so a leaked database alone cannot be used to brute-force short codes offline. */
export const hmac = (v: string) => crypto.createHmac('sha256', env.JWT_REFRESH_SECRET).update(v).digest('hex');

export const safeEqual = (a: string, b: string) => {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
};

/**
 * Delivery handover OTP. Derived from the order ID with a server secret, so it is stable,
 * never stored, visible only to the customer through an authorised endpoint, and checked by the rider app.
 */
export function deliveryOtpFor(orderId: string): string {
  const digest = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(`delivery-otp:${orderId}`).digest();
  return (digest.readUInt32BE(0) % 10_000).toString().padStart(4, '0');
}
