import { formatINR } from '@santhe/shared';

/** Display helpers for the admin console. Dates are shown in India Standard Time. */

export { formatINR };

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

export const fmtDate = (iso: string | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : '–');
export const fmtDateTime = (iso: string | null | undefined) => (iso ? dateTimeFmt.format(new Date(iso)) : '–');

/** 0.9412 → "94.1%" */
export const fmtRatio = (r: number | null | undefined, digits = 1) => (r == null ? '–' : `${(r * 100).toFixed(digits)}%`);

/** 1250 bps → "12.5%" */
export const fmtBps = (bps: number | null | undefined) => (bps == null ? '–' : `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`);

/** Compact rupees for chart axes: ₹1.2L, ₹3.4K. */
export function fmtINRCompact(paise: number): string {
  const r = paise / 100;
  const abs = Math.abs(r);
  if (abs >= 1_00_00_000) return `₹${(r / 1_00_00_000).toFixed(1)}Cr`;
  if (abs >= 1_00_000) return `₹${(r / 1_00_000).toFixed(1)}L`;
  if (abs >= 1_000) return `₹${(r / 1_000).toFixed(1)}K`;
  return `₹${Math.round(r)}`;
}

/** ₹ input (string or number) → paise integer; NaN-safe. */
export const rupeesInputToPaise = (v: string | number) => {
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** Paise → rupee number for form inputs. */
export const paiseToRupeesInput = (p: number | null | undefined) => (p == null ? '' : String(p / 100));

/** YYYY-MM-DD for <input type="date"> in IST. */
export function istDateInput(d: Date = new Date()): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export const daysAgoInput = (days: number) => istDateInput(new Date(Date.now() - days * 86_400_000));
