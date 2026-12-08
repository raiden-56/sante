import { rupeesToPaise, type LatLng, type AssignmentStatus, type OrderStatus, type PaymentStatus } from '@santhe/shared';

/** The rider app sends at most one location update per this interval. */
export const LOCATION_INTERVAL_MS = 15_000;
/** How long the rider has to answer an offer before it moves to the next rider. */
export const OFFER_WINDOW_SECONDS = 60;

const coord = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** Google Maps turn-by-turn directions (opens the Maps app on phones). */
export function googleMapsDirectionsUrl(destination: LatLng, origin?: LatLng | null): string {
  const parts = [`api=1`, `destination=${coord(destination)}`, `travelmode=driving`];
  if (origin) parts.splice(1, 0, `origin=${coord(origin)}`);
  return `https://www.google.com/maps/dir/?${parts.join('&')}`;
}

/** OpenStreetMap fallback: a route when the rider's position is known, otherwise a pin. */
export function osmUrl(destination: LatLng, origin?: LatLng | null): string {
  if (origin) return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${coord(origin)}%3B${coord(destination)}`;
  const lat = destination.lat.toFixed(6);
  const lng = destination.lng.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
}

export function telHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const clean = phone.replace(/[^\d+]/g, '');
  return clean ? `tel:${clean}` : null;
}

/** Seconds left to answer an offer. Clamped to [0, window] so a skewed clock never shows more than the window. */
export function offerSecondsLeft(offeredAt: string, now: number, windowSeconds = OFFER_WINDOW_SECONDS): number {
  const elapsed = (now - Date.parse(offeredAt)) / 1000;
  if (Number.isNaN(elapsed)) return 0;
  return Math.min(windowSeconds, Math.max(0, Math.ceil(windowSeconds - elapsed)));
}

/** Throttle rule for location updates. */
export function shouldSendLocation(lastSentAt: number | null, now: number, intervalMs = LOCATION_INTERVAL_MS): boolean {
  return lastSentAt == null || now - lastSentAt >= intervalMs;
}

/** "120", "120.5", "120.50" → paise. Anything else → null. */
export function rupeesInputToPaise(input: string): number | null {
  const v = input.trim().replace(/,/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(v)) return null;
  return rupeesToPaise(Number(v));
}

export function paiseToRupeesInput(paise: number): string {
  const r = paise / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2);
}

/** Fresh client idempotency key; falls back when crypto.randomUUID is unavailable (non-secure context). */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const TASK_STEPS = ['goToPickup', 'pickedUp', 'onTheWay', 'payment', 'handover'] as const;
export type TaskStep = (typeof TASK_STEPS)[number];

/**
 * Index of the current step in TASK_STEPS (5 = all done).
 * Go to pickup → Picked up (start trip) → On the way → Payment → Handover.
 */
export function currentTaskStep(assignment: AssignmentStatus, order: OrderStatus, payment: PaymentStatus | null | undefined): number {
  if (assignment === 'DELIVERED' || order === 'DELIVERED') return 5;
  if (order === 'RIDER_ASSIGNED' || order === 'PACKED' || assignment === 'ACCEPTED' || assignment === 'OFFERED') return 0;
  if (order === 'PICKED_UP') return 1;
  if (order === 'OUT_FOR_DELIVERY') return payment === 'VERIFIED' ? 4 : 2;
  return 0;
}

/** Statuses from which a rider can still record a payment. */
export const CONFIRMABLE_PAYMENT: PaymentStatus[] = ['PENDING', 'AWAITING_VERIFICATION', 'PARTIALLY_PAID', 'DISPUTED'];

/** "Incorrect OTP. 3 attempts left." → 3 */
export function attemptsLeftFrom(message: string | null | undefined): number | null {
  const m = message?.match(/(\d+)\s+attempts?\s+left/i);
  return m ? Number(m[1]) : null;
}

/** Splits a pasted / typed string into at most `length` digits. */
export function otpDigits(value: string, length = 4): string[] {
  return value.replace(/\D/g, '').slice(0, length).split('');
}

export function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch {
    /* unsupported */
  }
}
