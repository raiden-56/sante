import { describe, expect, it } from 'vitest';
import { isWarehouseManager, navForRoles, warehouseHome } from '../logic/nav';
import { defaultBatchNumber, inwardPayloadItems, inwardTotalPaise, linesFromPurchaseOrder } from '../logic/inward';
import { ORDER_TABS } from '../pages/OrdersPage';
import { warehouseLocales } from '../locales';

describe('warehouse navigation by role', () => {
  it('gives staff only picking, dispatch and orders', () => {
    expect(navForRoles(['WAREHOUSE_STAFF']).map((n) => n.key)).toEqual(['picking', 'dispatch', 'orders']);
    expect(warehouseHome(['WAREHOUSE_STAFF'])).toBe('/warehouse/picking');
    expect(isWarehouseManager(['WAREHOUSE_STAFF', 'CUSTOMER'])).toBe(false);
  });

  it('gives managers and super admins everything', () => {
    expect(navForRoles(['WAREHOUSE_MANAGER'])).toHaveLength(13);
    expect(navForRoles(['SUPER_ADMIN']).map((n) => n.key)).toContain('qr');
    expect(warehouseHome(['WAREHOUSE_MANAGER'])).toBe('/warehouse');
    expect(navForRoles(undefined).every((n) => n.staff)).toBe(true);
  });
});

describe('purchase order → inward prefill', () => {
  const items = [
    { variantId: 'v1', qty: 10, costPaise: 4550, receivedQty: 4, productName: 'Toor dal', variantLabel: '1 kg', sku: 'TD-1', barcode: '111' },
    { variantId: 'v2', qty: 5, costPaise: 2000, receivedQty: 5, productName: 'Jaggery', variantLabel: '500 g', sku: 'JG-5', barcode: null },
    { variantId: 'v3', qty: 3, costPaise: 999, receivedQty: 0, productName: 'Ghee', variantLabel: '200 ml', sku: 'GH-2', barcode: '333' },
  ];

  it('creates one line per item with the remaining quantity and PO cost', () => {
    const lines = linesFromPurchaseOrder(items, 'B261208');
    expect(lines.map((l) => [l.variantId, l.quantity, l.costRupees, l.batchNumber])).toEqual([
      ['v1', 6, 45.5, 'B261208'],
      ['v3', 3, 9.99, 'B261208'],
    ]);
  });

  it('converts form lines to the API payload in paise with IST dates', () => {
    const [line] = linesFromPurchaseOrder(items.slice(0, 1), 'B1');
    const [payload] = inwardPayloadItems([{ ...line!, mfgDate: '2026-12-01', expiryDate: '2027-06-01' }]);
    expect(payload).toMatchObject({ variantId: 'v1', quantity: 6, costPaise: 4550, batchNumber: 'B1' });
    expect(payload!.mfgDate).toBe('2026-11-30T18:30:00.000Z');
    expect(inwardTotalPaise([{ quantity: 6, costRupees: '45.50' }, { quantity: 2, costRupees: 10 }])).toBe(6 * 4550 + 2000);
  });

  it('builds a dated default batch number', () => {
    expect(defaultBatchNumber(new Date('2026-12-08T20:00:00Z'))).toBe('B261209');
  });
});

describe('order board tabs', () => {
  it('cover every order status exactly once outside the "active" aggregate', () => {
    const specific = ORDER_TABS.filter((t) => t.key !== 'active').flatMap((t) => t.statuses);
    expect(new Set(specific).size).toBe(specific.length);
    expect(specific).toHaveLength(10);
  });
});

describe('warehouse locales', () => {
  const keys = (o: object, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v as object, `${prefix}${k}.`) : [`${prefix}${k}`]));

  it('has the same keys in English and Kannada, with no empty strings', () => {
    expect(keys(warehouseLocales.kn).sort()).toEqual(keys(warehouseLocales.en).sort());
    const empty = keys(warehouseLocales.kn).filter((k) => !k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], warehouseLocales.kn));
    expect(empty).toEqual([]);
  });
});
