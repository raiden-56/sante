/**
 * Pure time/threshold helpers for background jobs. No database or env access, so they are unit tested directly.
 * All "calendar" logic is in India Standard Time (UTC+05:30, no daylight saving).
 */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
const IST_OFFSET_MS = 330 * MINUTE_MS;

/** How long a rider has to answer an offer before the job withdraws it. */
export const OFFER_TTL_MS = 90_000;
/** Minimum gap between two LOW_STOCK notifications for the same item at the same location. */
export const LOW_STOCK_COOLDOWN_MS = 12 * HOUR_MS;

/** Wall-clock parts of an instant in IST. `weekday`: 0 = Sunday … 6 = Saturday. */
export function istParts(now: Date) {
  const d = new Date(now.getTime() + IST_OFFSET_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate(), weekday: d.getUTCDay(), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

/** UTC instant of 00:00 IST on the IST calendar day containing `now`. */
export function istMidnight(now: Date): Date {
  const p = istParts(now);
  return new Date(Date.UTC(p.year, p.month, p.day) - IST_OFFSET_MS);
}

/** UTC instant of Monday 00:00 IST of the IST week containing `now`. */
export function istWeekStart(now: Date): Date {
  const p = istParts(now);
  const daysSinceMonday = (p.weekday + 6) % 7;
  return new Date(istMidnight(now).getTime() - daysSinceMonday * DAY_MS);
}

/**
 * Weekly settlement window. Returns the previous Monday-to-Monday week (IST) when `now` is a Monday at or after
 * 02:00 IST (gives late deliveries and night shifts time to close), otherwise null.
 */
export function settlementWindow(now: Date): { start: Date; end: Date } | null {
  const p = istParts(now);
  if (p.weekday !== 1 || p.hour < 2) return null;
  const end = istWeekStart(now);
  return { start: new Date(end.getTime() - 7 * DAY_MS), end };
}

/** Offers made before this instant have expired. */
export const offerExpiryCutoff = (now: Date, ttlMs = OFFER_TTL_MS) => new Date(now.getTime() - ttlMs);

export const isOfferExpired = (offeredAt: Date, now: Date, ttlMs = OFFER_TTL_MS) => now.getTime() - offeredAt.getTime() > ttlMs;

/** PLACED orders older than this instant are auto-rejected. Minutes are clamped to at least 1. */
export const autoRejectCutoff = (now: Date, minutes: number) => new Date(now.getTime() - Math.max(1, minutes) * MINUTE_MS);

/** Key used to de-duplicate low-stock alerts (stored in Notification.data as sourceId + variantId). */
export const lowStockKey = (sourceId: string, variantId: string) => `${sourceId}:${variantId}`;

export const isLowStock = (row: { availableQty: number; lowStockAt: number; isListed: boolean }) => row.isListed && row.availableQty <= row.lowStockAt;

/** True when no alert for this item was sent within the cooldown. */
export function shouldAlertLowStock(lastAlertAt: Date | null | undefined, now: Date, cooldownMs = LOW_STOCK_COOLDOWN_MS) {
  return !lastAlertAt || now.getTime() - lastAlertAt.getTime() >= cooldownMs;
}

/** Retention for the daily cleanup job. */
export function cleanupCutoffs(now: Date) {
  return {
    /** OTP codes, WebAuthn challenges and password reset tokens: delete once expired. */
    expiredBefore: now,
    /** Sessions: keep for 7 days after expiry (helps reuse-detection forensics). */
    sessionsExpiredBefore: new Date(now.getTime() - 7 * DAY_MS),
    /** Idempotency records: keep 2 days. */
    idempotencyBefore: new Date(now.getTime() - 2 * DAY_MS),
  };
}
