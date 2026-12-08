import { Prisma } from '@prisma/client';
import type { KpiDTO, SeriesPoint } from '@santhe/shared';
import { prisma } from '../../lib/prisma.js';
import { deliverySuccessRate, fillSeries, istDays, num, repeatRate } from './admin.utils.js';

/**
 * KPI and analytics queries. Aggregations run in PostgreSQL (groupBy / raw SQL) so the dashboard
 * stays fast as order volume grows. All day/week/month buckets use India Standard Time.
 *
 * Formulas (documented in docs/api/admin.md):
 *  GMV                    = Σ Order.totalPaise of DELIVERED orders with deliveredAt in range
 *  Commission             = Σ Order.commissionPaise of DELIVERED shop orders in range
 *  Revenue (net)          = Commission + Σ deliveryFeePaise + Σ handlingFeePaise of DELIVERED orders in range
 *  Orders                 = orders placed in range (any status)
 *  Active customers       = distinct customers who placed an order in range
 *  Cancelled orders       = CANCELLED or REJECTED with cancelledAt in range
 *  Refunds                = Σ Refund.amountPaise with status PROCESSED and processedAt in range
 *  Delivery success rate  = delivered / (delivered + cancelled after pickup), 0..1
 *  Pending payments       = open payment transactions (PENDING, AWAITING_VERIFICATION, PARTIALLY_PAID, DISPUTED)
 *                           on orders that are not cancelled/rejected (current, not range-bound)
 *  Pending approvals      = shops PENDING + delivery partners PENDING + merchant QRs PENDING (current)
 */

export interface Range {
  from: Date;
  to: Date;
}

/** Local time expression for a `timestamp without time zone` column that stores UTC. */
const ist = (col: string) => Prisma.raw(`("${col}" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')`);
const istQ = (alias: string, col: string) => Prisma.raw(`(${alias}."${col}" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')`);

const REVENUE_SQL = Prisma.raw(`(CASE WHEN o."sourceType" = 'SHOP' THEN o."commissionPaise" ELSE 0 END + o."deliveryFeePaise" + o."handlingFeePaise")`);

export async function kpis(r: Range): Promise<KpiDTO> {
  const deliveredWhere = { status: 'DELIVERED' as const, deliveredAt: { gte: r.from, lt: r.to } };
  const [delivered, shopCommission, placed, customers, retailers, warehouses, riders, pendShops, pendRiders, pendQrs, pendingPayments, cancelled, cancelledAfterPickup, refunds] =
    await Promise.all([
      prisma.order.aggregate({ where: deliveredWhere, _sum: { totalPaise: true, deliveryFeePaise: true, handlingFeePaise: true }, _count: true }),
      prisma.order.aggregate({ where: { ...deliveredWhere, sourceType: 'SHOP' }, _sum: { commissionPaise: true } }),
      prisma.order.count({ where: { placedAt: { gte: r.from, lt: r.to } } }),
      prisma.order.groupBy({ by: ['customerId'], where: { placedAt: { gte: r.from, lt: r.to } } }),
      prisma.shop.count({ where: { status: 'APPROVED', deletedAt: null } }),
      prisma.warehouse.count({ where: { isActive: true, deletedAt: null } }),
      prisma.deliveryPartner.count({ where: { status: 'APPROVED', deletedAt: null } }),
      prisma.shop.count({ where: { status: 'PENDING', deletedAt: null } }),
      prisma.deliveryPartner.count({ where: { status: 'PENDING', deletedAt: null } }),
      prisma.paymentMethod.count({ where: { ownershipStatus: 'PENDING', deletedAt: null } }),
      prisma.paymentTransaction.count({
        where: { status: { in: ['PENDING', 'AWAITING_VERIFICATION', 'PARTIALLY_PAID', 'DISPUTED'] }, order: { status: { notIn: ['CANCELLED', 'REJECTED'] } } },
      }),
      prisma.order.count({ where: { status: { in: ['CANCELLED', 'REJECTED'] }, cancelledAt: { gte: r.from, lt: r.to } } }),
      prisma.order.count({ where: { status: 'CANCELLED', pickedUpAt: { not: null }, cancelledAt: { gte: r.from, lt: r.to } } }),
      prisma.refund.aggregate({ where: { status: 'PROCESSED', processedAt: { gte: r.from, lt: r.to } }, _sum: { amountPaise: true } }),
    ]);
  const commission = shopCommission._sum.commissionPaise ?? 0;
  return {
    gmvPaise: delivered._sum.totalPaise ?? 0,
    commissionPaise: commission,
    revenuePaise: commission + (delivered._sum.deliveryFeePaise ?? 0) + (delivered._sum.handlingFeePaise ?? 0),
    orders: placed,
    activeCustomers: customers.length,
    retailers,
    warehouses,
    deliveryPartners: riders,
    pendingApprovals: pendShops + pendRiders + pendQrs,
    pendingPayments,
    cancelledOrders: cancelled,
    refundsPaise: refunds._sum.amountPaise ?? 0,
    deliverySuccessRate: deliverySuccessRate(delivered._count, cancelledAfterPickup),
  };
}

export async function dailyRevenue(r: Range): Promise<SeriesPoint[]> {
  const rows = await prisma.$queryRaw<Array<{ label: string; value: bigint }>>`
    SELECT to_char(date_trunc('day', ${istQ('o', 'deliveredAt')}), 'YYYY-MM-DD') AS label, SUM(${REVENUE_SQL})::bigint AS value
    FROM "Order" o
    WHERE o.status = 'DELIVERED' AND o."deliveredAt" >= ${r.from} AND o."deliveredAt" < ${r.to}
    GROUP BY 1 ORDER BY 1`;
  return fillSeries(istDays(r.from, r.to), rows.map((x) => ({ label: x.label, value: num(x.value) })));
}

/** Daily GMV next to net revenue (analytics "GMV vs net revenue"). */
export async function gmvVsNet(r: Range) {
  const rows = await prisma.$queryRaw<Array<{ label: string; gmv: bigint; net: bigint }>>`
    SELECT to_char(date_trunc('day', ${istQ('o', 'deliveredAt')}), 'YYYY-MM-DD') AS label,
           SUM(o."totalPaise")::bigint AS gmv, SUM(${REVENUE_SQL})::bigint AS net
    FROM "Order" o
    WHERE o.status = 'DELIVERED' AND o."deliveredAt" >= ${r.from} AND o."deliveredAt" < ${r.to}
    GROUP BY 1 ORDER BY 1`;
  const map = new Map(rows.map((x) => [x.label, x]));
  return istDays(r.from, r.to).map((label) => ({ label, gmvPaise: num(map.get(label)?.gmv), netRevenuePaise: num(map.get(label)?.net) }));
}

/** Orders placed per IST week (label = Monday of the week). */
export async function weeklyOrders(r: Range): Promise<SeriesPoint[]> {
  const rows = await prisma.$queryRaw<Array<{ label: string; value: bigint }>>`
    SELECT to_char(date_trunc('week', ${ist('placedAt')}), 'YYYY-MM-DD') AS label, COUNT(*)::bigint AS value
    FROM "Order"
    WHERE "placedAt" >= ${r.from} AND "placedAt" < ${r.to}
    GROUP BY 1 ORDER BY 1`;
  return rows.map((x) => ({ label: x.label, value: num(x.value) }));
}

/** Net revenue per IST month for the 12 months ending at `to`. */
export async function monthlyRevenue(r: Range): Promise<SeriesPoint[]> {
  const start = new Date(r.to);
  start.setUTCMonth(start.getUTCMonth() - 11, 1);
  start.setUTCHours(0, 0, 0, 0);
  const rows = await prisma.$queryRaw<Array<{ label: string; value: bigint }>>`
    SELECT to_char(date_trunc('month', ${istQ('o', 'deliveredAt')}), 'YYYY-MM') AS label, SUM(${REVENUE_SQL})::bigint AS value
    FROM "Order" o
    WHERE o.status = 'DELIVERED' AND o."deliveredAt" >= ${start} AND o."deliveredAt" < ${r.to}
    GROUP BY 1 ORDER BY 1`;
  const labels: string[] = [];
  const cursor = new Date(start);
  for (let i = 0; i < 12; i++) {
    labels.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return fillSeries(labels, rows.map((x) => ({ label: x.label, value: num(x.value) })));
}

/** Item sales (Σ line totals of delivered orders) by top-level category. */
export async function categorySales(r: Range): Promise<SeriesPoint[]> {
  const rows = await prisma.$queryRaw<Array<{ label: string; value: bigint }>>`
    SELECT COALESCE(parent.name, c.name) AS label, SUM(oi."lineTotalPaise")::bigint AS value
    FROM "OrderItem" oi
    JOIN "Order" o ON o.id = oi."orderId"
    JOIN "ProductVariant" v ON v.id = oi."variantId"
    JOIN "Product" p ON p.id = v."productId"
    JOIN "Category" c ON c.id = p."categoryId"
    LEFT JOIN "Category" parent ON parent.id = c."parentId"
    WHERE o.status = 'DELIVERED' AND oi."isUnavailable" = false AND o."deliveredAt" >= ${r.from} AND o."deliveredAt" < ${r.to}
    GROUP BY 1 ORDER BY 2 DESC LIMIT 12`;
  return rows.map((x) => ({ label: x.label, value: num(x.value) }));
}

export interface RetailerPerf {
  shopId: string;
  name: string;
  orders: number;
  delivered: number;
  cancelled: number;
  gmvPaise: number;
  commissionPaise: number;
  avgPrepMinutes: number | null;
  rating: number;
}

export async function retailerPerformance(r: Range, limit = 10): Promise<RetailerPerf[]> {
  const rows = await prisma.$queryRaw<
    Array<{ shopId: string; name: string; rating: number; orders: bigint; delivered: bigint; cancelled: bigint; gmv: bigint; commission: bigint; prep: number | null }>
  >`
    SELECT s.id AS "shopId", s.name, s.rating,
      COUNT(o.id)::bigint AS orders,
      COUNT(o.id) FILTER (WHERE o.status = 'DELIVERED')::bigint AS delivered,
      COUNT(o.id) FILTER (WHERE o.status IN ('CANCELLED', 'REJECTED'))::bigint AS cancelled,
      COALESCE(SUM(o."totalPaise") FILTER (WHERE o.status = 'DELIVERED'), 0)::bigint AS gmv,
      COALESCE(SUM(o."commissionPaise") FILTER (WHERE o.status = 'DELIVERED'), 0)::bigint AS commission,
      AVG(EXTRACT(EPOCH FROM (o."packedAt" - o."placedAt")) / 60) FILTER (WHERE o."packedAt" IS NOT NULL) AS prep
    FROM "Shop" s
    JOIN "Order" o ON o."shopId" = s.id AND o."placedAt" >= ${r.from} AND o."placedAt" < ${r.to}
    WHERE s."deletedAt" IS NULL
    GROUP BY s.id ORDER BY gmv DESC LIMIT ${limit}`;
  return rows.map((x) => ({
    shopId: x.shopId,
    name: x.name,
    rating: x.rating,
    orders: num(x.orders),
    delivered: num(x.delivered),
    cancelled: num(x.cancelled),
    gmvPaise: num(x.gmv),
    commissionPaise: num(x.commission),
    avgPrepMinutes: x.prep == null ? null : Math.round(num(x.prep) * 10) / 10,
  }));
}

export interface WarehousePerf {
  warehouseId: string;
  name: string;
  code: string;
  orders: number;
  delivered: number;
  cancelled: number;
  gmvPaise: number;
  avgPickMinutes: number | null;
  avgDeliveryMinutes: number | null;
}

export async function warehousePerformance(r: Range): Promise<WarehousePerf[]> {
  const rows = await prisma.$queryRaw<
    Array<{ warehouseId: string; name: string; code: string; orders: bigint; delivered: bigint; cancelled: bigint; gmv: bigint; pick: number | null; total: number | null }>
  >`
    SELECT w.id AS "warehouseId", w.name, w.code,
      COUNT(o.id)::bigint AS orders,
      COUNT(o.id) FILTER (WHERE o.status = 'DELIVERED')::bigint AS delivered,
      COUNT(o.id) FILTER (WHERE o.status IN ('CANCELLED', 'REJECTED'))::bigint AS cancelled,
      COALESCE(SUM(o."totalPaise") FILTER (WHERE o.status = 'DELIVERED'), 0)::bigint AS gmv,
      AVG(EXTRACT(EPOCH FROM (o."packedAt" - o."placedAt")) / 60) FILTER (WHERE o."packedAt" IS NOT NULL) AS pick,
      AVG(EXTRACT(EPOCH FROM (o."deliveredAt" - o."placedAt")) / 60) FILTER (WHERE o."deliveredAt" IS NOT NULL) AS total
    FROM "Warehouse" w
    LEFT JOIN "Order" o ON o."warehouseId" = w.id AND o."placedAt" >= ${r.from} AND o."placedAt" < ${r.to}
    WHERE w."deletedAt" IS NULL
    GROUP BY w.id ORDER BY gmv DESC`;
  return rows.map((x) => ({
    warehouseId: x.warehouseId,
    name: x.name,
    code: x.code,
    orders: num(x.orders),
    delivered: num(x.delivered),
    cancelled: num(x.cancelled),
    gmvPaise: num(x.gmv),
    avgPickMinutes: x.pick == null ? null : Math.round(num(x.pick) * 10) / 10,
    avgDeliveryMinutes: x.total == null ? null : Math.round(num(x.total) * 10) / 10,
  }));
}

export interface RiderPerf {
  partnerId: string;
  name: string;
  deliveries: number;
  avgDeliveryMinutes: number | null;
  rejectedOffers: number;
  earningsPaise: number;
  rating: number;
}

/** Deliveries completed in range; avg minutes = pickup → handover. */
export async function riderPerformance(r: Range, limit = 20): Promise<RiderPerf[]> {
  const rows = await prisma.$queryRaw<
    Array<{ partnerId: string; name: string; rating: number; deliveries: bigint; avg: number | null; rejected: bigint; earnings: bigint }>
  >`
    SELECT dp."userId" AS "partnerId", u."fullName" AS name, dp.rating,
      COUNT(a.id) FILTER (WHERE a.status = 'DELIVERED' AND a."deliveredAt" >= ${r.from} AND a."deliveredAt" < ${r.to})::bigint AS deliveries,
      AVG(EXTRACT(EPOCH FROM (a."deliveredAt" - a."pickedUpAt")) / 60)
        FILTER (WHERE a.status = 'DELIVERED' AND a."pickedUpAt" IS NOT NULL AND a."deliveredAt" >= ${r.from} AND a."deliveredAt" < ${r.to}) AS avg,
      COUNT(a.id) FILTER (WHERE a.status = 'REJECTED' AND a."offeredAt" >= ${r.from} AND a."offeredAt" < ${r.to})::bigint AS rejected,
      COALESCE((SELECT SUM(e."totalPaise") FROM "DeliveryEarning" e WHERE e."partnerId" = dp."userId" AND e."createdAt" >= ${r.from} AND e."createdAt" < ${r.to}), 0)::bigint AS earnings
    FROM "DeliveryPartner" dp
    JOIN "User" u ON u.id = dp."userId"
    LEFT JOIN "DeliveryAssignment" a ON a."partnerId" = dp."userId"
    WHERE dp.status = 'APPROVED' AND dp."deletedAt" IS NULL
    GROUP BY dp."userId", u."fullName" ORDER BY deliveries DESC LIMIT ${limit}`;
  return rows.map((x) => ({
    partnerId: x.partnerId,
    name: x.name,
    rating: x.rating,
    deliveries: num(x.deliveries),
    avgDeliveryMinutes: x.avg == null ? null : Math.round(num(x.avg) * 10) / 10,
    rejectedOffers: num(x.rejected),
    earningsPaise: num(x.earnings),
  }));
}

export async function dashboard(r: Range) {
  const [k, daily, weekly, monthly, categories, retailers, warehouses, riders] = await Promise.all([
    kpis(r),
    dailyRevenue(r),
    weeklyOrders(r),
    monthlyRevenue(r),
    categorySales(r),
    retailerPerformance(r),
    warehousePerformance(r),
    riderPerformance(r, 10),
  ]);
  return {
    range: { from: r.from.toISOString(), to: r.to.toISOString() },
    kpis: k,
    charts: {
      dailyRevenue: daily,
      weeklyOrders: weekly,
      monthlyRevenue: monthly,
      categorySales: categories,
      retailerPerformance: retailers,
      warehousePerformance: warehouses,
      deliveryPerformance: riders,
    },
  };
}

async function demandByZone(r: Range) {
  const rows = await prisma.$queryRaw<
    Array<{ zoneId: string; zoneName: string; locationId: string; locationName: string; orders: bigint; delivered: bigint; gmv: bigint; customers: bigint }>
  >`
    SELECT z.id AS "zoneId", z.name AS "zoneName", l.id AS "locationId", l.name AS "locationName",
      COUNT(o.id)::bigint AS orders,
      COUNT(o.id) FILTER (WHERE o.status = 'DELIVERED')::bigint AS delivered,
      COALESCE(SUM(o."totalPaise") FILTER (WHERE o.status = 'DELIVERED'), 0)::bigint AS gmv,
      COUNT(DISTINCT o."customerId")::bigint AS customers
    FROM "Order" o
    JOIN "ServiceZone" z ON z.id = o."zoneId"
    JOIN "Location" l ON l.id = z."locationId"
    WHERE o."placedAt" >= ${r.from} AND o."placedAt" < ${r.to}
    GROUP BY z.id, l.id ORDER BY orders DESC`;
  const zones = rows.map((x) => ({
    zoneId: x.zoneId,
    zoneName: x.zoneName,
    locationId: x.locationId,
    locationName: x.locationName,
    orders: num(x.orders),
    delivered: num(x.delivered),
    gmvPaise: num(x.gmv),
    customers: num(x.customers),
  }));
  const byLocation = new Map<string, { locationId: string; name: string; orders: number; delivered: number; gmvPaise: number }>();
  for (const z of zones) {
    const cur = byLocation.get(z.locationId) ?? { locationId: z.locationId, name: z.locationName, orders: 0, delivered: 0, gmvPaise: 0 };
    cur.orders += z.orders;
    cur.delivered += z.delivered;
    cur.gmvPaise += z.gmvPaise;
    byLocation.set(z.locationId, cur);
  }
  return { zones, locations: [...byLocation.values()].sort((a, b) => b.orders - a.orders) };
}

/** Customer retention within the range, based on DELIVERED orders. */
async function retention(r: Range) {
  const [row] = await prisma.$queryRaw<Array<{ customers: bigint; repeaters: bigint; returning: bigint; orders: bigint }>>`
    WITH inrange AS (
      SELECT "customerId", COUNT(*) AS n FROM "Order"
      WHERE status = 'DELIVERED' AND "deliveredAt" >= ${r.from} AND "deliveredAt" < ${r.to}
      GROUP BY "customerId"
    ), before AS (
      SELECT DISTINCT "customerId" FROM "Order" WHERE status = 'DELIVERED' AND "deliveredAt" < ${r.from}
    )
    SELECT COUNT(*)::bigint AS customers,
      COUNT(*) FILTER (WHERE n >= 2)::bigint AS repeaters,
      COUNT(*) FILTER (WHERE "customerId" IN (SELECT "customerId" FROM before))::bigint AS returning,
      COALESCE(SUM(n), 0)::bigint AS orders
    FROM inrange`;
  const customers = num(row?.customers);
  const repeaters = num(row?.repeaters);
  const returning = num(row?.returning);
  const orders = num(row?.orders);
  return {
    customers,
    repeatCustomers: repeaters,
    repeatOrderRate: repeatRate(customers, repeaters),
    returningCustomers: returning,
    newCustomers: customers - returning,
    ordersPerCustomer: customers ? Math.round((orders / customers) * 100) / 100 : 0,
  };
}

async function topProducts(r: Range, limit = 15) {
  const rows = await prisma.$queryRaw<Array<{ variantId: string; productName: string; variantLabel: string; quantity: bigint; revenue: bigint; orders: bigint }>>`
    SELECT oi."variantId", MIN(oi."productName") AS "productName", MIN(oi."variantLabel") AS "variantLabel",
      SUM(oi.quantity)::bigint AS quantity, SUM(oi."lineTotalPaise")::bigint AS revenue, COUNT(DISTINCT oi."orderId")::bigint AS orders
    FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
    WHERE o.status = 'DELIVERED' AND oi."isUnavailable" = false AND o."deliveredAt" >= ${r.from} AND o."deliveredAt" < ${r.to}
    GROUP BY oi."variantId" ORDER BY quantity DESC LIMIT ${limit}`;
  return rows.map((x) => ({
    variantId: x.variantId,
    productName: x.productName,
    variantLabel: x.variantLabel,
    quantity: num(x.quantity),
    revenuePaise: num(x.revenue),
    orders: num(x.orders),
  }));
}

/** Payment reconciliation for orders placed in range. */
export async function reconciliation(r: Range) {
  const [byStatus, byType, cash] = await Promise.all([
    prisma.paymentTransaction.groupBy({
      by: ['status'],
      where: { order: { placedAt: { gte: r.from, lt: r.to } } },
      _count: true,
      _sum: { amountPaise: true, receivedPaise: true },
    }),
    prisma.paymentTransaction.groupBy({
      by: ['type'],
      where: { order: { placedAt: { gte: r.from, lt: r.to } } },
      _count: true,
      _sum: { amountPaise: true, receivedPaise: true },
    }),
    prisma.deliveryPartner.aggregate({ _sum: { cashInHandPaise: true } }),
  ]);
  const deliveredUnverified = await prisma.order.count({
    where: { status: 'DELIVERED', paymentStatus: { not: 'VERIFIED' }, deliveredAt: { gte: r.from, lt: r.to } },
  });
  return {
    byStatus: byStatus.map((s) => ({ status: s.status, count: s._count, amountPaise: s._sum.amountPaise ?? 0, receivedPaise: s._sum.receivedPaise ?? 0 })),
    byType: byType.map((s) => ({ type: s.type, count: s._count, amountPaise: s._sum.amountPaise ?? 0, receivedPaise: s._sum.receivedPaise ?? 0 })),
    codCashInHandPaise: cash._sum.cashInHandPaise ?? 0,
    deliveredNotVerified: deliveredUnverified,
  };
}

export async function analytics(r: Range) {
  const [demand, trend, retailers, warehouses, riders, ret, products, recon] = await Promise.all([
    demandByZone(r),
    gmvVsNet(r),
    retailerPerformance(r, 50),
    warehousePerformance(r),
    riderPerformance(r, 50),
    retention(r),
    topProducts(r),
    reconciliation(r),
  ]);
  return {
    range: { from: r.from.toISOString(), to: r.to.toISOString() },
    demandByZone: demand.zones,
    demandByLocation: demand.locations,
    gmvVsNet: trend,
    retailers,
    warehouses,
    riders,
    retention: ret,
    topProducts: products,
    reconciliation: recon,
  };
}
