import type { TicketCategory } from '@santhe/shared';

/** Pure helpers for the admin operations pages (unit tested in opsUtils.ops.test.ts). */

/** The API requires an order for every ticket category except these. */
export const ORDERLESS_CATEGORIES: TicketCategory[] = ['ACCOUNT_ISSUE', 'OTHER', 'PAYMENT_ISSUE'];
export const categoryNeedsOrder = (c: TicketCategory | '' | undefined) => !!c && !ORDERLESS_CATEGORIES.includes(c as TicketCategory);

/** "12.5" (%) → 1250 bps. Empty → null. */
export function pctToBps(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace('%', '').trim());
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** 1250 bps → "12.5" for a % input. */
export const bpsToPct = (bps: number | null | undefined) => (bps == null ? '' : String(bps / 100));

/** "₹ 1,250.50" / 1250.5 → 125050 paise. Empty or invalid → null. */
export function rupeesToPaiseOrNull(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** Paise → rupee string for inputs ("25", "12.5"). */
export const paiseToRupeeString = (p: number | null | undefined) => (p == null ? '' : String(p / 100));

/** ISO → value for <input type="datetime-local"> in the browser's local time. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> value → ISO string (null when empty/invalid). */
export function localInputToIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Valid Karnataka PIN code (5xxxxx). */
export const isPincode = (v: string) => /^5\d{5}$/.test(v.trim());

/** Splits pasted text ("582101, 582102 582103") into unique valid PIN codes plus rejects. */
export function parsePincodes(text: string): { valid: string[]; invalid: string[] } {
  const parts = text.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) (isPincode(p) ? valid : invalid).push(p);
  return { valid: [...new Set(valid)], invalid };
}

/** Defensive JSON array reader for documents/licences stored as Json. */
export function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

export const isPdf = (url: string) => /\.pdf($|\?)/i.test(url);

/** Slug from a name (mirrors the API's slugify for categories/brands). */
export function slugFrom(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
