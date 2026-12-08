import { describe, expect, it } from 'vitest';
import {
  applyReceipt,
  canChangePoStatus,
  expirableQty,
  mergeLines,
  poTotal,
  readPoItems,
  sortPickLines,
  stockValuation,
} from '../../src/modules/warehouses/warehouse.calc.js';

const items = () => [
  { variantId: 'rice', qty: 30, costPaise: 32_000, receivedQty: 0 },
  { variantId: 'dal', qty: 40, costPaise: 13_500, receivedQty: 10 },
];

describe('purchase order receipts', () => {
  it('moves to PARTIALLY_RECEIVED then RECEIVED', () => {
    const first = applyReceipt(items(), [{ variantId: 'rice', quantity: 30 }]);
    expect(first).toMatchObject({ ok: true, status: 'PARTIALLY_RECEIVED' });
    if (!first.ok) return;
    expect(first.items.find((i) => i.variantId === 'rice')!.receivedQty).toBe(30);
    const second = applyReceipt(first.items, [{ variantId: 'dal', quantity: 30 }]);
    expect(second).toMatchObject({ ok: true, status: 'RECEIVED' });
  });

  it('does not mutate the input', () => {
    const src = items();
    applyReceipt(src, [{ variantId: 'rice', quantity: 5 }]);
    expect(src[0]!.receivedQty).toBe(0);
  });

  it('rejects lines that are not on the PO', () => {
    expect(applyReceipt(items(), [{ variantId: 'sugar', quantity: 1 }])).toMatchObject({ ok: false, variantId: 'sugar' });
  });

  it('rejects over-receipt', () => {
    const r = applyReceipt(items(), [{ variantId: 'dal', quantity: 31 }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Only 30 more/);
  });

  it('counts repeated lines cumulatively', () => {
    expect(
      applyReceipt(items(), [
        { variantId: 'rice', quantity: 20 },
        { variantId: 'rice', quantity: 11 },
      ]).ok,
    ).toBe(false);
  });

  it('reads JSON safely and totals cost', () => {
    expect(readPoItems(null)).toEqual([]);
    expect(readPoItems([{ variantId: 'x', qty: '2', costPaise: 100 }, { foo: 1 }, 'bad'])).toEqual([{ variantId: 'x', qty: 2, costPaise: 100, receivedQty: 0 }]);
    expect(poTotal(items())).toBe(30 * 32_000 + 40 * 13_500);
  });

  it('allows only DRAFT→ORDERED and cancelling unreceived orders', () => {
    expect(canChangePoStatus('DRAFT', 'ORDERED')).toBe(true);
    expect(canChangePoStatus('ORDERED', 'ORDERED')).toBe(false);
    expect(canChangePoStatus('DRAFT', 'CANCELLED')).toBe(true);
    expect(canChangePoStatus('ORDERED', 'CANCELLED')).toBe(true);
    expect(canChangePoStatus('PARTIALLY_RECEIVED', 'CANCELLED')).toBe(false);
    expect(canChangePoStatus('RECEIVED', 'CANCELLED')).toBe(false);
  });
});

describe('pick path', () => {
  it('orders lines by bin (natural), unbinned last, then name', () => {
    const lines = sortPickLines([
      { productName: 'Sugar', binLocation: 'B1-01-2' },
      { productName: 'Onion', binLocation: null },
      { productName: 'Rice', binLocation: 'A1-10-1' },
      { productName: 'Dal', binLocation: 'A1-02-4' },
      { productName: 'Atta', binLocation: null },
    ]);
    expect(lines.map((l) => l.productName)).toEqual(['Dal', 'Rice', 'Sugar', 'Atta', 'Onion']);
  });
});

describe('stock valuation', () => {
  it('values on-hand units at the latest batch cost and counts unvalued rows', () => {
    const v = stockValuation(
      [
        { variantId: 'a', availableQty: 10, reservedQty: 2 },
        { variantId: 'b', availableQty: 5, reservedQty: 0 },
        { variantId: 'c', availableQty: 3, reservedQty: 0 },
      ],
      new Map([
        ['a', 1000],
        ['b', 250],
      ]),
    );
    expect(v.valuePaise).toBe(12 * 1000 + 5 * 250);
    expect(v.unvalued).toBe(1);
    expect(v.perVariant.get('c')).toBeNull();
  });
});

describe('expiry & transfers', () => {
  it('never writes off more than is available', () => {
    expect(expirableQty(20, 12)).toBe(12);
    expect(expirableQty(5, 12)).toBe(5);
    expect(expirableQty(5, 0)).toBe(0);
  });

  it('merges duplicate transfer lines', () => {
    expect(
      mergeLines(
        [
          { variantId: 'a', qty: 2 },
          { variantId: 'b', qty: 1 },
          { variantId: 'a', qty: 3 },
        ],
        (l) => l.qty,
      ),
    ).toEqual([
      { variantId: 'a', qty: 5 },
      { variantId: 'b', qty: 1 },
    ]);
  });
});
