import { Prisma } from '@prisma/client';
import { prisma, tx as transaction } from '../../lib/prisma.js';
import { audit } from '../../lib/audit.js';
import { logger } from '../../lib/logger.js';
import { notify } from '../notifications/notify.js';
import { computeSettlement, groupByShop, type SettlementOrderInput } from './settlement.calc.js';

export { computeSettlement } from './settlement.calc.js';

/**
 * Builds retailer settlements for delivered shop orders in [periodStart, periodEnd).
 * Returns the number of settlements created.
 *
 * One RetailerSettlement per shop for DELIVERED shop orders whose deliveredAt falls in the period and whose
 * Commission row is not yet linked to a settlement. Commissions are linked inside the same transaction with a
 * conditional update, so two concurrent runs cannot settle the same order twice; the unique
 * (shopId, periodStart, periodEnd) makes re-running a period a no-op.
 * If a PENDING settlement for the same period already exists (late deliveries), the new orders are added to it.
 */
export async function generateSettlements(periodStart: Date, periodEnd: Date): Promise<number> {
  if (!(periodStart < periodEnd)) throw new Error('periodStart must be before periodEnd');

  const orders = await prisma.order.findMany({
    where: {
      sourceType: 'SHOP',
      shopId: { not: null },
      status: 'DELIVERED',
      deliveredAt: { gte: periodStart, lt: periodEnd },
      commission: { is: { settlementId: null } },
    },
    select: {
      id: true,
      shopId: true,
      itemsTotalPaise: true,
      couponDiscountPaise: true,
      commission: { select: { id: true, amountPaise: true } },
      refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } },
    },
  });

  const inputs = orders
    .filter((o) => o.shopId && o.commission)
    .map((o) => ({
      shopId: o.shopId!,
      commissionId: o.commission!.id,
      orderId: o.id,
      itemsTotalPaise: o.itemsTotalPaise,
      couponDiscountPaise: o.couponDiscountPaise,
      commissionPaise: o.commission!.amountPaise,
      processedRefundsPaise: o.refunds.map((r) => r.amountPaise),
    }));

  let created = 0;
  for (const [shopId, rows] of groupByShop(inputs)) {
    try {
      const wasCreated = await settleShop(shopId, rows, periodStart, periodEnd);
      if (wasCreated) created++;
    } catch (err) {
      // One shop failing (e.g. a concurrent run) must not block the others.
      logger.error({ err, shopId }, 'settlement generation failed for shop');
    }
  }
  return created;
}

async function settleShop(
  shopId: string,
  rows: Array<SettlementOrderInput & { commissionId: string }>,
  periodStart: Date,
  periodEnd: Date,
): Promise<boolean> {
  const totals = computeSettlement(rows);
  const result = await transaction(async (tx) => {
    const existing = await tx.retailerSettlement.findUnique({
      where: { shopId_periodStart_periodEnd: { shopId, periodStart, periodEnd } },
    });
    if (existing && existing.status !== 'PENDING') return { settlement: null, created: false };

    let settlement;
    let created = false;
    if (existing) {
      settlement = await tx.retailerSettlement.update({
        where: { id: existing.id },
        data: {
          grossPaise: { increment: totals.grossPaise },
          commissionPaise: { increment: totals.commissionPaise },
          adjustmentsPaise: { increment: totals.adjustmentsPaise },
          netPaise: { increment: totals.netPaise },
        },
      });
    } else {
      try {
        settlement = await tx.retailerSettlement.create({
          data: {
            shopId,
            periodStart,
            periodEnd,
            grossPaise: totals.grossPaise,
            commissionPaise: totals.commissionPaise,
            adjustmentsPaise: totals.adjustmentsPaise,
            netPaise: totals.netPaise,
          },
        });
        created = true;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { settlement: null, created: false };
        throw err;
      }
    }

    const linked = await tx.commission.updateMany({
      where: { id: { in: rows.map((r) => r.commissionId) }, settlementId: null },
      data: { settlementId: settlement.id },
    });
    if (linked.count !== rows.length) {
      // Another run linked some of these commissions first – roll back and let that run own them.
      throw new Error('Commissions were settled concurrently');
    }
    await audit(
      {
        actorId: null,
        actorRole: 'SYSTEM',
        action: created ? 'SETTLEMENT_CREATED' : 'SETTLEMENT_EXTENDED',
        entityType: 'RetailerSettlement',
        entityId: settlement.id,
        after: { ...totals, periodStart, periodEnd, orderIds: rows.map((r) => r.orderId) },
      },
      tx,
    );
    return { settlement, created };
  });

  if (result.settlement && result.created) {
    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { ownerId: true, name: true } });
    if (shop) {
      void notify(
        shop.ownerId,
        // NotificationType has no SETTLEMENT member yet; SHOP_DECISION is the closest non-promotional type.
        'SHOP_DECISION',
        'Settlement generated',
        `${shop.name}: ₹${(totals.netPaise / 100).toFixed(2)} for ${totals.orderCount} delivered orders.`,
        { url: '/retailer/earnings' },
      );
    }
  }
  return result.created;
}
