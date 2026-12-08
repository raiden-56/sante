import { Router } from 'express';
import { z } from 'zod';
import { SHOP_CATEGORIES, catalogQuery, paginationQuery } from '@santhe/shared';
import { auth, optionalAuth, requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, paged, query } from '../../lib/http.js';
import { loadCatalogContext, pointFrom } from './catalog.context.js';
import {
  categoryTree,
  favouriteShops,
  homeFeed,
  listBrands,
  listProducts,
  listShops,
  productDetail,
  savedProducts,
  setFavourite,
  setSaved,
  shopDetail,
  suggest,
} from './catalog.service.js';

/**
 * Customer catalogue. Public (optionalAuth): signed-in users additionally get personal sections,
 * saved state and recently-viewed tracking. Offers are computed for the delivery point in ?lat&lng.
 * See docs/api/catalog.md.
 */
export const catalogRouter = Router();

const pointQuery = z.object({ lat: z.coerce.number().optional(), lng: z.coerce.number().optional() });
const shopsQuery = paginationQuery.extend({
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
  category: z.enum(SHOP_CATEGORIES).optional(),
});
const uuidParam = (name: string) => z.object({ [name]: z.string().uuid() });

type PointQ = z.infer<typeof pointQuery>;
type CatalogQ = z.infer<typeof catalogQuery>;
type ShopsQ = z.infer<typeof shopsQuery>;

// ── Saved products / favourite shops (signed in). Registered first so /me/* never hits public handlers. ──

catalogRouter.get('/me/saved-products', requireAuth, validate({ query: pointQuery }), async (req, res) => {
  const ctx = auth(req);
  const cctx = await loadCatalogContext(pointFrom(query<PointQ>(req)), ctx.userId);
  ok(res, await savedProducts(ctx.userId, cctx));
});
catalogRouter.put('/me/saved-products/:productId', requireAuth, validate({ params: uuidParam('productId') }), async (req, res) => {
  ok(res, await setSaved(auth(req).userId, req.params.productId as string, true));
});
catalogRouter.delete('/me/saved-products/:productId', requireAuth, validate({ params: uuidParam('productId') }), async (req, res) => {
  ok(res, await setSaved(auth(req).userId, req.params.productId as string, false));
});
catalogRouter.get('/me/favourite-shops', requireAuth, validate({ query: pointQuery }), async (req, res) => {
  const ctx = auth(req);
  const cctx = await loadCatalogContext(pointFrom(query<PointQ>(req)), ctx.userId);
  ok(res, await favouriteShops(ctx.userId, cctx));
});
catalogRouter.put('/me/favourite-shops/:shopId', requireAuth, validate({ params: uuidParam('shopId') }), async (req, res) => {
  ok(res, await setFavourite(auth(req).userId, req.params.shopId as string, true));
});
catalogRouter.delete('/me/favourite-shops/:shopId', requireAuth, validate({ params: uuidParam('shopId') }), async (req, res) => {
  ok(res, await setFavourite(auth(req).userId, req.params.shopId as string, false));
});

// ── Public catalogue ──

catalogRouter.use(optionalAuth);

catalogRouter.get('/home', validate({ query: pointQuery }), async (req, res) => {
  const cctx = await loadCatalogContext(pointFrom(query<PointQ>(req)), req.auth?.userId ?? null);
  ok(res, await homeFeed(cctx));
});

catalogRouter.get('/categories', async (_req, res) => {
  ok(res, await categoryTree(true));
});

catalogRouter.get('/brands', async (_req, res) => {
  ok(res, await listBrands());
});

catalogRouter.get('/products', validate({ query: catalogQuery }), async (req, res) => {
  const q = query<CatalogQ>(req);
  const cctx = await loadCatalogContext(pointFrom(q), req.auth?.userId ?? null, { scopeShopId: q.shopId });
  const { items, total } = await listProducts(q, cctx);
  paged(res, items, q.page, q.pageSize, total);
});

catalogRouter.get('/products/:slug', validate({ params: z.object({ slug: z.string().min(1).max(160) }), query: pointQuery }), async (req, res) => {
  const cctx = await loadCatalogContext(pointFrom(query<PointQ>(req)), req.auth?.userId ?? null);
  ok(res, await productDetail(req.params.slug as string, cctx));
});

catalogRouter.get('/search/suggest', validate({ query: z.object({ q: z.string().trim().min(1).max(60) }) }), async (req, res) => {
  ok(res, await suggest(query<{ q: string }>(req).q));
});

catalogRouter.get('/shops', validate({ query: shopsQuery }), async (req, res) => {
  const q = query<ShopsQ>(req);
  const cctx = await loadCatalogContext(pointFrom(q), req.auth?.userId ?? null);
  const { items, total } = await listShops(cctx, q);
  paged(res, items, q.page, q.pageSize, total);
});

catalogRouter.get(
  '/shops/:id',
  validate({ params: uuidParam('id'), query: pointQuery.extend({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(60).default(24) }) }),
  async (req, res) => {
    const q = query<PointQ & { page: number; pageSize: number }>(req);
    const shopId = req.params.id as string;
    const cctx = await loadCatalogContext(pointFrom(q), req.auth?.userId ?? null, { scopeShopId: shopId });
    ok(res, await shopDetail(shopId, cctx, q.page, q.pageSize));
  },
);
