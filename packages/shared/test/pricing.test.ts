import { describe, expect, it } from 'vitest';
import { calculatePricing, computeDeliveryFee, type PricingLine, type ZoneCharges } from '../src/pricing';

const zone: ZoneCharges = {
  baseDeliveryFeePaise: 2500,
  perKmFeePaise: 500,
  freeDeliveryAbovePaise: 19900,
  minOrderPaise: 9900,
  handlingFeePaise: 500,
};

const line = (over: Partial<PricingLine> = {}): PricingLine => ({
  variantId: 'v1',
  quantity: 2,
  unitMrpPaise: 6000,
  unitPricePaise: 5000,
  discountBps: 0,
  taxBps: 500,
  ...over,
});

describe('calculatePricing', () => {
  it('prices items from location price and applies location discount', () => {
    const r = calculatePricing({ lines: [line({ discountBps: 1000 })], zone, distanceKm: 1, commissionBps: 1000 });
    expect(r.lines[0]!.finalUnitPricePaise).toBe(4500);
    expect(r.itemsTotalPaise).toBe(9000);
    expect(r.mrpTotalPaise).toBe(12000);
    expect(r.productSavingsPaise).toBe(3000);
  });

  it('charges delivery below the free threshold and waives it above', () => {
    const below = calculatePricing({ lines: [line()], zone, distanceKm: 1, commissionBps: 0 });
    expect(below.deliveryFeePaise).toBe(2500);
    expect(below.totalPaise).toBe(10000 + 2500 + 500);

    const above = calculatePricing({ lines: [line({ quantity: 4 })], zone, distanceKm: 1, commissionBps: 0 });
    expect(above.deliveryFeePaise).toBe(0);
    expect(above.deliveryFeeWaived).toBe(true);
  });

  it('adds per-km fee beyond the included distance', () => {
    expect(computeDeliveryFee(zone, 4.2, 2)).toBe(2500 + 3 * 500);
    expect(computeDeliveryFee(zone, 1.9, 2)).toBe(2500);
  });

  it('reports minimum order shortfall', () => {
    const r = calculatePricing({ lines: [line({ quantity: 1, unitPricePaise: 4000 })], zone, distanceKm: 1, commissionBps: 0 });
    expect(r.meetsMinimumOrder).toBe(false);
    expect(r.minOrderShortfallPaise).toBe(5900);
  });

  it('caps percentage coupons and rejects coupons below their minimum', () => {
    const coupon = { code: 'SANTHE10', type: 'PERCENT' as const, valueBps: 1000, flatPaise: 0, maxDiscountPaise: 500, minOrderPaise: 0 };
    const r = calculatePricing({ lines: [line({ quantity: 20 })], zone, distanceKm: 1, coupon, commissionBps: 0 });
    expect(r.couponDiscountPaise).toBe(500);

    const strict = { ...coupon, minOrderPaise: 50000 };
    const r2 = calculatePricing({ lines: [line()], zone, distanceKm: 1, coupon: strict, commissionBps: 0 });
    expect(r2.couponDiscountPaise).toBe(0);
    expect(r2.couponError).toMatch(/more/);
    expect(r2.couponCode).toBeNull();
  });

  it('free-delivery coupon zeroes the delivery fee', () => {
    const coupon = { code: 'FREEDEL', type: 'FREE_DELIVERY' as const, valueBps: 0, flatPaise: 0, maxDiscountPaise: null, minOrderPaise: 0 };
    const r = calculatePricing({ lines: [line()], zone, distanceKm: 3, coupon, commissionBps: 0 });
    expect(r.deliveryFeePaise).toBe(0);
    expect(r.couponDiscountPaise).toBe(0);
  });

  it('treats prices as GST-inclusive by default and adds tax when configured exclusive', () => {
    const incl = calculatePricing({ lines: [line({ quantity: 1, unitPricePaise: 10500 })], zone, distanceKm: 1, commissionBps: 0 });
    expect(incl.taxPaise).toBe(500);
    expect(incl.totalPaise).toBe(10500 + 2500 + 500);

    const excl = calculatePricing({
      lines: [line({ quantity: 1, unitPricePaise: 10000 })],
      zone,
      distanceKm: 1,
      commissionBps: 0,
      settings: { pricesIncludeTax: false, includedKm: 2 },
    });
    expect(excl.taxPaise).toBe(500);
    expect(excl.totalPaise).toBe(10000 + 500 + 2500 + 500);
  });

  it('computes commission on merchandise after coupon', () => {
    const coupon = { code: 'FLAT50', type: 'FLAT' as const, valueBps: 0, flatPaise: 5000, maxDiscountPaise: null, minOrderPaise: 0 };
    const r = calculatePricing({ lines: [line({ quantity: 4 })], zone, distanceKm: 1, coupon, commissionBps: 1000 });
    expect(r.commissionPaise).toBe(1500); // 10% of (20000 - 5000)
  });

  it('rejects non-integer or zero quantities', () => {
    expect(() => calculatePricing({ lines: [line({ quantity: 0 })], zone, distanceKm: 1, commissionBps: 0 })).toThrow();
    expect(() => calculatePricing({ lines: [line({ quantity: 1.5 })], zone, distanceKm: 1, commissionBps: 0 })).toThrow();
  });
});
