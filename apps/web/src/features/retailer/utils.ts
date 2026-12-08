import type { OrderStatus, ShopRegistrationInput } from '@santhe/shared';

/** Pure helpers for the retailer feature (unit-tested in __tests__/utils.test.ts). */

export type OrderTabKey = 'new' | 'preparing' | 'ready' | 'out' | 'completed' | 'cancelled';

export const ORDER_TABS: ReadonlyArray<{ key: OrderTabKey; statuses: OrderStatus[] }> = [
  { key: 'new', statuses: ['PLACED'] },
  { key: 'preparing', statuses: ['ACCEPTED', 'PREPARING'] },
  { key: 'ready', statuses: ['PACKED', 'RIDER_ASSIGNED'] },
  { key: 'out', statuses: ['PICKED_UP', 'OUT_FOR_DELIVERY'] },
  { key: 'completed', statuses: ['DELIVERED'] },
  { key: 'cancelled', statuses: ['CANCELLED', 'REJECTED'] },
];

export function statusesForTab(key: OrderTabKey): OrderStatus[] {
  return ORDER_TABS.find((t) => t.key === key)?.statuses ?? ['PLACED'];
}

export function tabForStatus(status: OrderStatus): OrderTabKey {
  return ORDER_TABS.find((t) => t.statuses.includes(status))?.key ?? 'new';
}

/** Badge count for a tab from the /orders/counts response (only active statuses are counted). */
export function tabCount(counts: Partial<Record<OrderStatus, number>> | undefined, key: OrderTabKey): number {
  if (!counts) return 0;
  return statusesForTab(key).reduce((s, st) => s + (counts[st] ?? 0), 0);
}

export const PREP_TIME_CHIPS = [5, 10, 15, 20] as const;

/** Parse a rupee amount typed by a person ("42", "42.5", "₹1,250.00") into paise; NaN when invalid. */
export function rupeesToPaiseInput(value: string | number): number {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : NaN;
  const cleaned = value.replace(/[₹,\s]/g, '');
  if (!cleaned) return NaN;
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return NaN;
  return Math.round(Number(cleaned) * 100);
}

/** Paise → editable rupee string without trailing zeros ("4250" → "42.5"). */
export function paiseToRupeesInput(paise: number | null | undefined): string {
  if (paise == null || !Number.isFinite(paise)) return '';
  const r = paise / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, '');
}

export const bpsToPct = (bps: number) => bps / 100;
export const pctToBps = (pct: number) => Math.round(pct * 100);

/** Wizard steps and the fields validated before moving past each one. */
export const REGISTRATION_STEPS: ReadonlyArray<{ key: 'owner' | 'location' | 'photos' | 'licences' | 'bank' | 'review'; fields: Array<keyof ShopRegistrationInput> }> = [
  { key: 'owner', fields: ['ownerName', 'shopName', 'shopNameKn', 'phone', 'email', 'category', 'businessName', 'gstin'] },
  { key: 'location', fields: ['addressLine', 'pincode', 'lat', 'lng', 'serviceRadiusKm', 'openingTime', 'closingTime'] },
  { key: 'photos', fields: ['photos'] },
  { key: 'licences', fields: ['licences'] },
  { key: 'bank', fields: ['bankAccountNo', 'bankIfsc', 'bankHolder'] },
  { key: 'review', fields: [] },
];

/** Index of the first step containing any of the given (server-reported) field names, or -1. */
export function stepForFields(fields: string[]): number {
  return REGISTRATION_STEPS.findIndex((s) => s.fields.some((f) => fields.includes(f)));
}

/** True when the number of new (PLACED) orders went up since the last observation. */
export function placedCountRose(previous: number | null | undefined, next: number | null | undefined): boolean {
  if (previous == null || next == null) return false;
  return next > previous;
}

/** Stock count reconciliation preview: lines with an entered count and their difference. */
export function countDifferences(
  rows: Array<{ variantId: string; availableQty: number }>,
  counted: Record<string, string>,
): Array<{ variantId: string; system: number; counted: number; delta: number }> {
  const out: Array<{ variantId: string; system: number; counted: number; delta: number }> = [];
  for (const r of rows) {
    const raw = counted[r.variantId];
    if (raw === undefined || raw.trim() === '' || !/^\d+$/.test(raw.trim())) continue;
    const c = Number(raw.trim());
    out.push({ variantId: r.variantId, system: r.availableQty, counted: c, delta: c - r.availableQty });
  }
  return out;
}

/** YYYY-MM-DD for <input type="date"> in local time. */
export function dateInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Inclusive date-input range → API [from, to) ISO strings (to is the next midnight). */
export function rangeToApi(from: string, to: string): { from?: string; to?: string } {
  const f = from ? new Date(`${from}T00:00:00`) : undefined;
  const t = to ? new Date(`${to}T00:00:00`) : undefined;
  if (t) t.setDate(t.getDate() + 1);
  return { from: f && !Number.isNaN(f.getTime()) ? f.toISOString() : undefined, to: t && !Number.isNaN(t.getTime()) ? t.toISOString() : undefined };
}

export const PAYMENT_CONFIRMABLE = ['PENDING', 'AWAITING_VERIFICATION', 'PARTIALLY_PAID', 'DISPUTED'] as const;

export function canConfirmPayment(p: { type: string; status: string } | null | undefined, orderStatus: OrderStatus): boolean {
  if (!p || p.type !== 'UPI_QR') return false;
  if (orderStatus === 'CANCELLED' || orderStatus === 'REJECTED') return false;
  return (PAYMENT_CONFIRMABLE as readonly string[]).includes(p.status);
}

/** Short beep with WebAudio; silently does nothing where audio is unavailable or blocked. */
export function playBeep(frequency = 880, durationMs = 150) {
  try {
    const Ctor: typeof AudioContext | undefined =
      typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
    if (!Ctor) return;
    const ctx = new Ctor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
    osc.onended = () => void ctx.close().catch(() => undefined);
  } catch {
    /* autoplay policy or no audio device */
  }
}
