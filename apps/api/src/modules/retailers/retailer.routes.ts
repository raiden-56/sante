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
  productSchema,
  shopRegistrationSchema,
  shopSettingsSchema,
  stockAdjustSchema,
  type OrderStatus,
} from '@santhe/shared';
import { assertShopAccess, auth, requireAuth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, paged, query } from '../../lib/http.js';
import { AppError, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { stringifyCsv } from '../../lib/csv.js';
import type { StockSource } from '../inventory/stock.service.js';
import { adjustListing, listInventory, listMovements, reconcileCounts, upsertListing } from './listing.service.js';
import {
  catalogSearch,
  createOwnProduct,
  deleteOwnProduct,
  getOwnProduct,
  importInventoryCsv,
  inventoryExportRows,
  listOwnProducts,
  updateOwnProduct,
} from './product.service.js';
import {
  createQr,
  getShop,
  listPayments,
  listQrs,
  listSettlements,
  listShopOrders,
  myApplications,
  myShops,
  orderCounts,
  registerShop,
  salesReportRows,
  shopDashboard,
  shopEarnings,
  updateQr,
  updateShopSettings,
} from './retailer.service.js';
import { reportRange } from './report.utils.js';

/**
 * Retailer platform, mounted at /retailer.
 * Every /shops/:shopId/** route checks ownership (404 for shops that are not the caller's).
 */
export const retailerRouter = Router();
retailerRouter.use(requireAuth);

const P = PERMISSIONS;
const uuid = z.string().uuid();
const isUuid = (v: unknown) => uuid.safeParse(v).success;

/** Ownership guard: another retailer's shop is indistinguishable from a non-existent one. */
async function shopAccess(req: Request, _res: Response, next: NextFunction) {
  const shopId = req.params.shopId;
  if (!isUuid(shopId)) return next(notFound('Shop'));
  try {
    assertShopAccess(auth(req), shopId as string);
  } catch (err) {
    if (err instanceof AppError && err.status === 403) return next(notFound('Shop'));
    return next(err);
  }
  const exists = await prisma.shop.findFirst({ where: { id: shopId as string, deletedAt: null }, select: { id: true } });
  if (!exists) return next(notFound('Shop'));
  next();
}

retailerRouter.use('/shops/:shopId', shopAccess);

const sid = (req: Request) => req.params.shopId as string;
const shopSrc = (req: Request): StockSource => ({ sourceType: 'SHOP', shopId: sid(req) });

function sendCsv(res: Response, filename: string, csv: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
}

// ───────── Registration (any signed-in user) ─────────

retailerRouter.post('/register', validate({ body: shopRegistrationSchema }), async (req, res) => {
  const shop = await registerShop(auth(req), req.body, req);
  ok(res, { id: shop.id, code: shop.code, status: shop.status }, 201);
});

retailerRouter.get('/application', async (req, res) => {
  ok(res, await myApplications(auth(req)));
});

/** Edit and resubmit a pending or rejected application. */
retailerRouter.put('/application/:applicationId', validate({ params: z.object({ applicationId: uuid }), body: shopRegistrationSchema }), async (req, res) => {
  const shop = await registerShop(auth(req), req.body, req, req.params.applicationId as string);
  ok(res, { id: shop.id, code: shop.code, status: shop.status });
});

// ───────── Shops & settings ─────────

retailerRouter.get('/shops', requirePermission(P.SHOP_MANAGE_OWN), async (req, res) => {
  ok(res, await myShops(auth(req)));
});

retailerRouter.get('/shops/:shopId', requirePermission(P.SHOP_MANAGE_OWN), async (req, res) => {
  ok(res, await getShop(sid(req)));
});

retailerRouter.patch('/shops/:shopId', requirePermission(P.SHOP_MANAGE_OWN), validate({ body: shopSettingsSchema }), async (req, res) => {
  ok(res, await updateShopSettings(auth(req), sid(req), req.body, req));
});

retailerRouter.get('/shops/:shopId/dashboard', requirePermission(P.SHOP_REPORTS_OWN, P.SHOP_MANAGE_OWN), async (req, res) => {
  ok(res, await shopDashboard(sid(req)));
});

// ───────── Catalogue, inventory & products ─────────

retailerRouter.get('/shops/:shopId/catalog-search', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ query: paginationQuery }), async (req, res) => {
  const q = query<z.infer<typeof paginationQuery>>(req);
  const r = await catalogSearch(sid(req), q.q, q.page, q.pageSize);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

const inventoryQuery = paginationQuery.extend({
  filter: z.enum(['low', 'out', 'unlisted', 'listed']).optional(),
  sort: z.enum(['name', 'stock', 'updated']).optional(),
});

retailerRouter.get('/shops/:shopId/inventory', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ query: inventoryQuery }), async (req, res) => {
  const q = query<z.infer<typeof inventoryQuery>>(req);
  const r = await listInventory(shopSrc(req), q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

retailerRouter.put('/shops/:shopId/inventory', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ body: listingSchema }), async (req, res) => {
  const { binLocation: _ignored, ...input } = req.body as z.infer<typeof listingSchema>;
  const r = await upsertListing(shopSrc(req), input, auth(req).userId, req);
  ok(res, r.row, r.created ? 201 : 200);
});

retailerRouter.post('/shops/:shopId/inventory/adjust', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ body: stockAdjustSchema }), async (req, res) => {
  ok(res, await adjustListing(shopSrc(req), req.body, auth(req).userId, req));
});

const movementQuery = paginationQuery.extend({
  variantId: uuid.optional(),
  type: z.enum(['INWARD', 'OUTWARD', 'RESERVE', 'RELEASE', 'COMMIT', 'ADJUSTMENT', 'DAMAGED', 'EXPIRED', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

retailerRouter.get('/shops/:shopId/inventory/movements', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ query: movementQuery }), async (req, res) => {
  const q = query<z.infer<typeof movementQuery>>(req);
  const r = await listMovements(shopSrc(req), q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

retailerRouter.get('/shops/:shopId/inventory/export.csv', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), async (req, res) => {
  const rows = await inventoryExportRows(sid(req));
  const csv = stringifyCsv(rows, [
    { key: 'sku' },
    { key: 'product' },
    { key: 'variant' },
    { key: 'barcode' },
    { key: 'mrp' },
    { key: 'price' },
    { key: 'discount_pct' },
    { key: 'stock' },
    { key: 'reserved' },
    { key: 'low_stock_at' },
    { key: 'listed' },
  ]);
  sendCsv(res, `inventory-${new Date().toISOString().slice(0, 10)}.csv`, csv);
});

retailerRouter.post(
  '/shops/:shopId/inventory/import',
  requirePermission(P.SHOP_INVENTORY_MANAGE_OWN),
  validate({ body: z.object({ csv: z.string().min(1, 'The file is empty').max(2_000_000, 'The file is too large (max 2 MB)') }) }),
  async (req, res) => {
    ok(res, await importInventoryCsv(sid(req), auth(req).userId, req.body.csv, req));
  },
);

const reconcileSchema = z.object({
  counts: z.array(z.object({ variantId: uuid, countedQty: z.number().int().min(0).max(1_000_000) })).min(1).max(2000),
});

retailerRouter.post('/shops/:shopId/inventory/reconcile', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ body: reconcileSchema }), async (req, res) => {
  ok(res, await reconcileCounts(shopSrc(req), req.body.counts, auth(req).userId, req));
});

retailerRouter.get('/shops/:shopId/products', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ query: paginationQuery }), async (req, res) => {
  const q = query<z.infer<typeof paginationQuery>>(req);
  const r = await listOwnProducts(sid(req), q.q, q.page, q.pageSize);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

retailerRouter.post('/shops/:shopId/products', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ body: productSchema }), async (req, res) => {
  ok(res, await createOwnProduct(sid(req), auth(req).userId, req.body, req), 201);
});

const productParams = z.object({ shopId: uuid, productId: uuid });

retailerRouter.get('/shops/:shopId/products/:productId', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ params: productParams }), async (req, res) => {
  ok(res, await getOwnProduct(sid(req), req.params.productId as string));
});

retailerRouter.put(
  '/shops/:shopId/products/:productId',
  requirePermission(P.SHOP_INVENTORY_MANAGE_OWN),
  validate({ params: productParams, body: productSchema }),
  async (req, res) => {
    ok(res, await updateOwnProduct(sid(req), auth(req).userId, req.params.productId as string, req.body, req));
  },
);

retailerRouter.delete('/shops/:shopId/products/:productId', requirePermission(P.SHOP_INVENTORY_MANAGE_OWN), validate({ params: productParams }), async (req, res) => {
  await deleteOwnProduct(sid(req), auth(req).userId, req.params.productId as string, req);
  ok(res, { deleted: true });
});

// ───────── Orders (actions use /orders/:id/*) ─────────

const shopOrderQuery = orderListQuery.extend({
  /** Comma-separated statuses for board tabs, e.g. ACCEPTED,PREPARING. */
  statuses: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined))
    .pipe(z.array(z.enum(ORDER_STATUSES)).optional()),
});

retailerRouter.get('/shops/:shopId/orders', requirePermission(P.SHOP_ORDER_MANAGE_OWN), validate({ query: shopOrderQuery }), async (req, res) => {
  const q = query<z.infer<typeof shopOrderQuery>>(req);
  const r = await listShopOrders(sid(req), { ...q, statuses: q.statuses as OrderStatus[] | undefined });
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

retailerRouter.get('/shops/:shopId/orders/counts', requirePermission(P.SHOP_ORDER_MANAGE_OWN), async (req, res) => {
  ok(res, await orderCounts({ shopId: sid(req) }));
});

// ───────── Merchant QR ─────────

retailerRouter.get('/shops/:shopId/qrs', requirePermission(P.MERCHANT_QR_MANAGE_OWN), async (req, res) => {
  ok(res, await listQrs({ ownerType: 'SHOP', shopId: sid(req) }));
});

retailerRouter.post('/shops/:shopId/qrs', requirePermission(P.MERCHANT_QR_MANAGE_OWN), validate({ body: merchantQrSchema }), async (req, res) => {
  const shop = await prisma.shop.findUniqueOrThrow({ where: { id: sid(req) }, select: { name: true } });
  const { ownershipDeclaration: _declared, ...input } = req.body as z.infer<typeof merchantQrSchema>;
  ok(res, await createQr(auth(req), { ownerType: 'SHOP', shopId: sid(req) }, input, shop.name, req), 201);
});

const qrParams = z.object({ shopId: uuid, qrId: uuid });

retailerRouter.patch(
  '/shops/:shopId/qrs/:qrId',
  requirePermission(P.MERCHANT_QR_MANAGE_OWN),
  validate({ params: qrParams, body: z.object({ isActive: z.boolean() }) }),
  async (req, res) => {
    ok(res, await updateQr(auth(req), { ownerType: 'SHOP', shopId: sid(req) }, req.params.qrId as string, { isActive: req.body.isActive }, req));
  },
);

retailerRouter.delete('/shops/:shopId/qrs/:qrId', requirePermission(P.MERCHANT_QR_MANAGE_OWN), validate({ params: qrParams }), async (req, res) => {
  ok(res, await updateQr(auth(req), { ownerType: 'SHOP', shopId: sid(req) }, req.params.qrId as string, { delete: true }, req));
});

// ───────── Payments ─────────

const paymentQuery = paginationQuery.extend({ status: z.enum(PAYMENT_STATUSES).optional() });

retailerRouter.get('/shops/:shopId/payments', requirePermission(P.SHOP_ORDER_MANAGE_OWN), validate({ query: paymentQuery }), async (req, res) => {
  const q = query<z.infer<typeof paymentQuery>>(req);
  const r = await listPayments({ shopId: sid(req) }, q);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

// ───────── Earnings, settlements & reports ─────────

retailerRouter.get('/shops/:shopId/settlements', requirePermission(P.SHOP_REPORTS_OWN), validate({ query: paginationQuery }), async (req, res) => {
  const q = query<z.infer<typeof paginationQuery>>(req);
  const r = await listSettlements(sid(req), q.page, q.pageSize);
  paged(res, r.rows, q.page, q.pageSize, r.total);
});

const rangeQuery = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() });

retailerRouter.get('/shops/:shopId/earnings', requirePermission(P.SHOP_REPORTS_OWN), validate({ query: rangeQuery }), async (req, res) => {
  const q = query<z.infer<typeof rangeQuery>>(req);
  const { from, to } = reportRange(q.from, q.to, 30, 366);
  ok(res, await shopEarnings(sid(req), from, to));
});

retailerRouter.get('/shops/:shopId/reports/sales.csv', requirePermission(P.SHOP_REPORTS_OWN), validate({ query: rangeQuery }), async (req, res) => {
  const q = query<z.infer<typeof rangeQuery>>(req);
  const { from, to } = reportRange(q.from, q.to, 30, 366);
  const rows = await salesReportRows({ shopId: sid(req) }, from, to);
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
    { key: 'commission' },
    { key: 'shop_net' },
  ]);
  sendCsv(res, `sales-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.csv`, csv);
});
