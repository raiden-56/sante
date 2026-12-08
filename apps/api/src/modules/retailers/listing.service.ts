import type { Request } from 'express';
import type { InventoryTxnType, Prisma } from '@prisma/client';
import { SOCKET_EVENTS } from '@santhe/shared';
import { prisma, tx as transaction, type Tx } from '../../lib/prisma.js';
import { audit } from '../../lib/audit.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { emit } from '../../realtime/socket.js';
import { adjustStock, isLowStock, type StockSource } from '../inventory/stock.service.js';
import { reconciliationDeltas } from './inventory.csv.js';

/**
 * Listing & stock operations shared by shop inventory (retailer module) and warehouse inventory
 * (warehouse module). Every quantity change goes through stock.service so the ledger is written.
 */

export type InventoryFilter = 'low' | 'out' | 'unlisted' | 'listed';

export interface InventoryRowDTO {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  productNameKn: string | null;
  variantLabel: string;
  sku: string;
  barcode: string | null;
  imageUrl: string | null;
  mrpPaise: number;
  pricePaise: number;
  discountBps: number;
  availableQty: number;
  reservedQty: number;
  lowStockAt: number;
  isListed: boolean;
  version: number;
  isLow: boolean;
  ownProduct: boolean;
  binLocation?: string | null;
  damagedQty?: number;
  updatedAt: string;
}

export interface MovementDTO {
  id: string;
  variantId: string;
  productName: string;
  variantLabel: string;
  sku: string;
  type: InventoryTxnType;
  quantity: number;
  balanceAfter: number;
  orderId: string | null;
  batchId: string | null;
  reason: string | null;
  actorName: string | null;
  createdAt: string;
}

const variantInclude = {
  variant: {
    select: {
      id: true,
      sku: true,
      barcode: true,
      label: true,
      mrpPaise: true,
      productId: true,
      product: { select: { name: true, nameKn: true, images: true, createdByShopId: true } },
    },
  },
} as const;

type VariantPart = {
  variant: {
    id: string;
    sku: string;
    barcode: string | null;
    label: string;
    mrpPaise: number;
    productId: string;
    product: { name: string; nameKn: string | null; images: string[]; createdByShopId: string | null };
  };
};

export function toInventoryRow(
  r: VariantPart & {
    id: string;
    variantId: string;
    pricePaise: number;
    discountBps: number;
    availableQty: number;
    reservedQty: number;
    lowStockAt: number;
    isListed: boolean;
    version: number;
    updatedAt: Date;
    binLocation?: string | null;
    damagedQty?: number;
  },
  shopId?: string | null,
): InventoryRowDTO {
  return {
    id: r.id,
    variantId: r.variantId,
    productId: r.variant.productId,
    productName: r.variant.product.name,
    productNameKn: r.variant.product.nameKn,
    variantLabel: r.variant.label,
    sku: r.variant.sku,
    barcode: r.variant.barcode,
    imageUrl: r.variant.product.images[0] ?? null,
    mrpPaise: r.variant.mrpPaise,
    pricePaise: r.pricePaise,
    discountBps: r.discountBps,
    availableQty: r.availableQty,
    reservedQty: r.reservedQty,
    lowStockAt: r.lowStockAt,
    isListed: r.isListed,
    version: r.version,
    isLow: isLowStock(r),
    ownProduct: !!shopId && r.variant.product.createdByShopId === shopId,
    ...(r.binLocation !== undefined ? { binLocation: r.binLocation } : {}),
    ...(r.damagedQty !== undefined ? { damagedQty: r.damagedQty } : {}),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function searchWhere(q?: string): Prisma.ProductVariantWhereInput | undefined {
  if (!q) return undefined;
  return {
    OR: [
      { sku: { contains: q, mode: 'insensitive' } },
      { barcode: q },
      { label: { contains: q, mode: 'insensitive' } },
      { product: { name: { contains: q, mode: 'insensitive' } } },
      { product: { nameKn: { contains: q } } },
    ],
  };
}

export interface InventoryListQuery {
  page: number;
  pageSize: number;
  q?: string;
  filter?: InventoryFilter;
  sort?: 'name' | 'stock' | 'bin' | 'updated';
}

export async function listInventory(src: StockSource, q: InventoryListQuery): Promise<{ rows: InventoryRowDTO[]; total: number }> {
  const skip = (q.page - 1) * q.pageSize;
  if (src.sourceType === 'SHOP') {
    const where: Prisma.ShopInventoryWhereInput = { shopId: src.shopId!, variant: { deletedAt: null, ...searchWhere(q.q) } };
    if (q.filter === 'low') where.availableQty = { lte: prisma.shopInventory.fields.lowStockAt };
    if (q.filter === 'out') where.availableQty = 0;
    if (q.filter === 'unlisted') where.isListed = false;
    if (q.filter === 'listed') where.isListed = true;
    const orderBy: Prisma.ShopInventoryOrderByWithRelationInput =
      q.sort === 'stock' ? { availableQty: 'asc' } : q.sort === 'updated' ? { updatedAt: 'desc' } : { variant: { product: { name: 'asc' } } };
    const [rows, total] = await Promise.all([
      prisma.shopInventory.findMany({ where, include: variantInclude, orderBy: [orderBy, { id: 'asc' }], skip, take: q.pageSize }),
      prisma.shopInventory.count({ where }),
    ]);
    return { rows: rows.map((r) => toInventoryRow(r, src.shopId)), total };
  }
  const where: Prisma.WarehouseInventoryWhereInput = { warehouseId: src.warehouseId!, variant: { deletedAt: null, ...searchWhere(q.q) } };
  if (q.filter === 'low') where.availableQty = { lte: prisma.warehouseInventory.fields.lowStockAt };
  if (q.filter === 'out') where.availableQty = 0;
  if (q.filter === 'unlisted') where.isListed = false;
  if (q.filter === 'listed') where.isListed = true;
  const orderBy: Prisma.WarehouseInventoryOrderByWithRelationInput =
    q.sort === 'stock'
      ? { availableQty: 'asc' }
      : q.sort === 'bin'
        ? { binLocation: { sort: 'asc', nulls: 'last' } }
        : q.sort === 'updated'
          ? { updatedAt: 'desc' }
          : { variant: { product: { name: 'asc' } } };
  const [rows, total] = await Promise.all([
    prisma.warehouseInventory.findMany({ where, include: variantInclude, orderBy: [orderBy, { id: 'asc' }], skip, take: q.pageSize }),
    prisma.warehouseInventory.count({ where }),
  ]);
  return { rows: rows.map((r) => toInventoryRow(r)), total };
}

export async function readInventoryRow(src: StockSource, variantId: string, db: Tx | typeof prisma = prisma): Promise<InventoryRowDTO | null> {
  if (src.sourceType === 'SHOP') {
    const r = await db.shopInventory.findUnique({ where: { shopId_variantId: { shopId: src.shopId!, variantId } }, include: variantInclude });
    return r ? toInventoryRow(r, src.shopId) : null;
  }
  const r = await db.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId: src.warehouseId!, variantId } }, include: variantInclude });
  return r ? toInventoryRow(r) : null;
}

/**
 * A shop may list global catalogue variants and variants of products it created itself – never another
 * shop's private products. Warehouses may stock any active catalogue variant.
 */
export async function assertListableVariant(src: StockSource, variantId: string, db: Tx | typeof prisma = prisma) {
  const v = await db.productVariant.findFirst({
    where: { id: variantId, deletedAt: null, isActive: true, product: { deletedAt: null } },
    select: { id: true, sku: true, mrpPaise: true, basePricePaise: true, product: { select: { createdByShopId: true, name: true } } },
  });
  if (!v) throw notFound('Product variant');
  const owner = v.product.createdByShopId;
  if (owner && !(src.sourceType === 'SHOP' && owner === src.shopId)) throw notFound('Product variant');
  return v;
}

export interface ListingInput {
  variantId: string;
  pricePaise: number;
  discountBps: number;
  availableQty: number;
  lowStockAt: number;
  isListed: boolean;
  binLocation?: string | null;
}

/**
 * Create or update a listing. A new listing starts at 0 and the initial quantity is booked as INWARD;
 * on update a changed availableQty is applied as an ADJUSTMENT. Price/discount/listing changes are audited.
 */
export async function upsertListing(src: StockSource, input: ListingInput, actorId: string, req?: Request, reason = 'Listing update') {
  const variant = await assertListableVariant(src, input.variantId);
  if (input.pricePaise > variant.mrpPaise) {
    throw unprocessable(`Selling price cannot be above the MRP (₹${variant.mrpPaise / 100})`, 'PRICE_ABOVE_MRP');
  }
  const result = await transaction(async (tx) => {
    const before = await readInventoryRow(src, input.variantId, tx);
    const created = !before;
    const fields = {
      pricePaise: input.pricePaise,
      discountBps: input.discountBps,
      lowStockAt: input.lowStockAt,
      isListed: input.isListed,
    };
    if (src.sourceType === 'SHOP') {
      if (created) await tx.shopInventory.create({ data: { shopId: src.shopId!, variantId: input.variantId, ...fields } });
      else await tx.shopInventory.update({ where: { shopId_variantId: { shopId: src.shopId!, variantId: input.variantId } }, data: fields });
    } else {
      const wh = { ...fields, ...(input.binLocation !== undefined ? { binLocation: input.binLocation || null } : {}) };
      if (created) await tx.warehouseInventory.create({ data: { warehouseId: src.warehouseId!, variantId: input.variantId, ...wh } });
      else await tx.warehouseInventory.update({ where: { warehouseId_variantId: { warehouseId: src.warehouseId!, variantId: input.variantId } }, data: wh });
    }
    const current = before?.availableQty ?? 0;
    const delta = input.availableQty - current;
    if (delta !== 0) {
      await adjustStock(
        tx,
        src,
        { variantId: input.variantId, delta, type: created ? 'INWARD' : 'ADJUSTMENT', reason: created ? 'Initial stock' : reason },
        actorId,
      );
    }
    const after = (await readInventoryRow(src, input.variantId, tx))!;
    const changed =
      created ||
      before!.pricePaise !== after.pricePaise ||
      before!.discountBps !== after.discountBps ||
      before!.isListed !== after.isListed ||
      before!.lowStockAt !== after.lowStockAt ||
      (before!.binLocation ?? null) !== (after.binLocation ?? null);
    if (changed) {
      await audit(
        {
          req,
          actorId,
          action: created ? 'LISTING_CREATED' : 'LISTING_UPDATED',
          entityType: src.sourceType === 'SHOP' ? 'ShopInventory' : 'WarehouseInventory',
          entityId: after.id,
          before: before
            ? { pricePaise: before.pricePaise, discountBps: before.discountBps, isListed: before.isListed, lowStockAt: before.lowStockAt, binLocation: before.binLocation }
            : null,
          after: { pricePaise: after.pricePaise, discountBps: after.discountBps, isListed: after.isListed, lowStockAt: after.lowStockAt, binLocation: after.binLocation, availableQty: after.availableQty },
        },
        tx,
      );
    }
    return { row: after, created };
  });
  maybeLowStockAlert(src, result.row);
  return result;
}

export interface AdjustInput {
  variantId: string;
  delta: number;
  type: InventoryTxnType;
  reason: string;
  expectedVersion?: number;
  batchId?: string;
}

/** Manual stock change with optimistic locking. */
export async function adjustListing(src: StockSource, input: AdjustInput, actorId: string, req?: Request) {
  const row = await transaction(async (tx) => {
    const before = await readInventoryRow(src, input.variantId, tx);
    if (!before) throw notFound('Inventory item');
    await adjustStock(tx, src, input, actorId);
    const after = (await readInventoryRow(src, input.variantId, tx))!;
    await audit(
      {
        req,
        actorId,
        action: `STOCK_${input.type}`,
        entityType: src.sourceType === 'SHOP' ? 'ShopInventory' : 'WarehouseInventory',
        entityId: after.id,
        before: { availableQty: before.availableQty, version: before.version },
        after: { availableQty: after.availableQty, delta: input.delta, reason: input.reason },
      },
      tx,
    );
    return after;
  });
  maybeLowStockAlert(src, row);
  return row;
}

export function maybeLowStockAlert(src: StockSource, row: InventoryRowDTO) {
  if (!row.isLow || !row.isListed) return;
  const room = src.sourceType === 'SHOP' ? `shop:${src.shopId}` : `warehouse:${src.warehouseId}`;
  emit(room, SOCKET_EVENTS.INVENTORY_LOW, { variantId: row.variantId, productName: row.productName, availableQty: row.availableQty });
}

export interface MovementQuery {
  page: number;
  pageSize: number;
  variantId?: string;
  type?: InventoryTxnType;
  from?: Date;
  to?: Date;
}

export function movementWhere(src: StockSource, q: Omit<MovementQuery, 'page' | 'pageSize'>): Prisma.InventoryTransactionWhereInput {
  const where: Prisma.InventoryTransactionWhereInput =
    src.sourceType === 'SHOP' ? { sourceType: 'SHOP', shopId: src.shopId! } : { sourceType: 'WAREHOUSE', warehouseId: src.warehouseId! };
  if (q.variantId) where.variantId = q.variantId;
  if (q.type) where.type = q.type;
  if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) };
  return where;
}

/** Ledger rows have no relations in the schema, so names are joined in memory. */
export async function decorateMovements(
  rows: Array<{ id: string; variantId: string; type: InventoryTxnType; quantity: number; balanceAfter: number; orderId: string | null; batchId: string | null; reason: string | null; actorId: string | null; createdAt: Date }>,
): Promise<MovementDTO[]> {
  const variantIds = [...new Set(rows.map((r) => r.variantId))];
  const actorIds = [...new Set(rows.map((r) => r.actorId).filter((a): a is string => !!a))];
  const [variants, actors] = await Promise.all([
    prisma.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, sku: true, label: true, product: { select: { name: true } } } }),
    prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true } }),
  ]);
  const vm = new Map(variants.map((v) => [v.id, v]));
  const am = new Map(actors.map((a) => [a.id, a.fullName]));
  return rows.map((r) => {
    const v = vm.get(r.variantId);
    return {
      id: r.id,
      variantId: r.variantId,
      productName: v?.product.name ?? '—',
      variantLabel: v?.label ?? '',
      sku: v?.sku ?? '',
      type: r.type,
      quantity: r.quantity,
      balanceAfter: r.balanceAfter,
      orderId: r.orderId,
      batchId: r.batchId,
      reason: r.reason,
      actorName: r.actorId ? (am.get(r.actorId) ?? null) : null,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

export async function listMovements(src: StockSource, q: MovementQuery): Promise<{ rows: MovementDTO[]; total: number }> {
  const where = movementWhere(src, q);
  const [rows, total] = await Promise.all([
    prisma.inventoryTransaction.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.inventoryTransaction.count({ where }),
  ]);
  return { rows: await decorateMovements(rows), total };
}

/** Apply a stock count: each difference becomes an ADJUSTMENT "Stock count" ledger row, all-or-nothing. */
export async function reconcileCounts(
  src: StockSource,
  counts: Array<{ variantId: string; countedQty: number }>,
  actorId: string,
  req?: Request,
) {
  const ids = counts.map((c) => c.variantId);
  if (new Set(ids).size !== ids.length) throw unprocessable('Each item may be counted only once', 'DUPLICATE_LINES');
  return transaction(async (tx) => {
    const rows =
      src.sourceType === 'SHOP'
        ? await tx.shopInventory.findMany({ where: { shopId: src.shopId!, variantId: { in: ids } }, select: { variantId: true, availableQty: true } })
        : await tx.warehouseInventory.findMany({ where: { warehouseId: src.warehouseId!, variantId: { in: ids } }, select: { variantId: true, availableQty: true } });
    const current = new Map(rows.map((r) => [r.variantId, r.availableQty]));
    const missing = ids.filter((id) => !current.has(id));
    if (missing.length) throw notFound('Inventory item');
    const lines = reconciliationDeltas(counts, current);
    for (const l of lines) {
      if (l.delta === 0) continue;
      try {
        await adjustStock(tx, src, { variantId: l.variantId, delta: l.delta, type: 'ADJUSTMENT', reason: 'Stock count' }, actorId);
      } catch (err) {
        throw conflict('Stock changed while you were counting (an order may have been placed). Refresh and count again.', 'STOCK_CHANGED', { variantId: l.variantId, cause: (err as Error).message });
      }
    }
    await audit(
      {
        req,
        actorId,
        action: 'STOCK_COUNT_RECONCILED',
        entityType: src.sourceType === 'SHOP' ? 'Shop' : 'Warehouse',
        entityId: (src.shopId ?? src.warehouseId)!,
        after: { lines: lines.filter((l) => l.delta !== 0) },
      },
      tx,
    );
    return { lines, adjusted: lines.filter((l) => l.delta !== 0).length };
  });
}
