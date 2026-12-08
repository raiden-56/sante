/**
 * Pure settlement maths (no database), unit-tested in test/unit/settlement.test.ts.
 *
 *   gross       = Σ (itemsTotal − couponDiscount)      merchandise value the shop sold
 *   commission  = Σ commission.amountPaise             platform fee booked at delivery
 *   adjustments = − Σ PROCESSED refunds on those orders
 *   net         = gross − commission + adjustments      amount owed to the shop
 */

export interface SettlementOrderInput {
  orderId: string;
  itemsTotalPaise: number;
  couponDiscountPaise: number;
  commissionPaise: number;
  /** Amounts of refunds with status PROCESSED for this order. */
  processedRefundsPaise: number[];
}

export interface SettlementTotals {
  orderCount: number;
  grossPaise: number;
  commissionPaise: number;
  adjustmentsPaise: number;
  netPaise: number;
}

export function computeSettlement(orders: SettlementOrderInput[]): SettlementTotals {
  let gross = 0;
  let commission = 0;
  let refunds = 0;
  for (const o of orders) {
    gross += Math.max(0, o.itemsTotalPaise - o.couponDiscountPaise);
    commission += o.commissionPaise;
    for (const r of o.processedRefundsPaise) refunds += r;
  }
  const adjustments = refunds === 0 ? 0 : -refunds;
  return {
    orderCount: orders.length,
    grossPaise: gross,
    commissionPaise: commission,
    adjustmentsPaise: adjustments,
    netPaise: gross - commission + adjustments,
  };
}

/** Group settlement inputs by shop. */
export function groupByShop<T extends { shopId: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.shopId);
    if (list) list.push(r);
    else map.set(r.shopId, [r]);
  }
  return map;
}
