import { describe, expect, it } from 'vitest';
import {
  REFUND_TRANSITIONS,
  SETTLEMENT_TRANSITIONS,
  canDecide,
  chunk,
  couponProblems,
  deliverySuccessRate,
  fillSeries,
  istDateKey,
  istDays,
  maskAccount,
  maskPan,
  num,
  orderRevenue,
  refundableAmount,
  repeatRate,
  resolveRange,
  slugify,
  uniqueSlug,
} from '../../src/modules/admin/admin.utils.js';

describe('resolveRange', () => {
  const now = new Date('2026-12-08T10:00:00Z');

  it('defaults to the last 30 days ending now', () => {
    const r = resolveRange(undefined, undefined, now);
    expect(r.to).toEqual(now);
    expect(now.getTime() - r.from.getTime()).toBe(30 * 86_400_000);
  });

  it('treats date-only values as IST days and includes the whole `to` day', () => {
    const r = resolveRange('2026-12-01', '2026-12-07', now);
    expect(r.from.toISOString()).toBe('2026-11-30T18:30:00.000Z'); // 1 Dec 00:00 IST
    expect(r.to.toISOString()).toBe('2026-12-07T18:30:00.000Z'); // 8 Dec 00:00 IST (exclusive)
  });

  it('swaps reversed bounds and clamps very long ranges', () => {
    const swapped = resolveRange('2026-12-07', '2026-12-01', now);
    expect(swapped.from < swapped.to).toBe(true);
    const long = resolveRange('2000-01-01', '2026-12-01', now, 400);
    expect(long.to.getTime() - long.from.getTime()).toBe(400 * 86_400_000);
  });

  it('ignores unparseable values', () => {
    const r = resolveRange('not-a-date', undefined, now);
    expect(r.to).toEqual(now);
  });
});

describe('IST day buckets', () => {
  it('maps late-evening UTC to the next IST day', () => {
    expect(istDateKey(new Date('2026-12-07T19:00:00Z'))).toBe('2026-12-08');
    expect(istDateKey(new Date('2026-12-07T18:00:00Z'))).toBe('2026-12-07');
  });

  it('lists every IST day in a half-open range and fills gaps with zero', () => {
    const days = istDays(new Date('2026-11-30T18:30:00Z'), new Date('2026-12-03T18:30:00Z'));
    expect(days).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(fillSeries(days, [{ label: '2026-12-02', value: 500 }])).toEqual([
      { label: '2026-12-01', value: 0 },
      { label: '2026-12-02', value: 500 },
      { label: '2026-12-03', value: 0 },
    ]);
  });
});

describe('KPI formulas', () => {
  it('revenue counts commission only on shop orders, plus delivery and handling fees', () => {
    expect(orderRevenue({ sourceType: 'SHOP', commissionPaise: 1500, deliveryFeePaise: 2500, handlingFeePaise: 500 })).toBe(4500);
    expect(orderRevenue({ sourceType: 'WAREHOUSE', commissionPaise: 1500, deliveryFeePaise: 0, handlingFeePaise: 500 })).toBe(500);
  });

  it('delivery success rate = delivered / (delivered + cancelled after pickup)', () => {
    expect(deliverySuccessRate(98, 2)).toBe(0.98);
    expect(deliverySuccessRate(0, 0)).toBe(0);
    expect(deliverySuccessRate(2, 1)).toBe(0.6667);
  });

  it('repeat rate is the share of customers with 2+ orders', () => {
    expect(repeatRate(40, 10)).toBe(0.25);
    expect(repeatRate(0, 0)).toBe(0);
  });

  it('num() converts raw-SQL bigint / string aggregates', () => {
    expect(num(12n)).toBe(12);
    expect(num('42.5')).toBe(42.5);
    expect(num(null)).toBe(0);
    expect(num('abc')).toBe(0);
  });
});

describe('masking', () => {
  it('shows only the last four digits of an account number', () => {
    expect(maskAccount('123456789012')).toBe('••••••••9012');
    expect(maskAccount('1234')).toBe('••••');
    expect(maskAccount(null)).toBeNull();
  });

  it('masks PAN except the first two and last character', () => {
    expect(maskPan('ABCPS1234K')).toBe('AB•••••••K');
  });
});

describe('slugs', () => {
  it('slugifies English names and falls back for non-Latin names', () => {
    expect(slugify('Toor Dal (Premium) 1 kg')).toBe('toor-dal-premium-1-kg');
    expect(slugify('Fruits & Vegetables')).toBe('fruits-and-vegetables');
    expect(slugify('ಹಾಲು', 'product')).toBe('product');
  });

  it('picks the first free numbered slug', () => {
    expect(uniqueSlug('milk', [])).toBe('milk');
    expect(uniqueSlug('milk', ['milk', 'milk-2'])).toBe('milk-3');
  });
});

describe('refund guard', () => {
  it('never allows refunding more than received minus processed refunds', () => {
    expect(refundableAmount(10_000, 0)).toBe(10_000);
    expect(refundableAmount(10_000, 7_500)).toBe(2_500);
    expect(refundableAmount(10_000, 12_000)).toBe(0);
  });

  it('treats REJECTED and PROCESSED as final', () => {
    expect(REFUND_TRANSITIONS.REQUESTED).toContain('PROCESSED');
    expect(REFUND_TRANSITIONS.PROCESSED).toEqual([]);
    expect(REFUND_TRANSITIONS.REJECTED).toEqual([]);
  });
});

describe('approval and settlement transitions', () => {
  it('only approved shops/riders can be suspended; only pending ones rejected', () => {
    expect(canDecide('PENDING', 'APPROVED')).toBe(true);
    expect(canDecide('SUSPENDED', 'APPROVED')).toBe(true);
    expect(canDecide('APPROVED', 'APPROVED')).toBe(false);
    expect(canDecide('APPROVED', 'SUSPENDED')).toBe(true);
    expect(canDecide('PENDING', 'SUSPENDED')).toBe(false);
    expect(canDecide('APPROVED', 'REJECTED')).toBe(false);
  });

  it('a paid settlement cannot change again', () => {
    expect(SETTLEMENT_TRANSITIONS.PAID).toEqual([]);
    expect(SETTLEMENT_TRANSITIONS.ON_HOLD).toContain('PAID');
  });
});

describe('coupon rules', () => {
  const base = { type: 'FLAT' as const, valueBps: 0, flatPaise: 5000, startsAt: new Date('2026-12-01'), endsAt: new Date('2026-12-31') };

  it('accepts a valid flat coupon', () => {
    expect(couponProblems(base)).toBeNull();
  });

  it('requires endsAt after startsAt and a value for the type', () => {
    expect(couponProblems({ ...base, endsAt: base.startsAt })).toMatch(/end date/);
    expect(couponProblems({ ...base, flatPaise: 0 })).toMatch(/flat/);
    expect(couponProblems({ ...base, type: 'PERCENT', valueBps: 0 })).toMatch(/percentage/);
    expect(couponProblems({ ...base, type: 'FREE_DELIVERY', flatPaise: 0 })).toBeNull();
  });

  it('refuses a shop coupon restricted to warehouse orders', () => {
    expect(couponProblems({ ...base, shopId: 'x', sourceType: 'WAREHOUSE' })).toMatch(/shop-specific/);
  });
});

describe('chunk', () => {
  it('splits broadcast recipients into batches', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 200)).toEqual([]);
  });
});
