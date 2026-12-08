import { rupeesToPaise } from '@santhe/shared';

/**
 * Pure parsing/validation of the shop inventory CSV (no database). Unit-tested.
 *
 * Columns (header row required, extra columns are ignored, order does not matter):
 *   sku           required – the variant SKU
 *   price         selling price in rupees, e.g. 42 or 42.50 (blank = keep current)
 *   discount_pct  0–90, e.g. 5 or 7.5 (blank = keep current)
 *   stock         target available quantity, whole number ≥ 0 (blank = keep current);
 *                 the difference to the current quantity is applied as an ADJUSTMENT
 *   listed        yes/no, true/false, 1/0 (blank = keep current)
 */

export const INVENTORY_CSV_COLUMNS = ['sku', 'price', 'discount_pct', 'stock', 'listed'] as const;
export const MAX_IMPORT_ROWS = 2000;

export interface InventoryCsvRow {
  sku: string;
  pricePaise?: number;
  discountBps?: number;
  stock?: number;
  listed?: boolean;
}

export type ParsedRow = { ok: true; value: InventoryCsvRow } | { ok: false; sku: string; message: string };

const TRUE = new Set(['yes', 'y', 'true', '1', 'listed']);
const FALSE = new Set(['no', 'n', 'false', '0', 'unlisted']);

export function parseInventoryCsvRow(values: Record<string, string>): ParsedRow {
  const sku = (values.sku ?? '').trim();
  if (!sku) return { ok: false, sku: '', message: 'SKU is required' };
  const out: InventoryCsvRow = { sku };
  const errors: string[] = [];

  const price = (values.price ?? '').replace(/[₹,\s]/g, '');
  if (price) {
    if (!/^\d+(\.\d{1,2})?$/.test(price)) errors.push('price must be a number in rupees with at most 2 decimals');
    else {
      const p = rupeesToPaise(Number(price));
      if (p < 1) errors.push('price must be greater than 0');
      else out.pricePaise = p;
    }
  }

  const disc = (values.discount_pct ?? '').replace(/[%\s]/g, '');
  if (disc) {
    if (!/^\d+(\.\d{1,2})?$/.test(disc)) errors.push('discount_pct must be a number');
    else {
      const bps = Math.round(Number(disc) * 100);
      if (bps > 9000) errors.push('discount_pct cannot exceed 90');
      else out.discountBps = bps;
    }
  }

  const stock = (values.stock ?? '').trim();
  if (stock) {
    if (!/^\d+$/.test(stock)) errors.push('stock must be a whole number ≥ 0');
    else if (Number(stock) > 1_000_000) errors.push('stock is too large');
    else out.stock = Number(stock);
  }

  const listed = (values.listed ?? '').trim().toLowerCase();
  if (listed) {
    if (TRUE.has(listed)) out.listed = true;
    else if (FALSE.has(listed)) out.listed = false;
    else errors.push('listed must be yes or no');
  }

  if (errors.length) return { ok: false, sku, message: errors.join('; ') };
  if (out.pricePaise === undefined && out.discountBps === undefined && out.stock === undefined && out.listed === undefined) {
    return { ok: false, sku, message: 'Nothing to update on this row' };
  }
  return { ok: true, value: out };
}

/** Header check: sku is mandatory, at least one data column must be present. */
export function validateInventoryCsvHeaders(headers: string[]): string | null {
  if (!headers.includes('sku')) return 'The CSV must have a "sku" column';
  if (!INVENTORY_CSV_COLUMNS.slice(1).some((c) => headers.includes(c))) {
    return 'Add at least one of the columns price, discount_pct, stock, listed';
  }
  return null;
}

/** Stock count reconciliation: the ledger delta for each counted line (zero deltas are skipped). */
export function reconciliationDeltas(
  counts: Array<{ variantId: string; countedQty: number }>,
  current: Map<string, number>,
): Array<{ variantId: string; before: number; counted: number; delta: number }> {
  const out: Array<{ variantId: string; before: number; counted: number; delta: number }> = [];
  for (const c of counts) {
    const before = current.get(c.variantId);
    if (before === undefined) continue;
    out.push({ variantId: c.variantId, before, counted: c.countedQty, delta: c.countedQty - before });
  }
  return out;
}
