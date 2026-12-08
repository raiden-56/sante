import { describe, expect, it } from 'vitest';
import { parseInventoryCsvRow, reconciliationDeltas, validateInventoryCsvHeaders } from '../../src/modules/retailers/inventory.csv.js';
import { compareBins, dailySeries, firstName, istDateKey, istDayStart, reportRange, slugify } from '../../src/modules/retailers/report.utils.js';

describe('inventory CSV rows', () => {
  it('parses a full row (price in rupees, discount in %)', () => {
    expect(parseInventoryCsvRow({ sku: 'SN-TOOR-DAL-1', price: '82.50', discount_pct: '7.5', stock: '40', listed: 'yes' })).toEqual({
      ok: true,
      value: { sku: 'SN-TOOR-DAL-1', pricePaise: 8250, discountBps: 750, stock: 40, listed: true },
    });
  });

  it('treats blank columns as "keep current"', () => {
    expect(parseInventoryCsvRow({ sku: 'SN-ONION-1', price: '', stock: '0' })).toEqual({ ok: true, value: { sku: 'SN-ONION-1', stock: 0 } });
  });

  it('accepts ₹, thousands separators and % signs', () => {
    const r = parseInventoryCsvRow({ sku: 'X', price: '₹1,250', discount_pct: '10%' });
    expect(r).toEqual({ ok: true, value: { sku: 'X', pricePaise: 125_000, discountBps: 1000 } });
  });

  it('understands listed yes/no variants', () => {
    for (const v of ['no', 'N', 'false', '0', 'unlisted']) {
      const r = parseInventoryCsvRow({ sku: 'X', listed: v });
      expect(r.ok && r.value.listed).toBe(false);
    }
  });

  it('rejects bad values with a combined message', () => {
    const r = parseInventoryCsvRow({ sku: 'X', price: 'abc', stock: '-3', discount_pct: '95', listed: 'maybe' });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toContain('price');
      expect(r.message).toContain('stock');
      expect(r.message).toContain('discount_pct');
      expect(r.message).toContain('listed');
    }
  });

  it('requires a SKU and at least one change', () => {
    expect(parseInventoryCsvRow({ sku: '' })).toMatchObject({ ok: false, message: 'SKU is required' });
    expect(parseInventoryCsvRow({ sku: 'X' })).toMatchObject({ ok: false, message: 'Nothing to update on this row' });
  });

  it('rejects zero price and fractional stock', () => {
    expect(parseInventoryCsvRow({ sku: 'X', price: '0' }).ok).toBe(false);
    expect(parseInventoryCsvRow({ sku: 'X', stock: '2.5' }).ok).toBe(false);
  });

  it('validates headers', () => {
    expect(validateInventoryCsvHeaders(['sku', 'price'])).toBeNull();
    expect(validateInventoryCsvHeaders(['price'])).toMatch(/sku/);
    expect(validateInventoryCsvHeaders(['sku', 'product'])).toMatch(/at least one/);
  });
});

describe('stock count reconciliation', () => {
  it('computes signed deltas and skips unknown variants', () => {
    const current = new Map([
      ['a', 10],
      ['b', 4],
      ['c', 0],
    ]);
    expect(
      reconciliationDeltas(
        [
          { variantId: 'a', countedQty: 8 },
          { variantId: 'b', countedQty: 4 },
          { variantId: 'c', countedQty: 3 },
          { variantId: 'zzz', countedQty: 1 },
        ],
        current,
      ),
    ).toEqual([
      { variantId: 'a', before: 10, counted: 8, delta: -2 },
      { variantId: 'b', before: 4, counted: 4, delta: 0 },
      { variantId: 'c', before: 0, counted: 3, delta: 3 },
    ]);
  });
});

describe('IST report helpers', () => {
  it('starts the business day at midnight IST', () => {
    // 2026-03-10 20:00 UTC = 2026-03-11 01:30 IST → day starts 2026-03-10 18:30 UTC
    expect(istDayStart(new Date('2026-03-10T20:00:00Z')).toISOString()).toBe('2026-03-10T18:30:00.000Z');
    // 2026-03-10 10:00 UTC = 15:30 IST same day
    expect(istDayStart(new Date('2026-03-10T10:00:00Z')).toISOString()).toBe('2026-03-09T18:30:00.000Z');
    expect(istDateKey(new Date('2026-03-10T19:00:00Z'))).toBe('2026-03-11');
  });

  it('builds a gap-free daily series ending today', () => {
    const now = new Date('2026-03-14T06:00:00Z');
    const series = dailySeries(
      [
        { at: new Date('2026-03-14T01:00:00Z'), v: 100 },
        { at: new Date('2026-03-14T03:00:00Z'), v: 50 },
        { at: new Date('2026-03-12T10:00:00Z'), v: 7 },
        { at: new Date('2026-02-01T10:00:00Z'), v: 999 }, // outside the window
      ],
      (x) => x.at,
      (x) => x.v,
      5,
      now,
    );
    expect(series.map((p) => p.label)).toEqual(['2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14']);
    expect(series.map((p) => p.value)).toEqual([0, 0, 7, 0, 150]);
  });

  it('clamps report ranges', () => {
    const to = new Date('2026-03-31T00:00:00Z');
    const r = reportRange(new Date('2020-01-01T00:00:00Z'), to, 30, 92);
    expect((r.to.getTime() - r.from.getTime()) / 86_400_000).toBe(92);
    const d = reportRange(undefined, to, 30);
    expect((d.to.getTime() - d.from.getTime()) / 86_400_000).toBe(30);
    const inverted = reportRange(new Date('2026-04-10T00:00:00Z'), to, 7);
    expect(inverted.from < inverted.to).toBe(true);
  });
});

describe('misc helpers', () => {
  it('shows shops only the customer first name', () => {
    expect(firstName('Asha Kulkarni')).toBe('Asha');
    expect(firstName('  Ravi  ')).toBe('Ravi');
    expect(firstName(null)).toBe('');
  });

  it('slugifies product names', () => {
    expect(slugify('Shenga Holige (4 pcs)')).toBe('shenga-holige-4-pcs');
    expect(slugify('ರಾಗಿ')).toBe('product');
  });

  it('sorts bins naturally with unbinned last', () => {
    const bins = ['A1-10-1', null, 'A1-02-3', 'B1-01-1', 'a1-02-1'];
    expect([...bins].sort(compareBins)).toEqual(['a1-02-1', 'A1-02-3', 'A1-10-1', 'B1-01-1', null]);
  });
});
