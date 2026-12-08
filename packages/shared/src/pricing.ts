import { applyBps } from './money.js';
import type { CouponType } from './enums.js';

/**
 * Pure pricing engine. The API is the source of truth: it loads prices from the
 * fulfilment location's inventory and runs this function inside the order transaction.
 * The web app runs the same function only to preview a cart.
 */

export interface PricingLine {
  variantId: string;
  quantity: number;
  unitMrpPaise: number;
  /** Location-specific selling price (retailer or warehouse). */
  unitPricePaise: number;
  /** Extra location-level discount on top of the selling price. */
  discountBps: number;
  /** GST in basis points for this product's category. */
  taxBps: number;
}

export interface ZoneCharges {
  baseDeliveryFeePaise: number;
  perKmFeePaise: number;
  freeDeliveryAbovePaise: number;
  minOrderPaise: number;
  handlingFeePaise: number;
}

export interface CouponRule {
  code: string;
  type: CouponType;
  valueBps: number;
  flatPaise: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
}

export interface PricingSettings {
  /** Indian retail prices (MRP) are normally tax-inclusive. */
  pricesIncludeTax: boolean;
  /** Distance included in the base delivery fee. */
  includedKm: number;
}

export const DEFAULT_PRICING_SETTINGS: PricingSettings = {
  pricesIncludeTax: true,
  includedKm: 2,
};

export interface PricingInput {
  lines: PricingLine[];
  zone: ZoneCharges;
  distanceKm: number;
  coupon?: CouponRule | null;
  commissionBps: number;
  settings?: PricingSettings;
}

export interface PricedLine extends PricingLine {
  finalUnitPricePaise: number;
  lineTotalPaise: number;
  lineMrpTotalPaise: number;
  lineTaxPaise: number;
}

export interface PricingResult {
  lines: PricedLine[];
  itemCount: number;
  mrpTotalPaise: number;
  itemsTotalPaise: number;
  productSavingsPaise: number;
  couponCode: string | null;
  couponDiscountPaise: number;
  couponError: string | null;
  deliveryFeePaise: number;
  deliveryFeeWaived: boolean;
  handlingFeePaise: number;
  taxPaise: number;
  taxIncluded: boolean;
  totalPaise: number;
  commissionPaise: number;
  minOrderPaise: number;
  minOrderShortfallPaise: number;
  freeDeliveryShortfallPaise: number;
  meetsMinimumOrder: boolean;
}

export function priceLine(line: PricingLine, pricesIncludeTax: boolean): PricedLine {
  if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
    throw new Error(`Invalid quantity for ${line.variantId}`);
  }
  const finalUnit = Math.max(0, line.unitPricePaise - applyBps(line.unitPricePaise, line.discountBps));
  const lineTotal = finalUnit * line.quantity;
  const lineTax = pricesIncludeTax
    ? // tax component contained in an inclusive price: total * rate / (1 + rate)
      Math.round((lineTotal * line.taxBps) / (10_000 + line.taxBps))
    : applyBps(lineTotal, line.taxBps);
  return {
    ...line,
    finalUnitPricePaise: finalUnit,
    lineTotalPaise: lineTotal,
    lineMrpTotalPaise: Math.max(line.unitMrpPaise, finalUnit) * line.quantity,
    lineTaxPaise: lineTax,
  };
}

export function computeDeliveryFee(zone: ZoneCharges, distanceKm: number, includedKm: number): number {
  const extraKm = Math.max(0, Math.ceil(distanceKm - includedKm));
  return zone.baseDeliveryFeePaise + extraKm * zone.perKmFeePaise;
}

export function computeCouponDiscount(
  coupon: CouponRule,
  itemsTotalPaise: number,
  deliveryFeePaise: number,
): { discount: number; freeDelivery: boolean; error: string | null } {
  if (itemsTotalPaise < coupon.minOrderPaise) {
    return { discount: 0, freeDelivery: false, error: `Add items worth ${(coupon.minOrderPaise - itemsTotalPaise) / 100} more to use ${coupon.code}` };
  }
  switch (coupon.type) {
    case 'FLAT':
      return { discount: Math.min(coupon.flatPaise, itemsTotalPaise), freeDelivery: false, error: null };
    case 'PERCENT': {
      const raw = applyBps(itemsTotalPaise, coupon.valueBps);
      const capped = coupon.maxDiscountPaise != null ? Math.min(raw, coupon.maxDiscountPaise) : raw;
      return { discount: capped, freeDelivery: false, error: null };
    }
    case 'FREE_DELIVERY':
      return { discount: deliveryFeePaise, freeDelivery: true, error: null };
  }
}

export function calculatePricing(input: PricingInput): PricingResult {
  const settings = input.settings ?? DEFAULT_PRICING_SETTINGS;
  const lines = input.lines.map((l) => priceLine(l, settings.pricesIncludeTax));

  const itemsTotal = lines.reduce((s, l) => s + l.lineTotalPaise, 0);
  const mrpTotal = lines.reduce((s, l) => s + l.lineMrpTotalPaise, 0);
  const lineTax = lines.reduce((s, l) => s + l.lineTaxPaise, 0);
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);

  const qualifiesFreeDelivery = itemsTotal >= input.zone.freeDeliveryAbovePaise;
  const rawDeliveryFee = computeDeliveryFee(input.zone, input.distanceKm, settings.includedKm);
  let deliveryFee = qualifiesFreeDelivery ? 0 : rawDeliveryFee;
  const handlingFee = itemsTotal > 0 ? input.zone.handlingFeePaise : 0;

  let couponDiscount = 0;
  let couponError: string | null = null;
  if (input.coupon) {
    const c = computeCouponDiscount(input.coupon, itemsTotal, deliveryFee);
    couponError = c.error;
    if (!c.error) {
      if (c.freeDelivery) {
        deliveryFee = 0;
      } else {
        couponDiscount = c.discount;
      }
    }
  }

  const taxAdded = settings.pricesIncludeTax ? 0 : lineTax;
  const total = Math.max(0, itemsTotal - couponDiscount + deliveryFee + handlingFee + taxAdded);
  // Commission is charged on the merchandise value the retailer actually receives.
  const commission = applyBps(Math.max(0, itemsTotal - couponDiscount), input.commissionBps);

  return {
    lines,
    itemCount,
    mrpTotalPaise: mrpTotal,
    itemsTotalPaise: itemsTotal,
    productSavingsPaise: Math.max(0, mrpTotal - itemsTotal),
    couponCode: input.coupon && !couponError ? input.coupon.code : null,
    couponDiscountPaise: couponDiscount,
    couponError,
    deliveryFeePaise: deliveryFee,
    deliveryFeeWaived: deliveryFee === 0 && rawDeliveryFee > 0,
    handlingFeePaise: handlingFee,
    taxPaise: lineTax,
    taxIncluded: settings.pricesIncludeTax,
    totalPaise: total,
    commissionPaise: commission,
    minOrderPaise: input.zone.minOrderPaise,
    minOrderShortfallPaise: Math.max(0, input.zone.minOrderPaise - itemsTotal),
    freeDeliveryShortfallPaise: Math.max(0, input.zone.freeDeliveryAbovePaise - itemsTotal),
    meetsMinimumOrder: itemsTotal >= input.zone.minOrderPaise,
  };
}
