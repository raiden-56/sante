import { describe, expect, it } from 'vitest';
import { shopRegistrationSchema } from '@santhe/shared';
import {
  ORDER_TABS,
  REGISTRATION_STEPS,
  canConfirmPayment,
  countDifferences,
  paiseToRupeesInput,
  placedCountRose,
  rangeToApi,
  rupeesToPaiseInput,
  statusesForTab,
  stepForFields,
  tabCount,
  tabForStatus,
} from '../utils';
import { retailerLocales } from '../locales';

describe('order board tabs', () => {
  it('maps tabs to the statuses they show', () => {
    expect(statusesForTab('new')).toEqual(['PLACED']);
    expect(statusesForTab('preparing')).toEqual(['ACCEPTED', 'PREPARING']);
    expect(statusesForTab('ready')).toEqual(['PACKED', 'RIDER_ASSIGNED']);
    expect(statusesForTab('out')).toEqual(['PICKED_UP', 'OUT_FOR_DELIVERY']);
    expect(statusesForTab('completed')).toEqual(['DELIVERED']);
    expect(statusesForTab('cancelled')).toEqual(['CANCELLED', 'REJECTED']);
  });

  it('covers every order status exactly once', () => {
    const all = ORDER_TABS.flatMap((t) => t.statuses);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(10);
    expect(tabForStatus('RIDER_ASSIGNED')).toBe('ready');
  });

  it('sums counts per tab', () => {
    expect(tabCount({ ACCEPTED: 2, PREPARING: 3, PLACED: 1 }, 'preparing')).toBe(5);
    expect(tabCount(undefined, 'new')).toBe(0);
  });
});

describe('rupee ↔ paise inputs', () => {
  it('parses what people type', () => {
    expect(rupeesToPaiseInput('42')).toBe(4200);
    expect(rupeesToPaiseInput('42.5')).toBe(4250);
    expect(rupeesToPaiseInput('₹1,250.75')).toBe(125075);
    expect(rupeesToPaiseInput(19.99)).toBe(1999);
  });

  it('rejects invalid input with NaN', () => {
    expect(rupeesToPaiseInput('')).toBeNaN();
    expect(rupeesToPaiseInput('12.345')).toBeNaN();
    expect(rupeesToPaiseInput('-5')).toBeNaN();
    expect(rupeesToPaiseInput('abc')).toBeNaN();
  });

  it('formats paise for editing', () => {
    expect(paiseToRupeesInput(4200)).toBe('42');
    expect(paiseToRupeesInput(4250)).toBe('42.5');
    expect(paiseToRupeesInput(4205)).toBe('42.05');
    expect(paiseToRupeesInput(null)).toBe('');
    expect(rupeesToPaiseInput(paiseToRupeesInput(123456))).toBe(123456);
  });
});

describe('registration wizard steps', () => {
  it('validates every schema field in exactly one step', () => {
    const stepFields = REGISTRATION_STEPS.flatMap((s) => s.fields);
    expect(new Set(stepFields).size).toBe(stepFields.length);
    expect([...stepFields].sort()).toEqual(Object.keys(shopRegistrationSchema.shape).sort());
  });

  it('finds the step for server-reported field errors', () => {
    expect(stepForFields(['bankIfsc'])).toBe(4);
    expect(stepForFields(['lat'])).toBe(1);
    expect(stepForFields(['photos', 'bankIfsc'])).toBe(2);
    expect(stepForFields(['unknown'])).toBe(-1);
  });
});

describe('new order alert', () => {
  it('fires only when the PLACED count goes up', () => {
    expect(placedCountRose(null, 3)).toBe(false); // first observation
    expect(placedCountRose(2, 3)).toBe(true);
    expect(placedCountRose(3, 3)).toBe(false);
    expect(placedCountRose(3, 2)).toBe(false);
    expect(placedCountRose(0, undefined)).toBe(false);
  });
});

describe('stock count differences', () => {
  it('only includes items with a valid count', () => {
    const rows = [
      { variantId: 'a', availableQty: 10 },
      { variantId: 'b', availableQty: 4 },
      { variantId: 'c', availableQty: 0 },
    ];
    expect(countDifferences(rows, { a: '8', b: '', c: '3', d: '5' })).toEqual([
      { variantId: 'a', system: 10, counted: 8, delta: -2 },
      { variantId: 'c', system: 0, counted: 3, delta: 3 },
    ]);
    expect(countDifferences(rows, { a: '1.5' })).toEqual([]);
  });
});

describe('payment confirmation availability', () => {
  it('is offered only for open UPI payments', () => {
    expect(canConfirmPayment({ type: 'UPI_QR', status: 'AWAITING_VERIFICATION' }, 'ACCEPTED')).toBe(true);
    expect(canConfirmPayment({ type: 'UPI_QR', status: 'VERIFIED' }, 'ACCEPTED')).toBe(false);
    expect(canConfirmPayment({ type: 'COD', status: 'PENDING' }, 'PACKED')).toBe(false);
    expect(canConfirmPayment({ type: 'UPI_QR', status: 'PENDING' }, 'CANCELLED')).toBe(false);
    expect(canConfirmPayment(null, 'PLACED')).toBe(false);
  });
});

describe('date range', () => {
  it('turns an inclusive range into [from, to)', () => {
    const r = rangeToApi('2026-12-01', '2026-12-07');
    expect(new Date(r.to!).getTime() - new Date(r.from!).getTime()).toBe(7 * 86_400_000);
    expect(rangeToApi('', '')).toEqual({ from: undefined, to: undefined });
  });
});

describe('locales', () => {
  const keys = (o: object, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v as object, `${prefix}${k}.`) : [`${prefix}${k}`]));

  it('has the same keys in English and Kannada, with no empty strings', () => {
    expect(keys(retailerLocales.kn).sort()).toEqual(keys(retailerLocales.en).sort());
    const empty = keys(retailerLocales.kn).filter((k) => {
      const v = k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], retailerLocales.kn);
      return typeof v !== 'string' || v.trim() === '';
    });
    expect(empty).toEqual([]);
  });
});
