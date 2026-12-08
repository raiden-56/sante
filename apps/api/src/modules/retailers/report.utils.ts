import type { SeriesPoint } from '@santhe/shared';

/**
 * Pure date/series helpers shared by retailer and warehouse reports.
 * Business days are India Standard Time (UTC+05:30) regardless of the server's timezone.
 */

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** Start of the IST calendar day containing `d`, as a UTC instant. */
export function istDayStart(d: Date = new Date()): Date {
  const shifted = d.getTime() + IST_OFFSET_MS;
  return new Date(shifted - (((shifted % DAY_MS) + DAY_MS) % DAY_MS) - IST_OFFSET_MS);
}

/** "YYYY-MM-DD" of the IST calendar day containing `d`. */
export function istDateKey(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY_MS);
}

/**
 * Bucket values into one point per IST day for the `days` days ending today (oldest first).
 * Days without data are present with value 0 so charts do not skip dates.
 */
export function dailySeries<T>(items: T[], at: (item: T) => Date, value: (item: T) => number, days: number, now: Date = new Date()): SeriesPoint[] {
  const start = addDays(istDayStart(now), -(days - 1));
  const buckets = new Map<string, number>();
  for (let i = 0; i < days; i++) buckets.set(istDateKey(addDays(start, i)), 0);
  for (const item of items) {
    const key = istDateKey(at(item));
    if (buckets.has(key)) buckets.set(key, buckets.get(key)! + value(item));
  }
  return [...buckets.entries()].map(([label, v]) => ({ label, value: v }));
}

/** Clamp a [from, to) report range: defaults to the last `defaultDays` days, max `maxDays`. */
export function reportRange(from: Date | undefined, to: Date | undefined, defaultDays = 30, maxDays = 366): { from: Date; to: Date } {
  const end = to ?? addDays(istDayStart(), 1);
  let start = from ?? addDays(end, -defaultDays);
  if (start > end) start = addDays(end, -defaultDays);
  if (end.getTime() - start.getTime() > maxDays * DAY_MS) start = addDays(end, -maxDays);
  return { from: start, to: end };
}

/** First name only – shops see just enough to greet the customer. */
export function firstName(fullName: string | null | undefined): string {
  return (fullName ?? '').trim().split(/\s+/)[0] ?? '';
}

/** Natural, case-insensitive comparison so bins sort A-2 before A-10; empty bins go last. */
export function compareBins(a: string | null | undefined, b: string | null | undefined): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

/** Lowercase URL slug from a product name (Kannada/other scripts are dropped). */
export function slugify(name: string): string {
  return (
    name
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'product'
  );
}
