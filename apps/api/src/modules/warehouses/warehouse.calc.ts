import { compareBins } from '../retailers/report.utils.js';

/** Pure warehouse helpers (no database), unit-tested in test/unit/warehouse.test.ts. */

export interface PoItem {
  variantId: string;
  qty: number;
  costPaise: number;
  receivedQty: number;
}

export type PoStatus = 'DRAFT' | 'ORDERED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';

/** Normalise the JSON stored in PurchaseOrder.items. */
export function readPoItems(json: unknown): PoItem[] {
  if (!Array.isArray(json)) return [];
  return json
    .filter((i): i is Record<string, unknown> => !!i && typeof i === 'object')
    .map((i) => ({
      variantId: String(i.variantId ?? ''),
      qty: Number(i.qty ?? 0),
      costPaise: Number(i.costPaise ?? 0),
      receivedQty: Number(i.receivedQty ?? 0),
    }))
    .filter((i) => i.variantId);
}

export function poTotal(items: Array<{ qty: number; costPaise: number }>): number {
  return items.reduce((s, i) => s + i.qty * i.costPaise, 0);
}

/**
 * Apply a goods receipt to a purchase order.
 * Lines not on the PO and over-receipts are rejected (returned as errors, nothing is applied).
 */
export function applyReceipt(
  items: PoItem[],
  lines: Array<{ variantId: string; quantity: number }>,
): { ok: true; items: PoItem[]; status: PoStatus } | { ok: false; error: string; variantId: string } {
  const next = items.map((i) => ({ ...i }));
  for (const line of lines) {
    const item = next.find((i) => i.variantId === line.variantId);
    if (!item) return { ok: false, error: 'This item is not on the purchase order', variantId: line.variantId };
    if (item.receivedQty + line.quantity > item.qty) {
      return { ok: false, error: `Only ${item.qty - item.receivedQty} more can be received against this purchase order`, variantId: line.variantId };
    }
    item.receivedQty += line.quantity;
  }
  const complete = next.every((i) => i.receivedQty >= i.qty);
  const any = next.some((i) => i.receivedQty > 0);
  return { ok: true, items: next, status: complete ? 'RECEIVED' : any ? 'PARTIALLY_RECEIVED' : 'ORDERED' };
}

/** Allowed manual PO status changes (receipts move ORDERED → PARTIALLY_RECEIVED → RECEIVED automatically). */
export function canChangePoStatus(from: PoStatus, to: 'ORDERED' | 'CANCELLED'): boolean {
  if (to === 'ORDERED') return from === 'DRAFT';
  return from === 'DRAFT' || from === 'ORDERED';
}

/** Order pick lines along the aisle (natural bin order, unbinned last, then product name). */
export function sortPickLines<T extends { binLocation: string | null; productName: string }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => compareBins(a.binLocation, b.binLocation) || a.productName.localeCompare(b.productName));
}

/** Stock valuation: on-hand units (available + reserved) × latest batch cost; variants without a batch are unvalued. */
export function stockValuation(
  rows: Array<{ variantId: string; availableQty: number; reservedQty: number }>,
  latestCost: Map<string, number>,
): { valuePaise: number; unvalued: number; perVariant: Map<string, number | null> } {
  let value = 0;
  let unvalued = 0;
  const perVariant = new Map<string, number | null>();
  for (const r of rows) {
    const cost = latestCost.get(r.variantId);
    if (cost === undefined) {
      unvalued++;
      perVariant.set(r.variantId, null);
      continue;
    }
    const v = (r.availableQty + r.reservedQty) * cost;
    perVariant.set(r.variantId, v);
    value += v;
  }
  return { valuePaise: value, unvalued, perVariant };
}

/** Units of a batch that can still be written off as expired without driving stock negative. */
export function expirableQty(batchRemaining: number, availableQty: number): number {
  return Math.max(0, Math.min(batchRemaining, availableQty));
}

/** Merge duplicate lines of a transfer / receipt so each variant is moved once. */
export function mergeLines<T extends { variantId: string }>(lines: T[], qty: (l: T) => number): Array<{ variantId: string; qty: number }> {
  const map = new Map<string, number>();
  for (const l of lines) map.set(l.variantId, (map.get(l.variantId) ?? 0) + qty(l));
  return [...map.entries()].map(([variantId, q]) => ({ variantId, qty: q }));
}
