/**
 * Pure helpers used by the admin module. No Prisma, no env: safe to unit test without a database.
 */

export const DAY_MS = 86_400_000;
/** India Standard Time offset (UTC+05:30), in minutes. */
export const IST_OFFSET_MIN = 330;

/** Matches a plain calendar date such as 2026-12-08 (no time part). */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Resolves an inclusive-from / exclusive-to date range for reports.
 * - Date-only values are interpreted as IST calendar days; `to` then includes that whole day.
 * - Defaults: the last 30 days up to now.
 * - Ranges longer than `maxDays` are clamped from the end.
 */
export function resolveRange(from?: string | null, to?: string | null, now = new Date(), maxDays = 400): { from: Date; to: Date } {
  const parse = (v: string, endOfDay: boolean): Date | null => {
    if (DATE_ONLY.test(v)) {
      const [y, m, d] = v.split('-').map(Number) as [number, number, number];
      // Midnight IST of that calendar day, expressed in UTC.
      const startUtc = Date.UTC(y, m - 1, d) - IST_OFFSET_MIN * 60_000;
      return new Date(endOfDay ? startUtc + DAY_MS : startUtc);
    }
    const dt = new Date(v);
    return Number.isNaN(dt.getTime()) ? null : dt;
  };
  let end = (to && parse(to, true)) || now;
  let start = (from && parse(from, false)) || new Date(end.getTime() - 30 * DAY_MS);
  if (start > end) [start, end] = [end, start];
  if (end.getTime() - start.getTime() > maxDays * DAY_MS) start = new Date(end.getTime() - maxDays * DAY_MS);
  return { from: start, to: end };
}

/** IST calendar date (YYYY-MM-DD) for a UTC instant. */
export function istDateKey(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

/** Every IST calendar day touched by [from, to), as YYYY-MM-DD labels. */
export function istDays(from: Date, to: Date, cap = 400): string[] {
  const out: string[] = [];
  const first = istDateKey(from);
  let cursor = Date.parse(`${first}T00:00:00Z`);
  const last = istDateKey(new Date(to.getTime() - 1));
  const lastMs = Date.parse(`${last}T00:00:00Z`);
  while (cursor <= lastMs && out.length < cap) {
    out.push(new Date(cursor).toISOString().slice(0, 10));
    cursor += DAY_MS;
  }
  return out;
}

/** Fill gaps in a sparse series so charts show zero days instead of skipping them. */
export function fillSeries(labels: string[], rows: Array<{ label: string; value: number }>): Array<{ label: string; value: number }> {
  const map = new Map(rows.map((r) => [r.label, r.value]));
  return labels.map((label) => ({ label, value: map.get(label) ?? 0 }));
}

/** Platform revenue for one delivered order: commission (shop orders) + delivery fee + handling fee. */
export function orderRevenue(o: { sourceType: 'SHOP' | 'WAREHOUSE'; commissionPaise: number; deliveryFeePaise: number; handlingFeePaise: number }) {
  return (o.sourceType === 'SHOP' ? o.commissionPaise : 0) + o.deliveryFeePaise + o.handlingFeePaise;
}

/** delivered / (delivered + cancelled after pickup); 0 when nothing was attempted. Rounded to 4 decimals. */
export function deliverySuccessRate(delivered: number, cancelledAfterPickup: number): number {
  const attempts = delivered + cancelledAfterPickup;
  if (attempts <= 0) return 0;
  return Math.round((delivered / attempts) * 10_000) / 10_000;
}

/** Share of customers with 2+ orders, 0..1, rounded to 4 decimals. */
export function repeatRate(customers: number, repeatCustomers: number): number {
  if (customers <= 0) return 0;
  return Math.round((repeatCustomers / customers) * 10_000) / 10_000;
}

/** Shows only the last 4 digits of an account number. */
export function maskAccount(v: string | null | undefined): string | null {
  if (!v) return null;
  const digits = v.replace(/\s/g, '');
  if (digits.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, digits.length - 4))}${digits.slice(-4)}`;
}

/** PAN: keep first 2 and last 1 characters. */
export function maskPan(v: string | null | undefined): string | null {
  if (!v) return null;
  if (v.length < 4) return '••••';
  return `${v.slice(0, 2)}${'•'.repeat(v.length - 3)}${v.slice(-1)}`;
}

/** URL-safe slug from an English (or transliterated) name. Non-Latin names fall back to `fallback`. */
export function slugify(name: string, fallback = 'item'): string {
  const s = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return s || fallback;
}

/** First free slug among base, base-2, base-3, … given the slugs already taken. */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  if (!set.has(base)) return base;
  for (let i = 2; i < 10_000; i++) {
    const candidate = `${base}-${i}`;
    if (!set.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/**
 * How much may still be refunded on an order: money actually received minus refunds already processed.
 * Never negative.
 */
export function refundableAmount(receivedPaise: number, processedRefundsPaise: number): number {
  return Math.max(0, receivedPaise - processedRefundsPaise);
}

/** Allowed refund status moves. REJECTED and PROCESSED are final. */
export const REFUND_TRANSITIONS: Record<string, string[]> = {
  REQUESTED: ['APPROVED', 'REJECTED', 'PROCESSED'],
  APPROVED: ['PROCESSED', 'REJECTED'],
  REJECTED: [],
  PROCESSED: [],
};

/** Allowed approval moves for shops and riders. */
export function canDecide(current: string, decision: 'APPROVED' | 'REJECTED' | 'SUSPENDED'): boolean {
  switch (decision) {
    case 'APPROVED':
      return ['DRAFT', 'PENDING', 'REJECTED', 'SUSPENDED'].includes(current);
    case 'REJECTED':
      return ['DRAFT', 'PENDING'].includes(current);
    case 'SUSPENDED':
      return current === 'APPROVED';
  }
}

/** Settlement status moves allowed from the admin screen (PAID only via /pay). */
export const SETTLEMENT_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['PROCESSING', 'ON_HOLD', 'PAID'],
  PROCESSING: ['PENDING', 'ON_HOLD', 'PAID'],
  ON_HOLD: ['PENDING', 'PROCESSING', 'PAID'],
  PAID: [],
};

/** Splits a list into chunks (used for batched broadcasts). */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** BigInt / Decimal / string from raw SQL aggregates → number. */
export function num(v: unknown): number {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'bigint') return Number(v);
  const n = Number(String(v));
  return Number.isFinite(n) ? n : 0;
}

/** Coupon rules the shared schema cannot express on its own (also applied to merged values on update). */
export function couponProblems(c: {
  type: 'FLAT' | 'PERCENT' | 'FREE_DELIVERY';
  valueBps: number;
  flatPaise: number;
  startsAt: Date;
  endsAt: Date;
  shopId?: string | null;
  sourceType?: 'SHOP' | 'WAREHOUSE' | null;
}): string | null {
  if (!(c.endsAt > c.startsAt)) return 'The end date must be after the start date';
  if (c.type === 'PERCENT' && !(c.valueBps > 0)) return 'Enter the percentage discount';
  if (c.type === 'FLAT' && !(c.flatPaise > 0)) return 'Enter the flat discount amount';
  if (c.shopId && c.sourceType === 'WAREHOUSE') return 'A shop-specific coupon cannot be limited to warehouse orders';
  return null;
}
