import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  PERMISSIONS,
  listingSchema,
  merchantQrSchema,
  orderListQuery,
  paginationQuery,
  purchaseOrderSchema,
  stockAdjustSchema,
  stockInwardSchema,
  stockTransferSchema,
  supplierSchema,
  type OrderStatus,
} from '@santhe/shared';
import { assertWarehouseAccess, auth, requireAuth, requirePermission, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, paged, query } from '../../lib/http.js';
import { AppError, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { stringifyCsv } from '../../lib/csv.js';
import { adjustListing, listInventory, listMovements, reconcileCounts, upsertListing } from '../retailers/listing.service.js';
import { createQr, listPayments, listQrs, orderCounts, salesReportRows, updateQr } from '../retailers/retailer.service.js';
import { reportRange } from '../retailers/report.utils.js';
import {
  damagedList,
  dispatchBoard,
  expireBatch,
  listBatches,
  listStaff,
  listWarehouseOrders,
  lookupBarcode,
  markDamaged,
  movementReportRows,
  myWarehouses,
  pickQueue,
  receiveStock,
  searchCatalog,
  stockReportRows,
  warehouseDashboard,
  whSrc,
} from './warehouse.service.js';
import {
  cancelTransfer,
  createPurchaseOrder,
  createSupplier,
  createTransfer,
  deleteSupplier,
  getPurchaseOrder,
  listPurchaseOrders,
  listSuppliers,
  listTransfers,
  receiveTransfer,
  setPurchaseOrderStatus,
  transferDestinations,
  updateSupplier,
} from './purchase.service.js';

/**
 * Warehouse (dark store) operations, mounted at /warehouses.
 * Every /:warehouseId/** route checks the caller is active staff of that warehouse (404 otherwise).
 * WAREHOUSE_STAFF only hold WAREHOUSE_ORDER_MANAGE, which limits them to order/picking/dispatch endpoints.
 */
export const warehouseRouter = Router();
warehouseRouter.use(requireAuth);

const P = PERMISSIONS;
const uuid = z.string().uuid();
const wid = (req: Request) => req.params.warehouseId as string;

function sendCsv(res: Response, filename: string, csv: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
}

const anyWarehousePerm = requirePermission(P.WAREHOUSE_INVENTORY_MANAGE, P.WAREHOUSE_ORDER_MANAGE, P.WAREHOUSE_PURCHASE_MANAGE, P.WAREHOUSE_REPORTS);

// ───────── Routes without a warehouse id (registered first) ─────────

warehouseRouter.get('/mine', anyWarehousePerm, async (req, res) => {
  ok(res, await myWarehouses(auth(req)));
});

const supplierQuery = paginationQuery.extend({ includeInactive: z.coerce.boolean().optional() });

warehouseRouter.get('/suppliers', requirePermission(P.WAREHOUSE_PURCHASE_MANAGE), validate({ query: supplierQuery }), async (req, res) => {
  const q = query<z.infer<typeof supplierQuery>>(req);
  const r = await listSuppliers(q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

warehouseRouter.post('/suppliers', requirePermission(P.WAREHOUSE_PURCHASE_MANAGE), validate({ body: supplierSchema }), async (req, res) => {
  ok(res, await createSupplier(auth(req), req.body, req), 201);
});

const supplierParams = z.object({ supplierId: uuid });

warehouseRouter.put(
  '/suppliers/:supplierId',
  requirePermission(P.WAREHOUSE_PURCHASE_MANAGE),
  validate({ params: supplierParams, body: supplierSchema.extend({ isActive: z.boolean().optional() }) }),
  async (req, res) => {
    ok(res, await updateSupplier(auth(req), req.params.supplierId as string, req.body, req));
  },
);

warehouseRouter.delete('/suppliers/:supplierId', requirePermission(P.WAREHOUSE_PURCHASE_MANAGE), validate({ params: supplierParams }), async (req, res) => {
  await deleteSupplier(auth(req), req.params.supplierId as string, req);
  ok(res, { deleted: true });
});

const transferParams = z.object({ transferId: uuid });

warehouseRouter.post('/transfers/:transferId/receive', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ params: transferParams }), async (req, res) => {
  ok(res, await receiveTransfer(auth(req), req.params.transferId as string, req));
});

warehouseRouter.post('/transfers/:transferId/cancel', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ params: transferParams }), async (req, res) => {
  ok(res, await cancelTransfer(auth(req), req.params.transferId as string, req));
});

// ───────── Warehouse-scoped routes ─────────

async function warehouseAccess(req: Request, _res: Response, next: NextFunction) {
  const id = req.params.warehouseId;
  if (!uuid.safeParse(id).success) return next(notFound('Warehouse'));
  try {
    assertWarehouseAccess(auth(req), id as string);
  } catch (err) {
    if (err instanceof AppError && err.status === 403) return next(notFound('Warehouse'));
    return next(err);
  }
  const exists = await prisma.warehouse.findFirst({ where: { id: id as string, deletedAt: null }, select: { id: true } });
  if (!exists) return next(notFound('Warehouse'));
  next();
}

const scoped = Router({ mergeParams: true });
warehouseRouter.use('/:warehouseId', warehouseAccess, scoped);

scoped.get('/dashboard', requirePermission(P.WAREHOUSE_REPORTS, P.WAREHOUSE_INVENTORY_MANAGE), async (req, res) => {
  ok(res, await warehouseDashboard(wid(req)));
});

scoped.get('/staff', requirePermission(P.WAREHOUSE_REPORTS, P.WAREHOUSE_INVENTORY_MANAGE), async (req, res) => {
  ok(res, await listStaff(wid(req)));
});

// Inventory
const inventoryQuery = paginationQuery.extend({
  filter: z.enum(['low', 'out', 'unlisted', 'listed']).optional(),
  sort: z.enum(['name', 'stock', 'bin', 'updated']).optional(),
});

scoped.get('/inventory', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ query: inventoryQuery }), async (req, res) => {
  const q = query<z.infer<typeof inventoryQuery>>(req);
  const r = await listInventory(whSrc(wid(req)), q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

scoped.put('/inventory', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ body: listingSchema }), async (req, res) => {
  const r = await upsertListing(whSrc(wid(req)), req.body, auth(req).userId, req);
  ok(res, r.row, r.created ? 201 : 200);
});

scoped.post('/inventory/adjust', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ body: stockAdjustSchema }), async (req, res) => {
  ok(res, await adjustListing(whSrc(wid(req)), req.body, auth(req).userId, req));
});

const movementQuery = paginationQuery.extend({
  variantId: uuid.optional(),
  type: z.enum(['INWARD', 'OUTWARD', 'RESERVE', 'RELEASE', 'COMMIT', 'ADJUSTMENT', 'DAMAGED', 'EXPIRED', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

scoped.get('/inventory/movements', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ query: movementQuery }), async (req, res) => {
  const q = query<z.infer<typeof movementQuery>>(req);
  const r = await listMovements(whSrc(wid(req)), q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

const damagedSchema = z.object({ variantId: uuid, qty: z.number().int().positive().max(100_000), reason: z.string().trim().min(3).max(200) });

scoped.post('/inventory/damaged', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ body: damagedSchema }), async (req, res) => {
  ok(res, await markDamaged(wid(req), req.body, auth(req).userId, req));
});

scoped.get('/inventory/damaged', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ query: paginationQuery }), async (req, res) => {
  const q = query<z.infer<typeof paginationQuery>>(req);
  const r = await damagedList(wid(req), q.page, q.pageSize);
  res.json({ data: r.rows, byItem: r.byItem, meta: { page: q.page, pageSize: q.pageSize, total: r.total, totalPages: Math.max(1, Math.ceil(r.total / q.pageSize)) } });
});

const reconcileSchema = z.object({
  counts: z.array(z.object({ variantId: uuid, countedQty: z.number().int().min(0).max(1_000_000) })).min(1).max(2000),
});

scoped.post('/inventory/reconcile', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ body: reconcileSchema }), async (req, res) => {
  ok(res, await reconcileCounts(whSrc(wid(req)), req.body.counts, auth(req).userId, req));
});

scoped.get(
  '/lookup',
  requirePermission(P.WAREHOUSE_INVENTORY_MANAGE, P.WAREHOUSE_ORDER_MANAGE),
  validate({ query: z.object({ barcode: z.string().trim().min(1).max(60) }) }),
  async (req, res) => {
    ok(res, await lookupBarcode(wid(req), query<{ barcode: string }>(req).barcode));
  },
);

scoped.get(
  '/catalog-search',
  requirePermission(P.WAREHOUSE_INVENTORY_MANAGE, P.WAREHOUSE_PURCHASE_MANAGE),
  validate({ query: paginationQuery }),
  async (req, res) => {
    const q = query<z.infer<typeof paginationQuery>>(req);
    const r = await searchCatalog(wid(req), q.q, q.page, q.pageSize);
    paged(res, r.rows, q.page, q.pageSize, r.total);
  },
);

// Inward & batches
scoped.post('/inward', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ body: stockInwardSchema }), async (req, res) => {
  ok(res, await receiveStock(wid(req), req.body, auth(req).userId, req), 201);
});

const batchQuery = paginationQuery.extend({
  expiringWithinDays: z.coerce.number().int().min(0).max(3650).optional(),
  expired: z.coerce.boolean().optional(),
  includeEmpty: z.coerce.boolean().optional(),
});

scoped.get('/batches', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ query: batchQuery }), async (req, res) => {
  const q = query<z.infer<typeof batchQuery>>(req);
  const r = await listBatches(wid(req), q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

scoped.post('/batches/:batchId/expire', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ params: z.object({ warehouseId: uuid, batchId: uuid }) }), async (req, res) => {
  ok(res, await expireBatch(wid(req), req.params.batchId as string, auth(req).userId, req));
});

// Purchase orders
const poQuery = paginationQuery.extend({
  status: z.enum(['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED']).optional(),
  open: z.coerce.boolean().optional(),
});

scoped.get('/purchase-orders', requirePermission(P.WAREHOUSE_PURCHASE_MANAGE, P.WAREHOUSE_INVENTORY_MANAGE), validate({ query: poQuery }), async (req, res) => {
  const q = query<z.infer<typeof poQuery>>(req);
  const r = await listPurchaseOrders(wid(req), q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

scoped.post('/purchase-orders', requirePermission(P.WAREHOUSE_PURCHASE_MANAGE), validate({ body: purchaseOrderSchema }), async (req, res) => {
  ok(res, await createPurchaseOrder(auth(req), wid(req), req.body, req), 201);
});

const poParams = z.object({ warehouseId: uuid, poId: uuid });

scoped.get('/purchase-orders/:poId', requirePermission(P.WAREHOUSE_PURCHASE_MANAGE, P.WAREHOUSE_INVENTORY_MANAGE), validate({ params: poParams }), async (req, res) => {
  ok(res, await getPurchaseOrder(wid(req), req.params.poId as string));
});

scoped.patch(
  '/purchase-orders/:poId/status',
  requirePermission(P.WAREHOUSE_PURCHASE_MANAGE),
  validate({ params: poParams, body: z.object({ status: z.enum(['ORDERED', 'CANCELLED']) }) }),
  async (req, res) => {
    ok(res, await setPurchaseOrderStatus(auth(req), wid(req), req.params.poId as string, req.body.status, req));
  },
);

// Transfers
const transferQuery = paginationQuery.extend({
  status: z.enum(['REQUESTED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED']).optional(),
  direction: z.enum(['IN', 'OUT']).optional(),
});

scoped.get('/transfers', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ query: transferQuery }), async (req, res) => {
  const q = query<z.infer<typeof transferQuery>>(req);
  const r = await listTransfers(wid(req), q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

scoped.post('/transfers', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), validate({ body: stockTransferSchema }), async (req, res) => {
  ok(res, await createTransfer(auth(req), wid(req), req.body, req), 201);
});

scoped.get('/transfer-destinations', requirePermission(P.WAREHOUSE_INVENTORY_MANAGE), async (req, res) => {
  ok(res, await transferDestinations(wid(req)));
});

// Orders, picking & dispatch (staff allowed)
const whOrderQuery = orderListQuery.extend({
  statuses: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined))
    .pipe(z.array(z.enum(ORDER_STATUSES)).optional()),
});

scoped.get('/orders', requirePermission(P.WAREHOUSE_ORDER_MANAGE), validate({ query: whOrderQuery }), async (req, res) => {
  const q = query<z.infer<typeof whOrderQuery>>(req);
  const r = await listWarehouseOrders(wid(req), { ...q, statuses: q.statuses as OrderStatus[] | undefined });
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

scoped.get('/orders/counts', requirePermission(P.WAREHOUSE_ORDER_MANAGE), async (req, res) => {
  ok(res, await orderCounts({ warehouseId: wid(req) }));
});

scoped.get('/pick-queue', requirePermission(P.WAREHOUSE_ORDER_MANAGE), async (req, res) => {
  ok(res, await pickQueue(wid(req)));
});

scoped.get('/dispatch', requirePermission(P.WAREHOUSE_ORDER_MANAGE), async (req, res) => {
  ok(res, await dispatchBoard(wid(req)));
});

const paymentQuery = paginationQuery.extend({ status: z.enum(PAYMENT_STATUSES).optional() });

scoped.get('/payments', requirePermission(P.WAREHOUSE_ORDER_MANAGE), validate({ query: paymentQuery }), async (req, res) => {
  const q = query<z.infer<typeof paymentQuery>>(req);
  const r = await listPayments({ warehouseId: wid(req) }, q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

// Merchant QR (managers only)
const managerOnly = requireRole('WAREHOUSE_MANAGER', 'SUPER_ADMIN');

scoped.get('/qrs', managerOnly, async (req, res) => {
  ok(res, await listQrs({ ownerType: 'WAREHOUSE', warehouseId: wid(req) }));
});

scoped.post('/qrs', managerOnly, validate({ body: merchantQrSchema }), async (req, res) => {
  const wh = await prisma.warehouse.findUniqueOrThrow({ where: { id: wid(req) }, select: { name: true } });
  const { ownershipDeclaration: _declared, ...input } = req.body as z.infer<typeof merchantQrSchema>;
  ok(res, await createQr(auth(req), { ownerType: 'WAREHOUSE', warehouseId: wid(req) }, input, wh.name, req), 201);
});

const qrParams = z.object({ warehouseId: uuid, qrId: uuid });

scoped.patch('/qrs/:qrId', managerOnly, validate({ params: qrParams, body: z.object({ isActive: z.boolean() }) }), async (req, res) => {
  ok(res, await updateQr(auth(req), { ownerType: 'WAREHOUSE', warehouseId: wid(req) }, req.params.qrId as string, { isActive: req.body.isActive }, req));
});

scoped.delete('/qrs/:qrId', managerOnly, validate({ params: qrParams }), async (req, res) => {
  ok(res, await updateQr(auth(req), { ownerType: 'WAREHOUSE', warehouseId: wid(req) }, req.params.qrId as string, { delete: true }, req));
});

// Reports
const rangeQuery = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() });
const day = (d: Date) => d.toISOString().slice(0, 10);

scoped.get('/reports/stock.csv', requirePermission(P.WAREHOUSE_REPORTS), async (req, res) => {
  const rows = await stockReportRows(wid(req));
  const csv = stringifyCsv(rows, [
    { key: 'sku' },
    { key: 'product' },
    { key: 'variant' },
    { key: 'barcode' },
    { key: 'bin' },
    { key: 'available' },
    { key: 'reserved' },
    { key: 'damaged' },
    { key: 'low_stock_at' },
    { key: 'listed' },
    { key: 'mrp' },
    { key: 'selling_price' },
    { key: 'latest_batch_cost' },
    { key: 'stock_value' },
  ]);
  sendCsv(res, `stock-${day(new Date())}.csv`, csv);
});

scoped.get('/reports/movements.csv', requirePermission(P.WAREHOUSE_REPORTS), validate({ query: rangeQuery }), async (req, res) => {
  const q = query<z.infer<typeof rangeQuery>>(req);
  const { from, to } = reportRange(q.from, q.to, 7, 92);
  const rows = await movementReportRows(wid(req), from, to);
  const csv = stringifyCsv(rows, [
    { key: 'at' },
    { key: 'sku' },
    { key: 'product' },
    { key: 'variant' },
    { key: 'type' },
    { key: 'quantity' },
    { key: 'balance_after' },
    { key: 'order_id' },
    { key: 'batch_id' },
    { key: 'reason' },
    { key: 'by' },
  ]);
  sendCsv(res, `movements-${day(from)}-to-${day(to)}.csv`, csv);
});

scoped.get('/reports/orders.csv', requirePermission(P.WAREHOUSE_REPORTS), validate({ query: rangeQuery }), async (req, res) => {
  const q = query<z.infer<typeof rangeQuery>>(req);
  const { from, to } = reportRange(q.from, q.to, 30, 366);
  const rows = await salesReportRows({ warehouseId: wid(req) }, from, to);
  const csv = stringifyCsv(rows, [
    { key: 'order_number' },
    { key: 'placed_at' },
    { key: 'delivered_at' },
    { key: 'status' },
    { key: 'payment_type' },
    { key: 'payment_status' },
    { key: 'items' },
    { key: 'items_total' },
    { key: 'coupon_discount' },
    { key: 'delivery_fee' },
    { key: 'order_total' },
  ]);
  sendCsv(res, `orders-${day(from)}-to-${day(to)}.csv`, csv);
});
