import type { FulfilmentSourceType, InventoryTxnType } from '@prisma/client';
import type { Tx } from '../../lib/prisma.js';
import { conflict, notFound } from '../../lib/errors.js';

/**
 * Transaction-safe stock operations for both shop and warehouse inventory.
 *
 * Every mutation is a single conditional UPDATE so PostgreSQL row locks serialise competing
 * writers: when two checkouts race for the last unit, one UPDATE matches (availableQty >= q)
 * and the other matches zero rows and fails – no oversell, no double deduction.
 * Each mutation also appends an InventoryTransaction ledger row in the same transaction.
 */

export interface StockSource {
  sourceType: FulfilmentSourceType;
  shopId?: string | null;
  warehouseId?: string | null;
}

export interface StockLine {
  variantId: string;
  quantity: number;
}

function sourceWhere(src: StockSource) {
  return src.sourceType === 'SHOP' ? { shopId: src.shopId! } : { warehouseId: src.warehouseId! };
}

async function ledger(
  tx: Tx,
  src: StockSource,
  variantId: string,
  type: InventoryTxnType,
  quantity: number,
  balanceAfter: number,
  extra: { orderId?: string; reason?: string; actorId?: string | null; batchId?: string },
) {
  await tx.inventoryTransaction.create({
    data: {
      sourceType: src.sourceType,
      shopId: src.sourceType === 'SHOP' ? src.shopId : null,
      warehouseId: src.sourceType === 'WAREHOUSE' ? src.warehouseId : null,
      variantId,
      type,
      quantity,
      balanceAfter,
      orderId: extra.orderId,
      reason: extra.reason,
      actorId: extra.actorId ?? null,
      batchId: extra.batchId,
    },
  });
}

/** Generic conditional update on either inventory table. Returns the number of rows changed. */
async function conditionalUpdate(
  tx: Tx,
  src: StockSource,
  variantId: string,
  where: Record<string, unknown>,
  data: Record<string, unknown>,
): Promise<number> {
  const key = { ...sourceWhere(src), variantId, ...where };
  const result =
    src.sourceType === 'SHOP'
      ? await tx.shopInventory.updateMany({ where: key, data: { ...data, version: { increment: 1 } } })
      : await tx.warehouseInventory.updateMany({ where: key, data: { ...data, version: { increment: 1 } } });
  return result.count;
}

async function readRow(tx: Tx, src: StockSource, variantId: string) {
  return src.sourceType === 'SHOP'
    ? tx.shopInventory.findUnique({ where: { shopId_variantId: { shopId: src.shopId!, variantId } } })
    : tx.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId: src.warehouseId!, variantId } } });
}

/** Move quantity from available → reserved for every line, or throw and roll back the whole transaction. */
export async function reserveStock(tx: Tx, src: StockSource, lines: StockLine[], orderId: string, actorId?: string | null) {
  // Lock rows in a consistent order (by variantId) to avoid deadlocks between concurrent checkouts.
  const sorted = [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
  const failed: string[] = [];
  for (const line of sorted) {
    const changed = await conditionalUpdate(
      tx,
      src,
      line.variantId,
      { availableQty: { gte: line.quantity }, isListed: true },
      { availableQty: { decrement: line.quantity }, reservedQty: { increment: line.quantity } },
    );
    if (changed === 0) {
      failed.push(line.variantId);
      continue;
    }
    const row = await readRow(tx, src, line.variantId);
    await ledger(tx, src, line.variantId, 'RESERVE', -line.quantity, row!.availableQty, { orderId, actorId });
  }
  if (failed.length > 0) {
    throw conflict('Some items just went out of stock', 'OUT_OF_STOCK', { variantIds: failed });
  }
}

/** reserved → available. Used on cancellation/rejection. Guarded so it can never run twice for one order. */
export async function releaseStock(tx: Tx, src: StockSource, lines: StockLine[], orderId: string, actorId?: string | null, reason?: string) {
  for (const line of lines) {
    const changed = await conditionalUpdate(
      tx,
      src,
      line.variantId,
      { reservedQty: { gte: line.quantity } },
      { availableQty: { increment: line.quantity }, reservedQty: { decrement: line.quantity } },
    );
    if (changed === 0) throw conflict('Inventory reservation mismatch – contact support', 'RESERVATION_MISMATCH', { variantId: line.variantId });
    const row = await readRow(tx, src, line.variantId);
    await ledger(tx, src, line.variantId, 'RELEASE', line.quantity, row!.availableQty, { orderId, actorId, reason });
  }
}

/** reserved → gone (sold). Used when an order is delivered. */
export async function commitStock(tx: Tx, src: StockSource, lines: StockLine[], orderId: string, actorId?: string | null) {
  for (const line of lines) {
    const changed = await conditionalUpdate(tx, src, line.variantId, { reservedQty: { gte: line.quantity } }, { reservedQty: { decrement: line.quantity } });
    if (changed === 0) throw conflict('Inventory reservation mismatch – contact support', 'RESERVATION_MISMATCH', { variantId: line.variantId });
    const row = await readRow(tx, src, line.variantId);
    await ledger(tx, src, line.variantId, 'COMMIT', 0, row!.availableQty, { orderId, actorId });
  }
}

/**
 * Manual stock change (inward, damage, expiry, correction). Optional optimistic lock via expectedVersion
 * so two staff editing the same SKU cannot silently overwrite each other.
 */
export async function adjustStock(
  tx: Tx,
  src: StockSource,
  input: { variantId: string; delta: number; type: InventoryTxnType; reason: string; expectedVersion?: number; batchId?: string },
  actorId: string,
) {
  const where: Record<string, unknown> = {};
  if (input.delta < 0) where.availableQty = { gte: -input.delta };
  if (input.expectedVersion !== undefined) where.version = input.expectedVersion;

  const data: Record<string, unknown> = { availableQty: { increment: input.delta } };
  if (input.type === 'DAMAGED' && src.sourceType === 'WAREHOUSE') data.damagedQty = { increment: Math.abs(input.delta) };

  const changed = await conditionalUpdate(tx, src, input.variantId, where, data);
  if (changed === 0) {
    const row = await readRow(tx, src, input.variantId);
    if (!row) throw notFound('Inventory item');
    if (input.expectedVersion !== undefined && row.version !== input.expectedVersion) {
      throw conflict('This item was updated by someone else. Refresh and try again.', 'STALE_VERSION');
    }
    throw conflict(`Only ${row.availableQty} units available`, 'INSUFFICIENT_STOCK');
  }
  const row = await readRow(tx, src, input.variantId);
  await ledger(tx, src, input.variantId, input.type, input.delta, row!.availableQty, { reason: input.reason, actorId, batchId: input.batchId });
  return row!;
}

export function isLowStock(row: { availableQty: number; lowStockAt: number }) {
  return row.availableQty <= row.lowStockAt;
}
