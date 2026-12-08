import { paiseToRupees, rupeesToPaise } from '@santhe/shared';

/** Pure helpers for stock inward and purchase orders – unit-tested. */

export interface InwardLineForm {
  variantId: string;
  productName: string;
  variantLabel: string;
  sku: string;
  barcode: string | null;
  quantity: number;
  costRupees: number | string;
  batchNumber: string;
  mfgDate: string;
  expiryDate: string;
}

export interface PoItemLike {
  variantId: string;
  qty: number;
  costPaise: number;
  receivedQty: number;
  productName: string;
  variantLabel: string;
  sku: string;
  barcode: string | null;
}

/** Default batch number: B + IST date (YYMMDD), editable by the receiver. */
export function defaultBatchNumber(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000).toISOString().slice(2, 10).replace(/-/g, '');
  return `B${ist}`;
}

/** Selecting a PO pre-fills one line per item that still has a remaining quantity. */
export function linesFromPurchaseOrder(items: PoItemLike[], batchNumber = defaultBatchNumber()): InwardLineForm[] {
  return items
    .map((i) => ({ item: i, remaining: Math.max(0, i.qty - i.receivedQty) }))
    .filter((x) => x.remaining > 0)
    .map(({ item, remaining }) => ({
      variantId: item.variantId,
      productName: item.productName,
      variantLabel: item.variantLabel,
      sku: item.sku,
      barcode: item.barcode,
      quantity: remaining,
      costRupees: paiseToRupees(item.costPaise),
      batchNumber,
      mfgDate: '',
      expiryDate: '',
    }));
}

/** Convert form lines to the stockInwardSchema payload (dates as ISO strings, cost in paise). */
export function inwardPayloadItems(lines: InwardLineForm[]) {
  return lines.map((l) => ({
    variantId: l.variantId,
    quantity: Math.floor(Number(l.quantity)),
    costPaise: rupeesToPaise(Number(l.costRupees) || 0),
    batchNumber: l.batchNumber.trim(),
    mfgDate: l.mfgDate ? new Date(`${l.mfgDate}T00:00:00+05:30`).toISOString() : null,
    expiryDate: l.expiryDate ? new Date(`${l.expiryDate}T00:00:00+05:30`).toISOString() : null,
  }));
}

/** Total cost of the receipt in paise. */
export function inwardTotalPaise(lines: Array<{ quantity: number; costRupees: number | string }>): number {
  return lines.reduce((s, l) => s + Math.floor(Number(l.quantity) || 0) * rupeesToPaise(Number(l.costRupees) || 0), 0);
}

/** Days between today and an ISO date (negative = past). */
export function daysUntil(iso: string | null, now: Date = new Date()): number | null {
  if (!iso) return null;
  return Math.floor((new Date(iso).getTime() - now.getTime()) / 86_400_000);
}
