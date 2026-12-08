import { describe, expect, it } from 'vitest';
import { computeSettlement, groupByShop } from '../../src/modules/retailers/settlement.calc.js';

const order = (o: Partial<Parameters<typeof computeSettlement>[0][number]> = {}) => ({
  orderId: o.orderId ?? 'o1',
  itemsTotalPaise: o.itemsTotalPaise ?? 0,
  couponDiscountPaise: o.couponDiscountPaise ?? 0,
  commissionPaise: o.commissionPaise ?? 0,
  processedRefundsPaise: o.processedRefundsPaise ?? [],
});

describe('computeSettlement', () => {
  it('returns zeros for no orders', () => {
    expect(computeSettlement([])).toEqual({ orderCount: 0, grossPaise: 0, commissionPaise: 0, adjustmentsPaise: 0, netPaise: 0 });
  });

  it('gross = items − coupon, net = gross − commission', () => {
    const r = computeSettlement([
      order({ orderId: 'a', itemsTotalPaise: 50_000, couponDiscountPaise: 5_000, commissionPaise: 4_500 }),
      order({ orderId: 'b', itemsTotalPaise: 20_000, commissionPaise: 2_000 }),
    ]);
    expect(r).toEqual({ orderCount: 2, grossPaise: 65_000, commissionPaise: 6_500, adjustmentsPaise: 0, netPaise: 58_500 });
  });

  it('subtracts processed refunds as negative adjustments', () => {
    const r = computeSettlement([
      order({ itemsTotalPaise: 30_000, commissionPaise: 3_000, processedRefundsPaise: [2_500, 500] }),
      order({ orderId: 'b', itemsTotalPaise: 10_000, commissionPaise: 1_000 }),
    ]);
    expect(r.adjustmentsPaise).toBe(-3_000);
    expect(r.netPaise).toBe(40_000 - 4_000 - 3_000);
  });

  it('never lets a coupon larger than the items make gross negative', () => {
    const r = computeSettlement([order({ itemsTotalPaise: 5_000, couponDiscountPaise: 7_500, commissionPaise: 0 })]);
    expect(r.grossPaise).toBe(0);
  });

  it('can produce a negative net when refunds exceed earnings (shop owes the platform)', () => {
    const r = computeSettlement([order({ itemsTotalPaise: 10_000, commissionPaise: 1_000, processedRefundsPaise: [12_000] })]);
    expect(r.netPaise).toBe(-3_000);
  });

  it('stays in integer paise', () => {
    const r = computeSettlement([order({ itemsTotalPaise: 33_333, couponDiscountPaise: 3_333, commissionPaise: 3_000 })]);
    expect(Number.isInteger(r.netPaise)).toBe(true);
    expect(r.netPaise).toBe(27_000);
  });
});

describe('groupByShop', () => {
  it('groups rows per shop preserving order', () => {
    const g = groupByShop([
      { shopId: 's1', n: 1 },
      { shopId: 's2', n: 2 },
      { shopId: 's1', n: 3 },
    ]);
    expect([...g.keys()]).toEqual(['s1', 's2']);
    expect(g.get('s1')!.map((r) => r.n)).toEqual([1, 3]);
  });
});
