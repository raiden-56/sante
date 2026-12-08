import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, tx as transaction, type Tx } from '../../lib/prisma.js';
import { audit } from '../../lib/audit.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { isAdmin, type AuthContext } from '../../middleware/auth.js';
import { adjustStock, type StockSource } from '../inventory/stock.service.js';
import { toOrderSummary } from '../orders/order.mapper.js';
import { assertListableVariant, decorateMovements, maybeLowStockAlert, movementWhere, readInventoryRow } from '../retailers/listing.service.js';
import { addDays, dailySeries, firstName, istDayStart } from '../retailers/report.utils.js';
import { orderWhere, type ShopOrderQuery } from '../retailers/retailer.service.js';
import { applyReceipt, expirableQty, readPoItems, sortPickLines, stockValuation } from './warehouse.calc.js';

export const whSrc = (warehouseId: string): StockSource => ({ sourceType: 'WAREHOUSE', warehouseId });

// ───────────────────────────── Warehouses ─────────────────────────────

export async function myWarehouses(ctx: AuthContext) {
  const where: Prisma.WarehouseWhereInput = isAdmin(ctx) ? { deletedAt: null } : { id: { in: ctx.warehouseIds }, deletedAt: null };
  const [rows, staff] = await Promise.all([
    prisma.warehouse.findMany({ where, orderBy: { code: 'asc' }, include: { zone: { select: { name: true } } } }),
    prisma.warehouseStaff.findMany({ where: { userId: ctx.userId, isActive: true }, select: { warehouseId: true, position: true } }),
  ]);
  const pos = new Map(staff.map((s) => [s.warehouseId, s.position]));
  return rows.map((w) => ({
    id: w.id,
    code: w.code,
    name: w.name,
    addressLine: w.addressLine,
    zoneName: w.zone?.name ?? null,
    isActive: w.isActive,
    openingTime: w.openingTime,
    closingTime: w.closingTime,
    maxOrdersPerHour: w.maxOrdersPerHour,
    avgPickMinutes: w.avgPickMinutes,
    position: pos.get(w.id) ?? (isAdmin(ctx) ? 'ADMIN' : null),
  }));
}

export async function warehouseDashboard(warehouseId: string) {
  const today = istDayStart();
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 3_600_000);
  const in7 = addDays(now, 7);
  const [wh, byStatus, lastHour, lowStock, outOfStock, expiring, damaged, pendingPos, draftPos, recent, inTransitIn] = await Promise.all([
    prisma.warehouse.findUniqueOrThrow({ where: { id: warehouseId }, select: { name: true, code: true, maxOrdersPerHour: true } }),
    prisma.order.groupBy({ by: ['status'], where: { warehouseId, placedAt: { gte: today } }, _count: { _all: true } }),
    prisma.order.count({ where: { warehouseId, placedAt: { gte: hourAgo } } }),
    prisma.warehouseInventory.count({ where: { warehouseId, isListed: true, availableQty: { lte: prisma.warehouseInventory.fields.lowStockAt } } }),
    prisma.warehouseInventory.count({ where: { warehouseId, isListed: true, availableQty: 0 } }),
    prisma.inventoryBatch.aggregate({ where: { warehouseId, remainingQty: { gt: 0 }, expiryDate: { gte: now, lte: in7 } }, _count: { _all: true }, _sum: { remainingQty: true } }),
    prisma.warehouseInventory.aggregate({ where: { warehouseId }, _sum: { damagedQty: true } }),
    prisma.purchaseOrder.count({ where: { warehouseId, status: { in: ['ORDERED', 'PARTIALLY_RECEIVED'] } } }),
    prisma.purchaseOrder.count({ where: { warehouseId, status: 'DRAFT' } }),
    prisma.order.findMany({ where: { warehouseId, placedAt: { gte: addDays(today, -13) } }, select: { placedAt: true, status: true } }),
    prisma.stockTransfer.count({ where: { toWarehouseId: warehouseId, status: 'IN_TRANSIT' } }),
  ]);
  const statusCounts: Record<string, number> = {};
  for (const g of byStatus) statusCounts[g.status] = g._count._all;
  const expiredUnwritten = await prisma.inventoryBatch.count({ where: { warehouseId, remainingQty: { gt: 0 }, expiryDate: { lt: now } } });
  return {
    warehouse: wh,
    ordersToday: Object.values(statusCounts).reduce((a, b) => a + b, 0),
    ordersByStatusToday: statusCounts,
    ordersLastHour: lastHour,
    capacityPerHour: wh.maxOrdersPerHour,
    capacityUsedPct: wh.maxOrdersPerHour > 0 ? Math.round((lastHour / wh.maxOrdersPerHour) * 100) : 0,
    lowStockCount: lowStock,
    outOfStockCount: outOfStock,
    expiringIn7Days: { batches: expiring._count._all, units: expiring._sum.remainingQty ?? 0 },
    expiredNotWrittenOff: expiredUnwritten,
    damagedQty: damaged._sum.damagedQty ?? 0,
    pendingPurchaseOrders: pendingPos,
    draftPurchaseOrders: draftPos,
    incomingTransfers: inTransitIn,
    ordersSeries: dailySeries(recent, (o) => o.placedAt, () => 1, 14),
    deliveredSeries: dailySeries(recent.filter((o) => o.status === 'DELIVERED'), (o) => o.placedAt, () => 1, 14),
  };
}

// ───────────────────────────── Inventory extras ─────────────────────────────

export async function lookupBarcode(warehouseId: string, code: string) {
  const v = await prisma.productVariant.findFirst({
    where: { deletedAt: null, OR: [{ barcode: code }, { sku: { equals: code, mode: 'insensitive' } }] },
    select: {
      id: true,
      sku: true,
      barcode: true,
      label: true,
      mrpPaise: true,
      basePricePaise: true,
      product: { select: { id: true, name: true, nameKn: true, images: true, createdByShopId: true } },
    },
  });
  if (!v || v.product.createdByShopId) throw notFound('Barcode');
  return {
    variant: {
      id: v.id,
      sku: v.sku,
      barcode: v.barcode,
      label: v.label,
      mrpPaise: v.mrpPaise,
      basePricePaise: v.basePricePaise,
      productId: v.product.id,
      productName: v.product.name,
      productNameKn: v.product.nameKn,
      imageUrl: v.product.images[0] ?? null,
    },
    inventory: await readInventoryRow(whSrc(warehouseId), v.id),
  };
}

/** Name/SKU/brand search over the global catalogue, in the same shape as lookupBarcode (for inward, POs, transfers). */
export async function searchCatalog(warehouseId: string, q: string | undefined, page: number, pageSize: number) {
  const where: Prisma.ProductVariantWhereInput = {
    deletedAt: null,
    isActive: true,
    product: { deletedAt: null, createdByShopId: null },
    ...(q
      ? {
          OR: [
            { sku: { contains: q, mode: 'insensitive' } },
            { barcode: q },
            { label: { contains: q, mode: 'insensitive' } },
            { product: { name: { contains: q, mode: 'insensitive' } } },
            { product: { nameKn: { contains: q } } },
            { product: { searchKeywords: { contains: q.toLowerCase() } } },
            { product: { brand: { name: { contains: q, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.productVariant.findMany({
      where,
      orderBy: [{ product: { name: 'asc' } }, { unitValue: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: { id: true, sku: true, barcode: true, label: true, mrpPaise: true, basePricePaise: true, product: { select: { id: true, name: true, nameKn: true, images: true } } },
    }),
    prisma.productVariant.count({ where }),
  ]);
  const src = whSrc(warehouseId);
  const inventory = await Promise.all(rows.map((v) => readInventoryRow(src, v.id)));
  return {
    rows: rows.map((v, i) => ({
      variant: {
        id: v.id,
        sku: v.sku,
        barcode: v.barcode,
        label: v.label,
        mrpPaise: v.mrpPaise,
        basePricePaise: v.basePricePaise,
        productId: v.product.id,
        productName: v.product.name,
        productNameKn: v.product.nameKn,
        imageUrl: v.product.images[0] ?? null,
      },
      inventory: inventory[i] ?? null,
    })),
    total,
  };
}

export async function markDamaged(warehouseId: string, input: { variantId: string; qty: number; reason: string }, actorId: string, req?: Request) {
  const src = whSrc(warehouseId);
  const row = await transaction(async (tx) => {
    const before = await readInventoryRow(src, input.variantId, tx);
    if (!before) throw notFound('Inventory item');
    await adjustStock(tx, src, { variantId: input.variantId, delta: -input.qty, type: 'DAMAGED', reason: input.reason }, actorId);
    const after = (await readInventoryRow(src, input.variantId, tx))!;
    await audit({ req, actorId, action: 'STOCK_DAMAGED', entityType: 'WarehouseInventory', entityId: after.id, before: { availableQty: before.availableQty, damagedQty: before.damagedQty }, after: { availableQty: after.availableQty, damagedQty: after.damagedQty, reason: input.reason } }, tx);
    return after;
  });
  maybeLowStockAlert(src, row);
  return row;
}

export async function damagedList(warehouseId: string, page: number, pageSize: number) {
  const where: Prisma.InventoryTransactionWhereInput = { warehouseId, sourceType: 'WAREHOUSE', type: 'DAMAGED' };
  const [rows, total, items] = await Promise.all([
    prisma.inventoryTransaction.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.inventoryTransaction.count({ where }),
    prisma.warehouseInventory.findMany({
      where: { warehouseId, damagedQty: { gt: 0 } },
      orderBy: { damagedQty: 'desc' },
      take: 50,
      select: { variantId: true, damagedQty: true, binLocation: true, variant: { select: { sku: true, label: true, product: { select: { name: true } } } } },
    }),
  ]);
  return {
    rows: await decorateMovements(rows),
    total,
    byItem: items.map((i) => ({ variantId: i.variantId, damagedQty: i.damagedQty, binLocation: i.binLocation, sku: i.variant.sku, productName: i.variant.product.name, variantLabel: i.variant.label })),
  };
}

// ───────────────────────────── Inward & batches ─────────────────────────────

async function ensureWarehouseRow(tx: Tx, warehouseId: string, variantId: string, pricePaise?: number) {
  const existing = await tx.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId, variantId } } });
  if (existing) return existing;
  const v = await assertListableVariant(whSrc(warehouseId), variantId, tx);
  return tx.warehouseInventory.create({ data: { warehouseId, variantId, pricePaise: Math.min(pricePaise ?? v.basePricePaise, v.mrpPaise), availableQty: 0, isListed: true } });
}

export interface InwardInput {
  supplierId?: string | null;
  purchaseOrderId?: string | null;
  items: Array<{ variantId: string; quantity: number; costPaise: number; batchNumber: string; mfgDate?: Date | null; expiryDate?: Date | null }>;
}

/**
 * Goods receipt: per line create/increment the batch (unique warehouse+variant+batchNumber) and book INWARD stock
 * against it. When a purchase order is given its receivedQty/status are updated in the same transaction.
 */
export async function receiveStock(warehouseId: string, input: InwardInput, actorId: string, req?: Request) {
  for (const i of input.items) {
    if (i.mfgDate && i.expiryDate && i.expiryDate <= i.mfgDate) throw unprocessable(`Expiry must be after manufacture date (batch ${i.batchNumber})`, 'INVALID_DATES');
  }
  const keys = input.items.map((i) => `${i.variantId}|${i.batchNumber.toLowerCase()}`);
  if (new Set(keys).size !== keys.length) throw unprocessable('The same batch is listed twice – combine the lines', 'DUPLICATE_LINES');

  const result = await transaction(async (tx) => {
    let supplierId = input.supplierId ?? null;
    let poNumber: string | null = null;
    if (input.purchaseOrderId) {
      const po = await tx.purchaseOrder.findFirst({ where: { id: input.purchaseOrderId, warehouseId } });
      if (!po) throw notFound('Purchase order');
      if (po.status !== 'ORDERED' && po.status !== 'PARTIALLY_RECEIVED') throw conflict(`Purchase order is ${po.status.toLowerCase().replace(/_/g, ' ')}`, 'PO_STATE');
      const applied = applyReceipt(readPoItems(po.items), input.items);
      if (!applied.ok) throw unprocessable(applied.error, 'PO_MISMATCH', { variantId: applied.variantId });
      const res = await tx.purchaseOrder.updateMany({
        where: { id: po.id, updatedAt: po.updatedAt },
        data: { items: applied.items as unknown as Prisma.InputJsonValue, status: applied.status },
      });
      if (res.count === 0) throw conflict('The purchase order was updated by someone else. Refresh and try again.', 'CONCURRENT_UPDATE');
      supplierId = supplierId ?? po.supplierId;
      poNumber = po.poNumber;
      await audit({ req, actorId, action: 'PURCHASE_ORDER_RECEIVED', entityType: 'PurchaseOrder', entityId: po.id, before: { status: po.status }, after: { status: applied.status, lines: input.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })) } }, tx);
    }
    if (supplierId) {
      const s = await tx.supplier.findFirst({ where: { id: supplierId, deletedAt: null }, select: { id: true } });
      if (!s) throw notFound('Supplier');
    }

    const batches: Array<{ id: string; batchNumber: string; variantId: string; quantity: number }> = [];
    for (const item of input.items) {
      await ensureWarehouseRow(tx, warehouseId, item.variantId);
      const batch = await tx.inventoryBatch.upsert({
        where: { warehouseId_variantId_batchNumber: { warehouseId, variantId: item.variantId, batchNumber: item.batchNumber } },
        create: {
          warehouseId,
          variantId: item.variantId,
          supplierId,
          batchNumber: item.batchNumber,
          quantity: item.quantity,
          remainingQty: item.quantity,
          costPaise: item.costPaise,
          mfgDate: item.mfgDate ?? null,
          expiryDate: item.expiryDate ?? null,
        },
        update: {
          quantity: { increment: item.quantity },
          remainingQty: { increment: item.quantity },
          costPaise: item.costPaise,
          ...(item.mfgDate ? { mfgDate: item.mfgDate } : {}),
          ...(item.expiryDate ? { expiryDate: item.expiryDate } : {}),
        },
      });
      await adjustStock(
        tx,
        whSrc(warehouseId),
        { variantId: item.variantId, delta: item.quantity, type: 'INWARD', reason: poNumber ? `Inward ${poNumber} · batch ${item.batchNumber}` : `Inward batch ${item.batchNumber}`, batchId: batch.id },
        actorId,
      );
      batches.push({ id: batch.id, batchNumber: batch.batchNumber, variantId: item.variantId, quantity: item.quantity });
    }
    await audit({ req, actorId, action: 'STOCK_INWARD', entityType: 'Warehouse', entityId: warehouseId, after: { supplierId, purchaseOrderId: input.purchaseOrderId ?? null, batches } }, tx);
    return { batches, units: input.items.reduce((s, i) => s + i.quantity, 0), purchaseOrderId: input.purchaseOrderId ?? null };
  });
  return result;
}

export async function listBatches(warehouseId: string, q: { page: number; pageSize: number; q?: string; expiringWithinDays?: number; includeEmpty?: boolean; expired?: boolean }) {
  const now = new Date();
  const where: Prisma.InventoryBatchWhereInput = { warehouseId };
  if (!q.includeEmpty) where.remainingQty = { gt: 0 };
  if (q.expired) where.expiryDate = { lt: now };
  else if (q.expiringWithinDays !== undefined) where.expiryDate = { lte: addDays(now, q.expiringWithinDays) };
  if (q.q) {
    where.OR = [
      { batchNumber: { contains: q.q, mode: 'insensitive' } },
      { variant: { sku: { contains: q.q, mode: 'insensitive' } } },
      { variant: { product: { name: { contains: q.q, mode: 'insensitive' } } } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.inventoryBatch.findMany({
      where,
      orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { receivedAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: { supplier: { select: { name: true } }, variant: { select: { sku: true, label: true, product: { select: { name: true } } } } },
    }),
    prisma.inventoryBatch.count({ where }),
  ]);
  return {
    rows: rows.map((b) => ({
      id: b.id,
      batchNumber: b.batchNumber,
      variantId: b.variantId,
      sku: b.variant.sku,
      productName: b.variant.product.name,
      variantLabel: b.variant.label,
      supplierName: b.supplier?.name ?? null,
      quantity: b.quantity,
      remainingQty: b.remainingQty,
      costPaise: b.costPaise,
      mfgDate: b.mfgDate?.toISOString() ?? null,
      expiryDate: b.expiryDate?.toISOString() ?? null,
      receivedAt: b.receivedAt.toISOString(),
      daysToExpiry: b.expiryDate ? Math.floor((b.expiryDate.getTime() - now.getTime()) / 86_400_000) : null,
      isExpired: !!b.expiryDate && b.expiryDate < now,
    })),
    total,
  };
}

/**
 * Write off what is left of a batch as EXPIRED. Batch depletion by sales is not tracked per batch, so at most the
 * currently available quantity is removed (stock never goes negative).
 */
export async function expireBatch(warehouseId: string, batchId: string, actorId: string, req?: Request) {
  return transaction(async (tx) => {
    const batch = await tx.inventoryBatch.findFirst({ where: { id: batchId, warehouseId } });
    if (!batch) throw notFound('Batch');
    if (batch.remainingQty <= 0) throw conflict('This batch has nothing left to write off', 'BATCH_EMPTY');
    const inv = await tx.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId, variantId: batch.variantId } } });
    const qty = expirableQty(batch.remainingQty, inv?.availableQty ?? 0);
    const res = await tx.inventoryBatch.updateMany({ where: { id: batchId, remainingQty: batch.remainingQty }, data: { remainingQty: 0 } });
    if (res.count === 0) throw conflict('This batch was just updated. Refresh and try again.', 'CONCURRENT_UPDATE');
    if (qty > 0) {
      await adjustStock(tx, whSrc(warehouseId), { variantId: batch.variantId, delta: -qty, type: 'EXPIRED', reason: `Batch ${batch.batchNumber} expired`, batchId }, actorId);
    }
    await audit({ req, actorId, action: 'BATCH_EXPIRED', entityType: 'InventoryBatch', entityId: batchId, before: { remainingQty: batch.remainingQty }, after: { remainingQty: 0, removedFromStock: qty } }, tx);
    return { batchId, removedQty: qty, remainingBefore: batch.remainingQty };
  });
}

// ───────────────────────────── Orders, picking & dispatch ─────────────────────────────

export async function listWarehouseOrders(warehouseId: string, q: ShopOrderQuery) {
  const where = orderWhere({ warehouseId }, q);
  const [rows, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { placedAt: q.scope === 'active' ? 'asc' : 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: { shop: { select: { name: true } }, warehouse: { select: { name: true } }, customer: { select: { fullName: true } }, _count: { select: { items: true } } },
    }),
    prisma.order.count({ where }),
  ]);
  return { rows: rows.map((o) => toOrderSummary({ ...o, customer: { fullName: firstName(o.customer.fullName) } })), total };
}

/** PLACED/ACCEPTED/PREPARING orders oldest first, lines sorted by bin for a single walk through the aisles. */
export async function pickQueue(warehouseId: string) {
  const orders = await prisma.order.findMany({
    where: { warehouseId, status: { in: ['PLACED', 'ACCEPTED', 'PREPARING'] } },
    orderBy: { placedAt: 'asc' },
    take: 50,
    include: {
      customer: { select: { fullName: true } },
      items: { include: { variant: { select: { sku: true, barcode: true, product: { select: { images: true } } } } } },
    },
  });
  const variantIds = [...new Set(orders.flatMap((o) => o.items.map((i) => i.variantId)))];
  const inv = await prisma.warehouseInventory.findMany({ where: { warehouseId, variantId: { in: variantIds } }, select: { variantId: true, binLocation: true } });
  const bins = new Map(inv.map((i) => [i.variantId, i.binLocation]));
  return orders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    paymentType: o.paymentType,
    paymentStatus: o.paymentStatus,
    placedAt: o.placedAt.toISOString(),
    acceptedAt: o.acceptedAt?.toISOString() ?? null,
    etaMinutes: o.etaMinutes,
    customerName: firstName(o.customer.fullName),
    totalPaise: o.totalPaise,
    itemCount: o.items.length,
    unitCount: o.items.reduce((s, i) => s + i.quantity, 0),
    items: sortPickLines(
      o.items.map((i) => ({
        id: i.id,
        variantId: i.variantId,
        productName: i.productName,
        variantLabel: i.variantLabel,
        quantity: i.quantity,
        sku: i.variant.sku,
        barcode: i.variant.barcode,
        imageUrl: i.variant.product.images[0] ?? null,
        binLocation: bins.get(i.variantId) ?? null,
        isUnavailable: i.isUnavailable,
      })),
    ),
  }));
}

export async function dispatchBoard(warehouseId: string) {
  const orders = await prisma.order.findMany({
    where: { warehouseId, status: { in: ['PACKED', 'RIDER_ASSIGNED'] } },
    orderBy: { packedAt: 'asc' },
    take: 100,
    include: {
      customer: { select: { fullName: true } },
      _count: { select: { items: true } },
      assignments: {
        where: { status: { in: ['OFFERED', 'ACCEPTED'] } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { partner: { select: { vehicleNumber: true, vehicleType: true, user: { select: { fullName: true, phone: true } } } } },
      },
    },
  });
  return orders.map((o) => {
    const a = o.assignments[0];
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      paymentType: o.paymentType,
      paymentStatus: o.paymentStatus,
      totalPaise: o.totalPaise,
      itemCount: o._count.items,
      customerName: firstName(o.customer.fullName),
      placedAt: o.placedAt.toISOString(),
      packedAt: o.packedAt?.toISOString() ?? null,
      waitingMinutes: o.packedAt ? Math.max(0, Math.round((Date.now() - o.packedAt.getTime()) / 60_000)) : null,
      distanceKm: o.distanceKm,
      assignment: a
        ? {
            id: a.id,
            status: a.status,
            offeredAt: a.offeredAt.toISOString(),
            riderName: a.partner.user.fullName,
            riderPhone: a.status === 'ACCEPTED' ? a.partner.user.phone : null,
            vehicleNumber: a.partner.vehicleNumber,
            vehicleType: a.partner.vehicleType,
          }
        : null,
    };
  });
}

export async function listStaff(warehouseId: string) {
  const rows = await prisma.warehouseStaff.findMany({
    where: { warehouseId },
    orderBy: [{ isActive: 'desc' }, { position: 'asc' }],
    include: { user: { select: { id: true, fullName: true, phone: true, email: true, lastLoginAt: true } } },
  });
  return rows.map((s) => ({
    id: s.id,
    userId: s.user.id,
    fullName: s.user.fullName,
    phone: s.user.phone,
    email: s.user.email,
    position: s.position,
    isActive: s.isActive,
    lastLoginAt: s.user.lastLoginAt?.toISOString() ?? null,
    since: s.createdAt.toISOString(),
  }));
}

// ───────────────────────────── Reports ─────────────────────────────

export async function stockReportRows(warehouseId: string) {
  const [rows, batches] = await Promise.all([
    prisma.warehouseInventory.findMany({
      where: { warehouseId, variant: { deletedAt: null } },
      orderBy: [{ binLocation: { sort: 'asc', nulls: 'last' } }],
      include: { variant: { select: { sku: true, barcode: true, label: true, mrpPaise: true, product: { select: { name: true } } } } },
    }),
    prisma.inventoryBatch.findMany({ where: { warehouseId }, orderBy: { receivedAt: 'desc' }, select: { variantId: true, costPaise: true } }),
  ]);
  const latest = new Map<string, number>();
  for (const b of batches) if (!latest.has(b.variantId)) latest.set(b.variantId, b.costPaise);
  const val = stockValuation(rows, latest);
  const rupees = (p: number | null | undefined) => (p == null ? '' : (p / 100).toFixed(2));
  return rows.map((r) => ({
    sku: r.variant.sku,
    product: r.variant.product.name,
    variant: r.variant.label,
    barcode: r.variant.barcode ?? '',
    bin: r.binLocation ?? '',
    available: r.availableQty,
    reserved: r.reservedQty,
    damaged: r.damagedQty,
    low_stock_at: r.lowStockAt,
    listed: r.isListed ? 'yes' : 'no',
    mrp: rupees(r.variant.mrpPaise),
    selling_price: rupees(r.pricePaise),
    latest_batch_cost: rupees(latest.get(r.variantId)),
    stock_value: rupees(val.perVariant.get(r.variantId)),
  }));
}

export async function movementReportRows(warehouseId: string, from: Date, to: Date) {
  const rows = await prisma.inventoryTransaction.findMany({
    where: movementWhere(whSrc(warehouseId), { from, to }),
    orderBy: { createdAt: 'asc' },
    take: 50_000,
  });
  const decorated = await decorateMovements(rows);
  return decorated.map((m) => ({
    at: m.createdAt,
    sku: m.sku,
    product: m.productName,
    variant: m.variantLabel,
    type: m.type,
    quantity: m.quantity,
    balance_after: m.balanceAfter,
    order_id: m.orderId ?? '',
    batch_id: m.batchId ?? '',
    reason: m.reason ?? '',
    by: m.actorName ?? '',
  }));
}
