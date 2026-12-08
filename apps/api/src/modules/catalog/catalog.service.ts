import type { Prisma } from '@prisma/client';
import type {
  BrandDTO,
  CategoryDTO,
  FulfilmentSourceType,
  OfferDTO,
  ProductDetailDTO,
  ReviewDTO,
  ShopCardDTO,
  ShopCategory,
} from '@santhe/shared';
import { prisma } from '../../lib/prisma.js';
import { notFound } from '../../lib/errors.js';
import { isWithinHours } from '../locations/zone.service.js';
import { inRangeIds, sourceKey, type CatalogContext } from './catalog.context.js';
import {
  bestOffer,
  buildOffer,
  cardMatches,
  filterOffers,
  rankOffers,
  relevanceScore,
  sortCards,
  tokenize,
  type CandidateCard,
  type CatalogCard,
  type CatalogSort,
  type OfferFilter,
  type StockRow,
} from './offer.ranking.js';

// ───────────────────────────── Product loading ─────────────────────────────

export const activeProductWhere: Prisma.ProductWhereInput = {
  status: 'ACTIVE',
  deletedAt: null,
  category: { isActive: true, deletedAt: null },
};

const productCardSelect = {
  id: true,
  slug: true,
  name: true,
  nameKn: true,
  images: true,
  tags: true,
  searchKeywords: true,
  rating: true,
  ratingCount: true,
  isLocalSpecial: true,
  createdAt: true,
  categoryId: true,
  category: { select: { slug: true } },
  brand: { select: { name: true, isLocal: true } },
  variants: {
    where: { isActive: true, deletedAt: null },
    orderBy: { basePricePaise: 'asc' as const },
    select: { id: true, label: true, mrpPaise: true, basePricePaise: true },
  },
} satisfies Prisma.ProductSelect;

export type CardProduct = Prisma.ProductGetPayload<{ select: typeof productCardSelect }>;

/** Listed stock rows for these variants at every source that can serve the context's point. One query per source type. */
export async function loadStock(ctx: CatalogContext, variantIds: string[]): Promise<StockRow[]> {
  if (variantIds.length === 0) return [];
  const shopIds = inRangeIds(ctx, 'SHOP');
  const whIds = inRangeIds(ctx, 'WAREHOUSE');
  const select = { variantId: true, pricePaise: true, discountBps: true, availableQty: true, isListed: true } as const;
  const [shopRows, whRows] = await Promise.all([
    shopIds.length
      ? prisma.shopInventory.findMany({ where: { variantId: { in: variantIds }, shopId: { in: shopIds }, isListed: true }, select: { ...select, shopId: true } })
      : Promise.resolve([]),
    whIds.length
      ? prisma.warehouseInventory.findMany({
          where: { variantId: { in: variantIds }, warehouseId: { in: whIds }, isListed: true },
          select: { ...select, warehouseId: true },
        })
      : Promise.resolve([]),
  ]);
  return [
    ...shopRows.map((r) => ({ ...r, sourceType: 'SHOP' as const, sourceId: r.shopId })),
    ...whRows.map((r) => ({ ...r, sourceType: 'WAREHOUSE' as const, sourceId: r.warehouseId })),
  ];
}

/** All in-range offers for one product's variants. */
export function offersFor(p: CardProduct, stockByVariant: Map<string, StockRow[]>, ctx: CatalogContext): OfferDTO[] {
  const offers: OfferDTO[] = [];
  for (const v of p.variants) {
    for (const row of stockByVariant.get(v.id) ?? []) {
      const o = buildOffer(row, ctx.sources.get(sourceKey(row.sourceType, row.sourceId)), v);
      if (o) offers.push(o);
    }
  }
  return offers;
}

function groupStock(rows: StockRow[]) {
  const m = new Map<string, StockRow[]>();
  for (const r of rows) {
    const list = m.get(r.variantId);
    if (list) list.push(r);
    else m.set(r.variantId, [r]);
  }
  return m;
}

export function toCard(p: CardProduct, offers: OfferDTO[], ctx: CatalogContext): CatalogCard {
  const cheapest = p.variants[0];
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    nameKn: p.nameKn,
    imageUrl: p.images[0] ?? null,
    categorySlug: p.category.slug,
    brandName: p.brand?.name ?? null,
    rating: Math.round(p.rating * 10) / 10,
    ratingCount: p.ratingCount,
    isLocalSpecial: p.isLocalSpecial || !!p.brand?.isLocal,
    offer: bestOffer(offers, ctx.strategy),
    listPrice: cheapest
      ? { variantId: cheapest.id, variantLabel: cheapest.label, mrpPaise: cheapest.mrpPaise, pricePaise: cheapest.basePricePaise }
      : null,
  };
}

/** Cards for already-loaded products: one inventory query batch for all of them. */
export async function cardsForProducts(
  products: CardProduct[],
  ctx: CatalogContext,
  offerFilter: OfferFilter = {},
): Promise<Array<{ product: CardProduct; card: CatalogCard }>> {
  const stock = groupStock(await loadStock(ctx, products.flatMap((p) => p.variants.map((v) => v.id))));
  return products.map((product) => ({ product, card: toCard(product, filterOffers(offersFor(product, stock, ctx), offerFilter), ctx) }));
}

/** Cards for product ids, preserving the given order. */
export async function cardsByIds(ids: string[], ctx: CatalogContext, offerFilter: OfferFilter = {}): Promise<CatalogCard[]> {
  if (ids.length === 0) return [];
  const products = await prisma.product.findMany({ where: { id: { in: ids }, ...activeProductWhere }, select: productCardSelect });
  const order = new Map(ids.map((id, i) => [id, i]));
  products.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return (await cardsForProducts(products, ctx, offerFilter)).map((c) => c.card);
}

// ───────────────────────────── Product listing / search ─────────────────────────────

export interface ListQuery {
  page: number;
  pageSize: number;
  q?: string;
  category?: string;
  brand?: string;
  shopId?: string;
  source?: FulfilmentSourceType;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  maxDistanceKm?: number;
  sort: CatalogSort;
  collection?: 'bestsellers' | 'trending' | 'local' | 'festival' | 'offers' | 'warehouse';
}

/** Upper bound of candidate products ranked in memory per request (most-rated first). */
export const MAX_CANDIDATES = 500;

export async function categoryAndDescendantIds(slug: string): Promise<string[] | null> {
  const all = await prisma.category.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, slug: true, parentId: true } });
  const root = all.find((c) => c.slug === slug);
  if (!root) return null;
  const ids = [root.id];
  for (let i = 0; i < ids.length; i++) for (const c of all) if (c.parentId === ids[i]) ids.push(c.id);
  return ids;
}

export function searchWhere(q: string | undefined): Prisma.ProductWhereInput[] {
  if (!q) return [];
  return tokenize(q).map((t) => ({
    OR: [
      { name: { contains: t, mode: 'insensitive' as const } },
      { nameKn: { contains: t, mode: 'insensitive' as const } },
      { searchKeywords: { contains: t, mode: 'insensitive' as const } },
      { tags: { has: t } },
      { brand: { name: { contains: t, mode: 'insensitive' as const } } },
    ],
  }));
}

/** Product ids ranked by units sold. `deliveredOnly` → bestsellers; otherwise any non-cancelled order (trending). */
export async function topSellingProductIds(days: number, limit: number, deliveredOnly: boolean): Promise<string[]> {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.orderItem.groupBy({
    by: ['variantId'],
    where: deliveredOnly
      ? { isUnavailable: false, order: { status: 'DELIVERED', deliveredAt: { gte: since } } }
      : { isUnavailable: false, order: { placedAt: { gte: since }, status: { notIn: ['CANCELLED', 'REJECTED'] } } },
    _sum: { quantity: true },
    orderBy: { _sum: { quantity: 'desc' } },
    take: limit * 3,
  });
  return productIdsFromVariantRanking(rows.map((r) => r.variantId), limit);
}

async function productIdsFromVariantRanking(variantIds: string[], limit: number): Promise<string[]> {
  if (variantIds.length === 0) return [];
  const variants = await prisma.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, productId: true } });
  const byId = new Map(variants.map((v) => [v.id, v.productId]));
  const out: string[] = [];
  for (const vid of variantIds) {
    const pid = byId.get(vid);
    if (pid && !out.includes(pid)) out.push(pid);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Paged product cards.
 *
 * Strategy (see docs/api/catalog.md → "Listing trade-offs"):
 *  - When neither filters nor sort depend on offers (sort newest/rating, no price/stock/distance/source filters,
 *    no free-text query, no ranked collection), the page is cut in SQL and offers are computed for that page only.
 *  - Otherwise up to MAX_CANDIDATES matching products are loaded (most-rated first), offers for all of them are
 *    computed in memory with one inventory query per source type, then filtered, sorted and sliced.
 */
export async function listProducts(q: ListQuery, ctx: CatalogContext): Promise<{ items: CatalogCard[]; total: number }> {
  const and: Prisma.ProductWhereInput[] = [activeProductWhere, ...searchWhere(q.q)];
  let externalRank: Map<string, number> | null = null;
  let sort = q.sort;
  let source = q.source;

  if (q.category) {
    const ids = await categoryAndDescendantIds(q.category);
    if (!ids) return { items: [], total: 0 };
    and.push({ categoryId: { in: ids } });
  }
  if (q.brand) and.push({ brand: { slug: q.brand, deletedAt: null } });
  if (q.shopId) and.push({ variants: { some: { isActive: true, shopInventory: { some: { shopId: q.shopId, isListed: true } } } } });

  switch (q.collection) {
    case 'local':
      and.push({ OR: [{ isLocalSpecial: true }, { brand: { isLocal: true } }] });
      break;
    case 'festival':
      and.push({ isFestival: true });
      break;
    case 'warehouse':
      source = 'WAREHOUSE';
      break;
    case 'offers':
      if (sort === 'relevance') sort = 'discount';
      break;
    case 'bestsellers':
    case 'trending': {
      const ids = await topSellingProductIds(q.collection === 'bestsellers' ? 30 : 7, MAX_CANDIDATES, q.collection === 'bestsellers');
      externalRank = new Map(ids.map((id, i) => [id, i]));
      and.push({ id: { in: ids } });
      break;
    }
  }
  if (source === 'WAREHOUSE') and.push({ variants: { some: { isActive: true, warehouseInventory: { some: { isListed: true } } } } });
  if (source === 'SHOP') and.push({ variants: { some: { isActive: true, shopInventory: { some: { isListed: true } } } } });

  const where: Prisma.ProductWhereInput = { AND: and };
  const offerFilter: OfferFilter = { source, shopId: q.shopId, maxDistanceKm: q.maxDistanceKm };
  const hasOfferFilters = q.minPrice != null || q.maxPrice != null || !!q.inStock || q.maxDistanceKm != null || !!source;
  // Source/distance filters mean "only what these sources can deliver here". A shop page (shopId) keeps
  // its products visible even out of range; their offer is null so the UI says "not available near you".
  const requireOffer = !!ctx.point && (!!source || q.maxDistanceKm != null);

  const dbPaged = !q.q && !externalRank && !hasOfferFilters && q.collection !== 'offers' && (sort === 'newest' || sort === 'rating');
  if (dbPaged) {
    const orderBy: Prisma.ProductOrderByWithRelationInput[] =
      sort === 'newest' ? [{ createdAt: 'desc' }, { slug: 'asc' }] : [{ rating: 'desc' }, { ratingCount: 'desc' }, { slug: 'asc' }];
    const [products, total] = await Promise.all([
      prisma.product.findMany({ where, select: productCardSelect, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      prisma.product.count({ where }),
    ]);
    const cards = await cardsForProducts(products, ctx, offerFilter);
    return { items: cards.map((c) => c.card), total };
  }

  const products = await prisma.product.findMany({
    where,
    select: productCardSelect,
    orderBy: [{ ratingCount: 'desc' }, { slug: 'asc' }],
    take: MAX_CANDIDATES,
  });
  const cards = await cardsForProducts(products, ctx, offerFilter);
  let candidates: CandidateCard[] = cards
    .filter(({ card }) => cardMatches(card, { minPrice: q.minPrice, maxPrice: q.maxPrice, inStock: q.inStock, requireOffer }))
    .map(({ product, card }) => ({
      card,
      createdAt: product.createdAt.getTime(),
      relevance: relevanceScore({ ...product, brandName: product.brand?.name ?? null }, q.q),
      externalRank: externalRank?.get(product.id),
    }));
  if (q.collection === 'offers') candidates = candidates.filter((c) => (c.card.offer?.discountPct ?? 0) > 0 || (!ctx.point && c.card.listPrice && c.card.listPrice.mrpPaise > c.card.listPrice.pricePaise));
  const sorted = sortCards(candidates, sort);
  const start = (q.page - 1) * q.pageSize;
  return { items: sorted.slice(start, start + q.pageSize).map((c) => c.card), total: sorted.length };
}

// ───────────────────────────── Home ─────────────────────────────

export interface HomeSection {
  key: string;
  title: string;
  titleKn: string;
  items: CatalogCard[];
}

const SECTION_LIMIT = 12;

const SECTION_TITLES: Record<string, [string, string]> = {
  bestsellers: ['Bestsellers in Gadag', 'ಗದಗದಲ್ಲಿ ಹೆಚ್ಚು ಮಾರಾಟವಾದವು'],
  trending: ['Trending this week', 'ಈ ವಾರದ ಟ್ರೆಂಡಿಂಗ್'],
  frequentlyOrdered: ['Buy again', 'ಮತ್ತೆ ಖರೀದಿಸಿ'],
  recommended: ['Picked for you', 'ನಿಮಗಾಗಿ ಆಯ್ಕೆ'],
  warehouse: ['SANTHE store picks', 'ಸಂತೆ ಸ್ಟೋರ್ ಆಯ್ಕೆಗಳು'],
  localSpecials: ['Local Gadag products', 'ಸ್ಥಳೀಯ ಗದಗ ಉತ್ಪನ್ನಗಳು'],
  festival: ['Festival & pooja needs', 'ಹಬ್ಬ ಮತ್ತು ಪೂಜಾ ಸಾಮಗ್ರಿ'],
  offers: ['Top offers', 'ಉತ್ತಮ ರಿಯಾಯಿತಿಗಳು'],
  recentlyViewed: ['Recently viewed', 'ಇತ್ತೀಚೆಗೆ ನೋಡಿದವು'],
};

async function idsWhere(where: Prisma.ProductWhereInput, orderBy: Prisma.ProductOrderByWithRelationInput[], take: number) {
  const rows = await prisma.product.findMany({ where: { AND: [activeProductWhere, where] }, select: { id: true }, orderBy, take });
  return rows.map((r) => r.id);
}

async function frequentlyOrderedIds(userId: string): Promise<string[]> {
  const rows = await prisma.orderItem.groupBy({
    by: ['variantId'],
    where: { order: { customerId: userId, status: { notIn: ['CANCELLED', 'REJECTED'] } } },
    _count: { _all: true },
    orderBy: { _count: { variantId: 'desc' } },
    take: SECTION_LIMIT * 2,
  });
  return productIdsFromVariantRanking(rows.map((r) => r.variantId), SECTION_LIMIT * 2);
}

async function recommendedIds(userId: string | null): Promise<string[]> {
  if (userId) {
    const ordered = await prisma.orderItem.findMany({
      where: { order: { customerId: userId } },
      select: { variant: { select: { productId: true, product: { select: { categoryId: true } } } } },
      take: 200,
      orderBy: { createdAt: 'desc' },
    });
    const categoryIds = [...new Set(ordered.map((o) => o.variant.product.categoryId))];
    const bought = [...new Set(ordered.map((o) => o.variant.productId))];
    if (categoryIds.length) {
      const ids = await idsWhere({ categoryId: { in: categoryIds }, id: { notIn: bought } }, [{ rating: 'desc' }, { ratingCount: 'desc' }], SECTION_LIMIT * 2);
      if (ids.length >= 4) return ids;
    }
  }
  return idsWhere({}, [{ rating: 'desc' }, { ratingCount: 'desc' }], SECTION_LIMIT * 2);
}

export async function homeFeed(ctx: CatalogContext) {
  const now = new Date();
  const userId = ctx.userId;
  const [banners, categories, best, trending, frequent, recommended, warehouse, local, festival, offers, recent] = await Promise.all([
    prisma.promotion.findMany({
      where: { isActive: true, startsAt: { lte: now }, endsAt: { gte: now } },
      orderBy: [{ placement: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, title: true, titleKn: true, subtitle: true, imageUrl: true, linkUrl: true, placement: true },
    }),
    categoryTree(true),
    topSellingProductIds(30, SECTION_LIMIT * 2, true),
    topSellingProductIds(7, SECTION_LIMIT * 2, false),
    userId ? frequentlyOrderedIds(userId) : Promise.resolve([]),
    recommendedIds(userId),
    idsWhere({ variants: { some: { isActive: true, warehouseInventory: { some: { isListed: true, availableQty: { gt: 0 } } } } } }, [{ ratingCount: 'desc' }], SECTION_LIMIT * 3),
    idsWhere({ OR: [{ isLocalSpecial: true }, { brand: { isLocal: true } }] }, [{ ratingCount: 'desc' }], SECTION_LIMIT * 2),
    idsWhere({ isFestival: true }, [{ ratingCount: 'desc' }], SECTION_LIMIT * 2),
    // Discount candidates: everything popular; offers decide the real discount below.
    idsWhere({}, [{ ratingCount: 'desc' }], 120),
    userId
      ? prisma.recentlyViewed
          .findMany({ where: { userId }, orderBy: { viewedAt: 'desc' }, take: SECTION_LIMIT, select: { productId: true } })
          .then((r) => r.map((x) => x.productId))
      : Promise.resolve([]),
  ]);

  // One batch of products + inventory for every section.
  const allIds = [...new Set([best, trending, frequent, recommended, warehouse, local, festival, offers, recent].flat())];
  const cards = new Map((await cardsByIds(allIds, ctx)).map((c) => [c.id, c]));
  // SANTHE store picks must carry the warehouse offer even when a shop would win the overall ranking.
  const warehouseCards = ctx.point ? new Map((await cardsByIds(warehouse, ctx, { source: 'WAREHOUSE' })).map((c) => [c.id, c])) : cards;
  const pick = (ids: string[], opts: { keepUnavailable?: boolean; from?: Map<string, CatalogCard> } = {}) => {
    const from = opts.from ?? cards;
    let list = ids.map((id) => from.get(id)).filter((c): c is CatalogCard => !!c);
    // With a delivery point, rails show only what can be delivered here (in stock first).
    if (ctx.point && !opts.keepUnavailable) list = list.filter((c) => c.offer).sort((a, b) => Number(!!b.offer?.inStock) - Number(!!a.offer?.inStock));
    return list.slice(0, SECTION_LIMIT);
  };
  const discountOf = (c: CatalogCard) =>
    c.offer?.discountPct ?? (c.listPrice && c.listPrice.mrpPaise > 0 ? Math.round(((c.listPrice.mrpPaise - c.listPrice.pricePaise) / c.listPrice.mrpPaise) * 100) : 0);

  const raw: Array<[string, CatalogCard[]]> = [
    ['frequentlyOrdered', pick(frequent, { keepUnavailable: true })],
    ['bestsellers', pick(best)],
    ['trending', pick(trending)],
    ['warehouse', pick(warehouse, { from: warehouseCards })],
    ['localSpecials', pick(local)],
    ['festival', pick(festival)],
    [
      'offers',
      pick(
        offers
          .filter((id) => cards.has(id) && discountOf(cards.get(id)!) > 0)
          .sort((a, b) => discountOf(cards.get(b)!) - discountOf(cards.get(a)!)),
      ),
    ],
    ['recommended', pick(recommended)],
    ['recentlyViewed', pick(recent, { keepUnavailable: true })],
  ];
  const sections: HomeSection[] = raw
    .filter(([, items]) => items.length > 0)
    .map(([key, items]) => ({ key, title: SECTION_TITLES[key]![0], titleKn: SECTION_TITLES[key]![1], items }));

  const nearbyShops = (await listShops(ctx, { page: 1, pageSize: 8 })).items;
  return { banners, categories: categories.filter((c) => c.parentId === null), sections, nearbyShops };
}

// ───────────────────────────── Categories / brands ─────────────────────────────

export type CategoryNode = CategoryDTO & { productCount: number; children: CategoryNode[] };

export async function categoryTree(withCounts = true): Promise<CategoryNode[]> {
  const [cats, counts] = await Promise.all([
    prisma.category.findMany({ where: { isActive: true, deletedAt: null }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    withCounts
      ? prisma.product.groupBy({ by: ['categoryId'], where: { status: 'ACTIVE', deletedAt: null }, _count: { _all: true } })
      : Promise.resolve([]),
  ]);
  const own = new Map(counts.map((c) => [c.categoryId, c._count._all]));
  const nodes = new Map<string, CategoryNode>(
    cats.map((c) => [c.id, { id: c.id, slug: c.slug, name: c.name, nameKn: c.nameKn, imageUrl: c.imageUrl, parentId: c.parentId, productCount: own.get(c.id) ?? 0, children: [] }]),
  );
  const roots: CategoryNode[] = [];
  for (const n of nodes.values()) {
    const parent = n.parentId ? nodes.get(n.parentId) : undefined;
    if (parent) parent.children.push(n);
    else roots.push(n); // orphans (inactive parent) are promoted to the top level
  }
  const total = (n: CategoryNode): number => n.productCount + n.children.reduce((s, c) => s + total(c), 0);
  const withTotals = (n: CategoryNode): CategoryNode => ({ ...n, productCount: total(n), children: n.children.map(withTotals) });
  return roots.map((r) => withTotals({ ...r, parentId: null }));
}

export async function listBrands(): Promise<BrandDTO[]> {
  const brands = await prisma.brand.findMany({
    where: { deletedAt: null, products: { some: { status: 'ACTIVE', deletedAt: null } } },
    orderBy: [{ isLocal: 'desc' }, { name: 'asc' }],
    select: { id: true, slug: true, name: true, isLocal: true },
  });
  return brands;
}

// ───────────────────────────── Product detail ─────────────────────────────

export const maskName = (fullName: string) => {
  const [first, ...rest] = fullName.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]}.` : first ?? 'Customer';
};

export function toReviewDTO(r: { id: string; rating: number; comment: string | null; createdAt: Date; user: { fullName: string } }): ReviewDTO {
  return { id: r.id, userName: maskName(r.user.fullName), rating: r.rating, comment: r.comment, createdAt: r.createdAt.toISOString() };
}

export async function productDetail(slug: string, ctx: CatalogContext): Promise<ProductDetailDTO & { listPrice: CatalogCard['listPrice'] }> {
  const product = await prisma.product.findFirst({
    where: { slug, ...activeProductWhere },
    select: {
      ...productCardSelect,
      description: true,
      descriptionKn: true,
      category: { select: { id: true, slug: true, name: true, nameKn: true, imageUrl: true, parentId: true } },
      brand: { select: { id: true, slug: true, name: true, isLocal: true } },
      variants: {
        where: { isActive: true, deletedAt: null },
        orderBy: { basePricePaise: 'asc' },
        select: { id: true, sku: true, label: true, unit: true, unitValue: true, mrpPaise: true, basePricePaise: true },
      },
    },
  });
  if (!product) throw notFound('Product');

  const [stock, reviews, relatedRows, saved] = await Promise.all([
    loadStock(ctx, product.variants.map((v) => v.id)),
    prisma.review.findMany({
      where: { productId: product.id, isHidden: false },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { user: { select: { fullName: true } } },
    }),
    prisma.product.findMany({
      where: { ...activeProductWhere, categoryId: product.categoryId, id: { not: product.id } },
      select: productCardSelect,
      orderBy: [{ ratingCount: 'desc' }],
      take: 12,
    }),
    ctx.userId ? prisma.savedProduct.findUnique({ where: { userId_productId: { userId: ctx.userId, productId: product.id } } }) : Promise.resolve(null),
  ]);
  if (ctx.userId) {
    await prisma.recentlyViewed.upsert({
      where: { userId_productId: { userId: ctx.userId, productId: product.id } },
      create: { userId: ctx.userId, productId: product.id },
      update: { viewedAt: new Date() },
    });
  }

  const asCard = product as unknown as CardProduct;
  const offers = rankOffers(offersFor(asCard, groupStock(stock), ctx), ctx.strategy);
  const card = toCard(asCard, offers, ctx);
  const related = (await cardsForProducts(relatedRows, ctx)).map((c) => c.card);
  const relatedSorted = ctx.point ? [...related.filter((c) => c.offer), ...related.filter((c) => !c.offer)] : related;

  return {
    ...card,
    description: product.description,
    descriptionKn: product.descriptionKn,
    images: product.images,
    category: product.category,
    brand: product.brand,
    variants: product.variants.map((v) => ({ ...v, unit: v.unit as string })),
    offers,
    reviews: reviews.map(toReviewDTO),
    related: relatedSorted.slice(0, 10),
    isSaved: !!saved,
  };
}

// ───────────────────────────── Suggestions ─────────────────────────────

export async function suggest(q: string) {
  const term = q.trim();
  const ci = { contains: term, mode: 'insensitive' as const };
  const [products, categories, brands, shops] = await Promise.all([
    prisma.product.findMany({
      where: { AND: [activeProductWhere, { OR: [{ name: ci }, { nameKn: ci }, { searchKeywords: ci }, { tags: { has: term.toLowerCase() } }] }] },
      select: { slug: true, name: true, nameKn: true, images: true, searchKeywords: true, tags: true, brand: { select: { name: true } } },
      orderBy: [{ ratingCount: 'desc' }],
      take: 25,
    }),
    prisma.category.findMany({
      where: { isActive: true, deletedAt: null, OR: [{ name: ci }, { nameKn: ci }, { slug: ci }] },
      select: { id: true, slug: true, name: true, nameKn: true, imageUrl: true, parentId: true },
      take: 5,
    }),
    prisma.brand.findMany({ where: { deletedAt: null, OR: [{ name: ci }, { slug: ci }] }, select: { id: true, slug: true, name: true, isLocal: true }, take: 5 }),
    prisma.shop.findMany({
      where: { deletedAt: null, status: 'APPROVED', OR: [{ name: ci }, { nameKn: ci }] },
      select: { id: true, name: true, nameKn: true, category: true },
      take: 5,
    }),
  ]);
  const ranked = products
    .map((p) => ({ p, s: relevanceScore({ ...p, brandName: p.brand?.name ?? null }, term) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 5)
    .map(({ p }) => ({ slug: p.slug, name: p.name, nameKn: p.nameKn, imageUrl: p.images[0] ?? null }));
  return { products: ranked, categories, brands, shops };
}

// ───────────────────────────── Shops ─────────────────────────────

const shopCardSelect = {
  id: true,
  code: true,
  name: true,
  nameKn: true,
  category: true,
  photos: true,
  rating: true,
  ratingCount: true,
  isOpen: true,
  openingTime: true,
  closingTime: true,
  addressLine: true,
} satisfies Prisma.ShopSelect;

type ShopRow = Prisma.ShopGetPayload<{ select: typeof shopCardSelect }>;

export function toShopCard(s: ShopRow, ctx: CatalogContext): ShopCardDTO {
  const snap = ctx.sources.get(sourceKey('SHOP', s.id));
  return {
    id: s.id,
    code: s.code,
    name: s.name,
    nameKn: s.nameKn,
    category: s.category,
    photo: s.photos[0] ?? null,
    rating: Math.round(s.rating * 10) / 10,
    ratingCount: s.ratingCount,
    isOpen: s.isOpen && isWithinHours(s.openingTime, s.closingTime),
    distanceKm: snap?.distanceKm ?? null,
    etaMinutes: snap?.inRange ? snap.etaMinutes : null,
    addressLine: s.addressLine,
  };
}

export async function listShops(
  ctx: CatalogContext,
  q: { page: number; pageSize: number; q?: string; category?: ShopCategory },
): Promise<{ items: ShopCardDTO[]; total: number }> {
  const where: Prisma.ShopWhereInput = { deletedAt: null, status: 'APPROVED' };
  if (q.category) where.category = q.category;
  if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { nameKn: { contains: q.q, mode: 'insensitive' } }];
  // With a delivery point only shops that can deliver there are listed (sorted by distance, open first).
  if (ctx.point) where.id = { in: inRangeIds(ctx, 'SHOP') };
  const rows = await prisma.shop.findMany({ where, select: shopCardSelect, orderBy: [{ ratingCount: 'desc' }, { name: 'asc' }] });
  const cards = rows.map((r) => toShopCard(r, ctx));
  if (ctx.point) cards.sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
  else cards.sort((a, b) => Number(b.isOpen) - Number(a.isOpen));
  const start = (q.page - 1) * q.pageSize;
  return { items: cards.slice(start, start + q.pageSize), total: cards.length };
}

export async function shopDetail(shopId: string, ctx: CatalogContext, page: number, pageSize: number) {
  const shop = await prisma.shop.findFirst({
    where: { id: shopId, deletedAt: null, status: 'APPROVED' },
    select: { ...shopCardSelect, description: true },
  });
  if (!shop) throw notFound('Shop');
  const [categories, products, reviews, favourite] = await Promise.all([
    prisma.category.findMany({
      where: { isActive: true, deletedAt: null, products: { some: { ...activeProductWhere, variants: { some: { shopInventory: { some: { shopId, isListed: true } } } } } } },
      select: { id: true, slug: true, name: true, nameKn: true, imageUrl: true, parentId: true },
      orderBy: [{ sortOrder: 'asc' }],
    }),
    listProducts({ page, pageSize, shopId, sort: 'relevance' }, ctx),
    prisma.review.findMany({
      where: { shopId, isHidden: false },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { user: { select: { fullName: true } } },
    }),
    ctx.userId ? prisma.favouriteShop.findUnique({ where: { userId_shopId: { userId: ctx.userId, shopId } } }) : Promise.resolve(null),
  ]);
  return {
    shop: { ...toShopCard(shop, ctx), description: shop.description, openingTime: shop.openingTime, closingTime: shop.closingTime },
    categories,
    products: { data: products.items, meta: { page, pageSize, total: products.total, totalPages: Math.max(1, Math.ceil(products.total / pageSize)) } },
    reviews: reviews.map(toReviewDTO),
    isFavourite: !!favourite,
  };
}

// ───────────────────────────── Saved products / favourite shops ─────────────────────────────

export async function savedProducts(userId: string, ctx: CatalogContext): Promise<CatalogCard[]> {
  const rows = await prisma.savedProduct.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, select: { productId: true }, take: 200 });
  return cardsByIds(rows.map((r) => r.productId), ctx);
}

export async function setSaved(userId: string, productId: string, saved: boolean) {
  if (saved) {
    const p = await prisma.product.findFirst({ where: { id: productId, ...activeProductWhere }, select: { id: true } });
    if (!p) throw notFound('Product');
    await prisma.savedProduct.upsert({ where: { userId_productId: { userId, productId } }, create: { userId, productId }, update: {} });
  } else {
    await prisma.savedProduct.deleteMany({ where: { userId, productId } });
  }
  return { productId, saved };
}

export async function favouriteShops(userId: string, ctx: CatalogContext): Promise<ShopCardDTO[]> {
  const rows = await prisma.favouriteShop.findMany({
    where: { userId, shop: { deletedAt: null, status: 'APPROVED' } },
    orderBy: { createdAt: 'desc' },
    select: { shop: { select: shopCardSelect } },
  });
  return rows.map((r) => toShopCard(r.shop, ctx));
}

export async function setFavourite(userId: string, shopId: string, favourite: boolean) {
  if (favourite) {
    const s = await prisma.shop.findFirst({ where: { id: shopId, deletedAt: null, status: 'APPROVED' }, select: { id: true } });
    if (!s) throw notFound('Shop');
    await prisma.favouriteShop.upsert({ where: { userId_shopId: { userId, shopId } }, create: { userId, shopId }, update: {} });
  } else {
    await prisma.favouriteShop.deleteMany({ where: { userId, shopId } });
  }
  return { shopId, favourite };
}
