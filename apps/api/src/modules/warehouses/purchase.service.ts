import type { Request } from 'express';
import type { Prisma, PurchaseOrderStatus, TransferStatus } from '@prisma/client';
import { prisma, tx as transaction } from '../../lib/prisma.js';
import { audit } from '../../lib/audit.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { isAdmin, type AuthContext } from '../../middleware/auth.js';
import { adjustStock } from '../inventory/stock.service.js';
import { notify } from '../notifications/notify.js';
import { istDateKey } from '../retailers/report.utils.js';
import { canChangePoStatus, mergeLines, poTotal, readPoItems } from './warehouse.calc.js';
import { whSrc } from './warehouse.service.js';

// ───────────────────────────── Suppliers (global) ─────────────────────────────

export interface SupplierInput {
  name: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  address?: string | null;
}

export async function listSuppliers(q: { page: number; pageSize: number; q?: string; includeInactive?: boolean }) {
  const where: Prisma.SupplierWhereInput = {
    deletedAt: null,
    ...(q.includeInactive ? {} : { isActive: true }),
    ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { contactName: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.supplier.findMany({ where, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { _count: { select: { purchaseOrders: true } } } }),
    prisma.supplier.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      name: s.name,
      contactName: s.contactName,
      phone: s.phone,
      email: s.email,
      gstin: s.gstin,
      address: s.address,
      isActive: s.isActive,
      purchaseOrders: s._count.purchaseOrders,
      createdAt: s.createdAt.toISOString(),
    })),
    total,
  };
}

const supplierData = (i: SupplierInput) => ({
  name: i.name,
  contactName: i.contactName ?? null,
  phone: i.phone ?? null,
  email: i.email ?? null,
  gstin: i.gstin ? i.gstin.toUpperCase() : null,
  address: i.address ?? null,
});

export async function createSupplier(ctx: AuthContext, input: SupplierInput, req?: Request) {
  return transaction(async (tx) => {
    const dup = await tx.supplier.findFirst({ where: { deletedAt: null, name: { equals: input.name, mode: 'insensitive' } }, select: { id: true } });
    if (dup) throw conflict('A supplier with this name already exists', 'DUPLICATE_SUPPLIER');
    const s = await tx.supplier.create({ data: supplierData(input) });
    await audit({ req, actorId: ctx.userId, action: 'SUPPLIER_CREATED', entityType: 'Supplier', entityId: s.id, after: supplierData(input) }, tx);
    return s;
  });
}

export async function updateSupplier(ctx: AuthContext, id: string, input: SupplierInput & { isActive?: boolean }, req?: Request) {
  return transaction(async (tx) => {
    const before = await tx.supplier.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw notFound('Supplier');
    const s = await tx.supplier.update({ where: { id }, data: { ...supplierData(input), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}) } });
    await audit({ req, actorId: ctx.userId, action: 'SUPPLIER_UPDATED', entityType: 'Supplier', entityId: id, before, after: s }, tx);
    return s;
  });
}

export async function deleteSupplier(ctx: AuthContext, id: string, req?: Request) {
  await transaction(async (tx) => {
    const before = await tx.supplier.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw notFound('Supplier');
    const open = await tx.purchaseOrder.count({ where: { supplierId: id, status: { in: ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED'] } } });
    if (open > 0) throw conflict('This supplier has open purchase orders. Receive or cancel them first.', 'SUPPLIER_IN_USE');
    await tx.supplier.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await audit({ req, actorId: ctx.userId, action: 'SUPPLIER_DELETED', entityType: 'Supplier', entityId: id, before: { name: before.name } }, tx);
  });
}

// ───────────────────────────── Purchase orders ─────────────────────────────

async function variantNames(ids: string[]) {
  const vs = await prisma.productVariant.findMany({ where: { id: { in: ids } }, select: { id: true, sku: true, barcode: true, label: true, product: { select: { name: true } } } });
  return new Map(vs.map((v) => [v.id, v]));
}

type PoRow = Prisma.PurchaseOrderGetPayload<{ include: { supplier: { select: { id: true; name: true } }; warehouse: { select: { code: true } } } }>;

async function toPoDTOs(rows: PoRow[]) {
  const names = await variantNames([...new Set(rows.flatMap((r) => readPoItems(r.items).map((i) => i.variantId)))]);
  const creators = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, fullName: true } });
  const cm = new Map(creators.map((c) => [c.id, c.fullName]));
  return rows.map((po) => {
    const items = readPoItems(po.items);
    return {
      id: po.id,
      poNumber: po.poNumber,
      status: po.status,
      supplier: po.supplier,
      totalPaise: po.totalPaise,
      expectedAt: po.expectedAt?.toISOString() ?? null,
      createdBy: cm.get(po.createdById) ?? null,
      createdAt: po.createdAt.toISOString(),
      updatedAt: po.updatedAt.toISOString(),
      orderedQty: items.reduce((s, i) => s + i.qty, 0),
      receivedQty: items.reduce((s, i) => s + i.receivedQty, 0),
      items: items.map((i) => {
        const v = names.get(i.variantId);
        return { ...i, sku: v?.sku ?? '', barcode: v?.barcode ?? null, productName: v?.product.name ?? '—', variantLabel: v?.label ?? '' };
      }),
    };
  });
}

const poInclude = { supplier: { select: { id: true, name: true } }, warehouse: { select: { code: true } } } as const;

export async function listPurchaseOrders(warehouseId: string, q: { page: number; pageSize: number; q?: string; status?: PurchaseOrderStatus; open?: boolean }) {
  const where: Prisma.PurchaseOrderWhereInput = { warehouseId };
  if (q.status) where.status = q.status;
  else if (q.open) where.status = { in: ['ORDERED', 'PARTIALLY_RECEIVED'] };
  if (q.q) where.OR = [{ poNumber: { contains: q.q.toUpperCase() } }, { supplier: { name: { contains: q.q, mode: 'insensitive' } } }];
  const [rows, total] = await Promise.all([
    prisma.purchaseOrder.findMany({ where, include: poInclude, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.purchaseOrder.count({ where }),
  ]);
  return { rows: await toPoDTOs(rows), total };
}

export async function getPurchaseOrder(warehouseId: string, poId: string) {
  const po = await prisma.purchaseOrder.findFirst({ where: { id: poId, warehouseId }, include: poInclude });
  if (!po) throw notFound('Purchase order');
  return (await toPoDTOs([po]))[0]!;
}

export async function createPurchaseOrder(
  ctx: AuthContext,
  warehouseId: string,
  input: { supplierId: string; expectedAt?: Date | null; items: Array<{ variantId: string; qty: number; costPaise: number }> },
  req?: Request,
) {
  const ids = input.items.map((i) => i.variantId);
  if (new Set(ids).size !== ids.length) throw unprocessable('Each product may appear only once on a purchase order', 'DUPLICATE_LINES');
  const id = await transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, deletedAt: null, isActive: true } });
    if (!supplier) throw notFound('Supplier');
    const variants = await tx.productVariant.findMany({ where: { id: { in: ids }, deletedAt: null, product: { deletedAt: null, createdByShopId: null } }, select: { id: true } });
    if (variants.length !== ids.length) throw notFound('Product variant');
    const wh = await tx.warehouse.findUniqueOrThrow({ where: { id: warehouseId }, select: { code: true } });
    const prefix = `PO-${wh.code.replace(/[^A-Z0-9]/gi, '')}-${istDateKey(new Date()).replace(/-/g, '').slice(2)}-`;
    const count = await tx.purchaseOrder.count({ where: { poNumber: { startsWith: prefix } } });
    let seq = count + 1;
    let poNumber = `${prefix}${String(seq).padStart(3, '0')}`;
    while (await tx.purchaseOrder.findUnique({ where: { poNumber }, select: { id: true } })) poNumber = `${prefix}${String(++seq).padStart(3, '0')}`;
    const items = input.items.map((i) => ({ variantId: i.variantId, qty: i.qty, costPaise: i.costPaise, receivedQty: 0 }));
    const po = await tx.purchaseOrder.create({
      data: {
        poNumber,
        warehouseId,
        supplierId: supplier.id,
        status: 'DRAFT',
        items: items as unknown as Prisma.InputJsonValue,
        totalPaise: poTotal(items),
        expectedAt: input.expectedAt ?? null,
        createdById: ctx.userId,
      },
    });
    await audit({ req, actorId: ctx.userId, action: 'PURCHASE_ORDER_CREATED', entityType: 'PurchaseOrder', entityId: po.id, after: { poNumber, supplierId: supplier.id, totalPaise: po.totalPaise, items } }, tx);
    return po.id;
  });
  return getPurchaseOrder(warehouseId, id);
}

export async function setPurchaseOrderStatus(ctx: AuthContext, warehouseId: string, poId: string, to: 'ORDERED' | 'CANCELLED', req?: Request) {
  await transaction(async (tx) => {
    const po = await tx.purchaseOrder.findFirst({ where: { id: poId, warehouseId } });
    if (!po) throw notFound('Purchase order');
    if (!canChangePoStatus(po.status, to)) throw conflict(`A ${po.status.toLowerCase().replace(/_/g, ' ')} purchase order cannot be marked ${to.toLowerCase()}`, 'INVALID_TRANSITION');
    const res = await tx.purchaseOrder.updateMany({ where: { id: poId, status: po.status }, data: { status: to } });
    if (res.count === 0) throw conflict('This purchase order was just updated. Refresh and try again.', 'CONCURRENT_UPDATE');
    await audit({ req, actorId: ctx.userId, action: `PURCHASE_ORDER_${to}`, entityType: 'PurchaseOrder', entityId: poId, before: { status: po.status }, after: { status: to } }, tx);
  });
  return getPurchaseOrder(warehouseId, poId);
}

// ───────────────────────────── Transfers ─────────────────────────────

type TransferRow = Prisma.StockTransferGetPayload<{ include: { fromWarehouse: { select: { id: true; code: true; name: true } }; toWarehouse: { select: { id: true; code: true; name: true } } } }>;
const transferInclude = { fromWarehouse: { select: { id: true, code: true, name: true } }, toWarehouse: { select: { id: true, code: true, name: true } } } as const;

function readTransferItems(json: unknown): Array<{ variantId: string; qty: number }> {
  return Array.isArray(json)
    ? json.filter((i): i is Record<string, unknown> => !!i && typeof i === 'object').map((i) => ({ variantId: String(i.variantId), qty: Number(i.qty) }))
    : [];
}

async function toTransferDTOs(rows: TransferRow[], perspective?: string) {
  const names = await variantNames([...new Set(rows.flatMap((r) => readTransferItems(r.items).map((i) => i.variantId)))]);
  const creators = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, fullName: true } });
  const cm = new Map(creators.map((c) => [c.id, c.fullName]));
  return rows.map((t) => ({
    id: t.id,
    status: t.status,
    direction: perspective ? (t.fromWarehouseId === perspective ? ('OUT' as const) : ('IN' as const)) : null,
    from: t.fromWarehouse,
    to: t.toWarehouse,
    createdBy: cm.get(t.createdById) ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    items: readTransferItems(t.items).map((i) => {
      const v = names.get(i.variantId);
      return { ...i, sku: v?.sku ?? '', productName: v?.product.name ?? '—', variantLabel: v?.label ?? '' };
    }),
  }));
}

export async function listTransfers(warehouseId: string, q: { page: number; pageSize: number; status?: TransferStatus; direction?: 'IN' | 'OUT' }) {
  const where: Prisma.StockTransferWhereInput =
    q.direction === 'IN' ? { toWarehouseId: warehouseId } : q.direction === 'OUT' ? { fromWarehouseId: warehouseId } : { OR: [{ fromWarehouseId: warehouseId }, { toWarehouseId: warehouseId }] };
  if (q.status) where.status = q.status;
  const [rows, total] = await Promise.all([
    prisma.stockTransfer.findMany({ where, include: transferInclude, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.stockTransfer.count({ where }),
  ]);
  return { rows: await toTransferDTOs(rows, warehouseId), total };
}

/** Stock leaves the source immediately (TRANSFER_OUT) and is in transit until the destination receives it. */
export async function createTransfer(ctx: AuthContext, fromWarehouseId: string, input: { toWarehouseId: string; items: Array<{ variantId: string; qty: number }> }, req?: Request) {
  if (input.toWarehouseId === fromWarehouseId) throw unprocessable('Choose a different destination warehouse', 'SAME_WAREHOUSE');
  const items = mergeLines(input.items, (l) => l.qty);
  const created = await transaction(async (tx) => {
    const dest = await tx.warehouse.findFirst({ where: { id: input.toWarehouseId, deletedAt: null, isActive: true }, select: { id: true, code: true } });
    if (!dest) throw notFound('Destination warehouse');
    const t = await tx.stockTransfer.create({
      data: { fromWarehouseId, toWarehouseId: dest.id, status: 'IN_TRANSIT', items: items as unknown as Prisma.InputJsonValue, createdById: ctx.userId },
    });
    for (const i of [...items].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
      await adjustStock(tx, whSrc(fromWarehouseId), { variantId: i.variantId, delta: -i.qty, type: 'TRANSFER_OUT', reason: `Transfer to ${dest.code} (${t.id.slice(0, 8)})` }, ctx.userId);
    }
    await audit({ req, actorId: ctx.userId, action: 'STOCK_TRANSFER_CREATED', entityType: 'StockTransfer', entityId: t.id, after: { from: fromWarehouseId, to: dest.id, items } }, tx);
    return tx.stockTransfer.findUniqueOrThrow({ where: { id: t.id }, include: transferInclude });
  });
  const staff = await prisma.warehouseStaff.findMany({ where: { warehouseId: input.toWarehouseId, isActive: true }, select: { userId: true } });
  void notify(staff.map((s) => s.userId), 'LOW_STOCK', 'Stock transfer on the way', `${created.fromWarehouse.name} is sending ${items.length} item(s).`, { transferId: created.id, url: '/warehouse/transfers' });
  return (await toTransferDTOs([created], fromWarehouseId))[0]!;
}

async function loadTransfer(id: string) {
  const t = await prisma.stockTransfer.findUnique({ where: { id }, include: transferInclude });
  if (!t) throw notFound('Transfer');
  return t;
}

const canAccess = (ctx: AuthContext, warehouseId: string) => isAdmin(ctx) || ctx.warehouseIds.includes(warehouseId);

/** Destination staff confirm arrival: TRANSFER_IN into the destination (inventory rows are created if missing). */
export async function receiveTransfer(ctx: AuthContext, transferId: string, req?: Request) {
  const t = await loadTransfer(transferId);
  if (!canAccess(ctx, t.toWarehouseId)) throw notFound('Transfer');
  if (t.status !== 'IN_TRANSIT' && t.status !== 'REQUESTED') throw conflict(`Transfer is already ${t.status.toLowerCase().replace(/_/g, ' ')}`, 'TRANSFER_STATE');
  const items = readTransferItems(t.items);
  await transaction(async (tx) => {
    const res = await tx.stockTransfer.updateMany({ where: { id: t.id, status: t.status }, data: { status: 'RECEIVED' } });
    if (res.count === 0) throw conflict('This transfer was just updated. Refresh and try again.', 'CONCURRENT_UPDATE');
    for (const i of items) {
      const exists = await tx.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId: t.toWarehouseId, variantId: i.variantId } }, select: { id: true } });
      if (!exists) {
        const srcRow = await tx.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId: t.fromWarehouseId, variantId: i.variantId } } });
        const v = await tx.productVariant.findUniqueOrThrow({ where: { id: i.variantId }, select: { basePricePaise: true } });
        await tx.warehouseInventory.create({
          data: { warehouseId: t.toWarehouseId, variantId: i.variantId, pricePaise: srcRow?.pricePaise ?? v.basePricePaise, discountBps: srcRow?.discountBps ?? 0, lowStockAt: srcRow?.lowStockAt ?? 10, availableQty: 0, isListed: true },
        });
      }
      await adjustStock(tx, whSrc(t.toWarehouseId), { variantId: i.variantId, delta: i.qty, type: 'TRANSFER_IN', reason: `Transfer from ${t.fromWarehouse.code} (${t.id.slice(0, 8)})` }, ctx.userId);
    }
    await audit({ req, actorId: ctx.userId, action: 'STOCK_TRANSFER_RECEIVED', entityType: 'StockTransfer', entityId: t.id, before: { status: t.status }, after: { status: 'RECEIVED' } }, tx);
  });
  return (await toTransferDTOs([await loadTransfer(transferId)], t.toWarehouseId))[0]!;
}

/** Source staff cancel an un-received transfer; the stock is booked back into the source. */
export async function cancelTransfer(ctx: AuthContext, transferId: string, req?: Request) {
  const t = await loadTransfer(transferId);
  if (!canAccess(ctx, t.fromWarehouseId)) throw notFound('Transfer');
  if (t.status !== 'IN_TRANSIT' && t.status !== 'REQUESTED') throw conflict(`Transfer is already ${t.status.toLowerCase().replace(/_/g, ' ')}`, 'TRANSFER_STATE');
  const items = readTransferItems(t.items);
  await transaction(async (tx) => {
    const res = await tx.stockTransfer.updateMany({ where: { id: t.id, status: t.status }, data: { status: 'CANCELLED' } });
    if (res.count === 0) throw conflict('This transfer was just updated. Refresh and try again.', 'CONCURRENT_UPDATE');
    if (t.status === 'IN_TRANSIT') {
      for (const i of items) {
        await adjustStock(tx, whSrc(t.fromWarehouseId), { variantId: i.variantId, delta: i.qty, type: 'TRANSFER_IN', reason: `Transfer ${t.id.slice(0, 8)} cancelled – stock returned` }, ctx.userId);
      }
    }
    await audit({ req, actorId: ctx.userId, action: 'STOCK_TRANSFER_CANCELLED', entityType: 'StockTransfer', entityId: t.id, before: { status: t.status }, after: { status: 'CANCELLED' } }, tx);
  });
  return (await toTransferDTOs([await loadTransfer(transferId)], t.fromWarehouseId))[0]!;
}

/** Other active warehouses (transfer destinations). */
export async function transferDestinations(warehouseId: string) {
  return prisma.warehouse.findMany({ where: { id: { not: warehouseId }, deletedAt: null, isActive: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
}
