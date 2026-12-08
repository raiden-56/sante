import type { FulfilmentSourceType, OfferDTO, ProductCardDTO } from '@santhe/shared';

/**
 * Pure offer logic for the catalogue: no Prisma, no I/O, fully unit-tested
 * (apps/api/test/unit/catalog.offers.test.ts).
 *
 * An *offer* is one variant stocked at one fulfilment source (warehouse or approved shop).
 * The catalogue service loads sources + inventory rows once per request and hands them here.
 */

export type AllocationStrategy = 'WAREHOUSE_FIRST' | 'NEAREST' | 'FASTEST' | 'RETAILER_FIRST';
export type CatalogSort = 'relevance' | 'price_asc' | 'price_desc' | 'rating' | 'distance' | 'newest' | 'discount';

/** A fulfilment source as seen from one delivery point (computed once per request). */
export interface SourceSnapshot {
  sourceType: FulfilmentSourceType;
  id: string;
  name: string;
  /** null when the customer has not chosen a delivery point. */
  distanceKm: number | null;
  etaMinutes: number | null;
  /** Within min(source radius, allocation max distance) of the delivery point. */
  inRange: boolean;
  /** Approved/active, open and within opening hours right now. */
  operational: boolean;
}

export interface StockRow {
  sourceType: FulfilmentSourceType;
  sourceId: string;
  variantId: string;
  pricePaise: number;
  discountBps: number;
  availableQty: number;
  isListed: boolean;
}

export interface VariantInfo {
  id: string;
  label: string;
  mrpPaise: number;
}

/** Location price after the location-level discount (same rounding as the pricing engine). */
export function effectivePrice(pricePaise: number, discountBps: number): number {
  return Math.max(0, pricePaise - Math.round((pricePaise * discountBps) / 10_000));
}

export function discountPct(mrpPaise: number, pricePaise: number): number {
  if (mrpPaise <= 0 || pricePaise >= mrpPaise) return 0;
  return Math.round(((mrpPaise - pricePaise) / mrpPaise) * 100);
}

/** A source can serve a point when it is within its own radius and the admin-wide maximum. */
export function isWithinRange(distanceKm: number, serviceRadiusKm: number, maxDistanceKm: number): boolean {
  return distanceKm <= Math.min(serviceRadiusKm, maxDistanceKm);
}

/** Builds an OfferDTO, or null when the row is unlisted or the source cannot serve this point. */
export function buildOffer(row: StockRow, source: SourceSnapshot | undefined, variant: VariantInfo): OfferDTO | null {
  if (!source || !row.isListed || !source.inRange) return null;
  const price = effectivePrice(row.pricePaise, row.discountBps);
  const mrp = Math.max(variant.mrpPaise, price);
  const available = Math.max(0, row.availableQty);
  return {
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    sourceName: source.name,
    variantId: variant.id,
    variantLabel: variant.label,
    mrpPaise: mrp,
    pricePaise: price,
    discountPct: discountPct(mrp, price),
    availableQty: available,
    inStock: available > 0 && source.operational,
    distanceKm: source.distanceKm,
    etaMinutes: source.etaMinutes,
  };
}

const num = (v: number | null | undefined) => (v == null ? Number.POSITIVE_INFINITY : v);

/**
 * Comparator implementing the admin allocation strategy. Always:
 *   1. offers that can be fulfilled now (in stock at an operational source) first,
 *   2. then the strategy key,
 *   3. then price, distance and a stable id tie-break.
 */
export function compareOffers(strategy: AllocationStrategy) {
  return (a: OfferDTO, b: OfferDTO): number => {
    if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
    let d = 0;
    switch (strategy) {
      case 'WAREHOUSE_FIRST':
        d = rankType(a.sourceType, 'WAREHOUSE') - rankType(b.sourceType, 'WAREHOUSE') || num(a.etaMinutes) - num(b.etaMinutes);
        break;
      case 'RETAILER_FIRST':
        d = rankType(a.sourceType, 'SHOP') - rankType(b.sourceType, 'SHOP') || num(a.etaMinutes) - num(b.etaMinutes);
        break;
      case 'NEAREST':
        d = num(a.distanceKm) - num(b.distanceKm) || num(a.etaMinutes) - num(b.etaMinutes);
        break;
      case 'FASTEST':
        d = num(a.etaMinutes) - num(b.etaMinutes);
        break;
    }
    if (d !== 0 && !Number.isNaN(d)) return d;
    return (
      a.pricePaise - b.pricePaise ||
      nanSafe(num(a.distanceKm) - num(b.distanceKm)) ||
      (a.sourceId + a.variantId).localeCompare(b.sourceId + b.variantId)
    );
  };
}

const rankType = (t: FulfilmentSourceType, preferred: FulfilmentSourceType) => (t === preferred ? 0 : 1);
const nanSafe = (v: number) => (Number.isNaN(v) ? 0 : v);

export function rankOffers(offers: OfferDTO[], strategy: AllocationStrategy): OfferDTO[] {
  return [...offers].sort(compareOffers(strategy));
}

export function bestOffer(offers: OfferDTO[], strategy: AllocationStrategy): OfferDTO | null {
  return rankOffers(offers, strategy)[0] ?? null;
}

/** Offer-level filters: which sources a customer wants to buy from. */
export interface OfferFilter {
  source?: FulfilmentSourceType;
  shopId?: string;
  maxDistanceKm?: number;
}

export function filterOffers(offers: OfferDTO[], f: OfferFilter): OfferDTO[] {
  return offers.filter(
    (o) =>
      (!f.source || o.sourceType === f.source) &&
      (!f.shopId || (o.sourceType === 'SHOP' && o.sourceId === f.shopId)) &&
      (f.maxDistanceKm == null || (o.distanceKm != null && o.distanceKm <= f.maxDistanceKm)),
  );
}

/** Catalogue reference price for cards shown without a delivery point (not an offer). */
export interface ListPrice {
  variantId: string;
  variantLabel: string;
  mrpPaise: number;
  pricePaise: number;
}

/** Card as returned by the API: ProductCardDTO + a reference list price for the no-location case. */
export type CatalogCard = ProductCardDTO & { listPrice: ListPrice | null };

/** Internal ranking wrapper. */
export interface CandidateCard {
  card: CatalogCard;
  createdAt: number;
  relevance: number;
  /** Position in an externally ranked list (bestsellers/trending). Lower = better. */
  externalRank?: number;
}

export interface CardFilter {
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  /** When true a card must have an offer (used whenever offer-level filters are active). */
  requireOffer?: boolean;
}

/** Price shown on the card: best offer, else catalogue reference price. */
export const cardPrice = (c: CatalogCard): number | null => c.offer?.pricePaise ?? c.listPrice?.pricePaise ?? null;
export const cardDiscount = (c: CatalogCard): number =>
  c.offer?.discountPct ?? (c.listPrice ? discountPct(c.listPrice.mrpPaise, c.listPrice.pricePaise) : 0);

/** Price range applies to the best offer (the price the customer would actually pay). */
export function cardMatches(c: CatalogCard, f: CardFilter): boolean {
  if (f.requireOffer && !c.offer) return false;
  if (f.inStock && !c.offer?.inStock) return false;
  if (f.minPrice != null || f.maxPrice != null) {
    const p = c.offer?.pricePaise ?? (f.requireOffer ? null : c.listPrice?.pricePaise ?? null);
    if (p == null) return false;
    if (f.minPrice != null && p < f.minPrice) return false;
    if (f.maxPrice != null && p > f.maxPrice) return false;
  }
  return true;
}

/** Descending sort key with missing values last. */
const negOrInf = (v: number | null) => (v == null ? Number.POSITIVE_INFINITY : -v);

const availability = (c: CatalogCard) => (c.offer?.inStock ? 0 : c.offer ? 1 : 2);

export function sortCards(items: CandidateCard[], sort: CatalogSort): CandidateCard[] {
  const by = (fn: (a: CandidateCard, b: CandidateCard) => number) =>
    [...items].sort((a, b) => fn(a, b) || a.card.slug.localeCompare(b.card.slug));
  switch (sort) {
    case 'price_asc':
      return by((a, b) => availability(a.card) - availability(b.card) || num(cardPrice(a.card)) - num(cardPrice(b.card)));
    case 'price_desc':
      return by((a, b) => availability(a.card) - availability(b.card) || nanSafe(negOrInf(cardPrice(a.card)) - negOrInf(cardPrice(b.card))));
    case 'rating':
      return by((a, b) => b.card.rating - a.card.rating || b.card.ratingCount - a.card.ratingCount);
    case 'distance':
      return by((a, b) => availability(a.card) - availability(b.card) || nanSafe(num(a.card.offer?.distanceKm) - num(b.card.offer?.distanceKm)));
    case 'newest':
      return by((a, b) => b.createdAt - a.createdAt);
    case 'discount':
      return by((a, b) => availability(a.card) - availability(b.card) || cardDiscount(b.card) - cardDiscount(a.card));
    case 'relevance':
    default:
      return by(
        (a, b) =>
          b.relevance - a.relevance ||
          num(a.externalRank) - num(b.externalRank) ||
          availability(a.card) - availability(b.card) ||
          b.card.ratingCount - a.card.ratingCount,
      );
  }
}

/** Fields a product is searched on. */
export interface SearchableProduct {
  name: string;
  nameKn: string | null;
  searchKeywords: string | null;
  tags: string[];
  brandName: string | null;
}

export function tokenize(q: string): string[] {
  return q
    .toLowerCase()
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 6);
}

/** Simple, explainable relevance: exact/prefix name matches beat keyword and tag matches. */
export function relevanceScore(p: SearchableProduct, q: string | undefined): number {
  if (!q) return 0;
  const tokens = tokenize(q);
  const name = p.name.toLowerCase();
  const kn = (p.nameKn ?? '').toLowerCase();
  const kw = (p.searchKeywords ?? '').toLowerCase();
  const brand = (p.brandName ?? '').toLowerCase();
  const whole = q.trim().toLowerCase();
  let score = 0;
  if (name === whole || kn === whole) score += 100;
  else if (name.startsWith(whole) || kn.startsWith(whole)) score += 60;
  for (const t of tokens) {
    if (name.split(/\s+/).some((w) => w.startsWith(t))) score += 20;
    else if (name.includes(t)) score += 12;
    if (kn.includes(t)) score += 15;
    if (p.tags.some((tag) => tag.toLowerCase() === t)) score += 10;
    if (brand.includes(t)) score += 8;
    if (kw.includes(t)) score += 6;
  }
  return score;
}
