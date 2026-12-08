import { describe, expect, it } from 'vitest';
import type { OfferDTO } from '@santhe/shared';
import {
  bestOffer,
  buildOffer,
  cardMatches,
  discountPct,
  effectivePrice,
  filterOffers,
  isWithinRange,
  rankOffers,
  relevanceScore,
  sortCards,
  type CandidateCard,
  type CatalogCard,
  type SourceSnapshot,
  type StockRow,
} from '../../src/modules/catalog/offer.ranking.js';

const source = (over: Partial<SourceSnapshot> = {}): SourceSnapshot => ({
  sourceType: 'WAREHOUSE',
  id: 'wh-1',
  name: 'SANTHE Gadag',
  distanceKm: 2,
  etaMinutes: 18,
  inRange: true,
  operational: true,
  ...over,
});

const row = (over: Partial<StockRow> = {}): StockRow => ({
  sourceType: 'WAREHOUSE',
  sourceId: 'wh-1',
  variantId: 'v-1',
  pricePaise: 5000,
  discountBps: 0,
  availableQty: 10,
  isListed: true,
  ...over,
});

const variant = { id: 'v-1', label: '1 kg', mrpPaise: 6000 };

const offer = (over: Partial<OfferDTO>): OfferDTO => ({
  sourceType: 'WAREHOUSE',
  sourceId: 'wh-1',
  sourceName: 'SANTHE Gadag',
  variantId: 'v-1',
  variantLabel: '1 kg',
  mrpPaise: 6000,
  pricePaise: 5000,
  discountPct: 17,
  availableQty: 10,
  inStock: true,
  distanceKm: 2,
  etaMinutes: 20,
  ...over,
});

describe('price helpers', () => {
  it('applies location discount with half-up rounding', () => {
    expect(effectivePrice(4999, 1000)).toBe(4499); // 499.9 → 500
    expect(effectivePrice(5000, 0)).toBe(5000);
    expect(effectivePrice(100, 10_000)).toBe(0);
  });
  it('computes discount % against MRP and never negative', () => {
    expect(discountPct(6000, 5000)).toBe(17);
    expect(discountPct(5000, 5500)).toBe(0);
    expect(discountPct(0, 100)).toBe(0);
  });
  it('range is the smaller of source radius and admin max distance', () => {
    expect(isWithinRange(4, 5, 8)).toBe(true);
    expect(isWithinRange(6, 5, 8)).toBe(false);
    expect(isWithinRange(6, 10, 5)).toBe(false);
  });
});

describe('buildOffer', () => {
  it('builds an offer with discounted price, distance and ETA', () => {
    const o = buildOffer(row({ discountBps: 500 }), source(), variant)!;
    expect(o.pricePaise).toBe(4750);
    expect(o.mrpPaise).toBe(6000);
    expect(o.discountPct).toBe(21);
    expect(o.inStock).toBe(true);
    expect(o.distanceKm).toBe(2);
    expect(o.etaMinutes).toBe(18);
  });
  it('returns null for unlisted rows, missing or out-of-range sources', () => {
    expect(buildOffer(row({ isListed: false }), source(), variant)).toBeNull();
    expect(buildOffer(row(), undefined, variant)).toBeNull();
    expect(buildOffer(row(), source({ inRange: false }), variant)).toBeNull();
  });
  it('marks offers from closed sources or with zero stock as not in stock', () => {
    expect(buildOffer(row({ availableQty: 0 }), source(), variant)!.inStock).toBe(false);
    expect(buildOffer(row(), source({ operational: false }), variant)!.inStock).toBe(false);
    expect(buildOffer(row({ availableQty: -2 }), source(), variant)!.availableQty).toBe(0);
  });
  it('never reports an MRP below the selling price', () => {
    expect(buildOffer(row({ pricePaise: 7000 }), source(), variant)!.mrpPaise).toBe(7000);
  });
});

describe('rankOffers by allocation strategy', () => {
  const wh = offer({ sourceType: 'WAREHOUSE', sourceId: 'wh', distanceKm: 4, etaMinutes: 25, pricePaise: 5200 });
  const nearShop = offer({ sourceType: 'SHOP', sourceId: 'shop-near', distanceKm: 1, etaMinutes: 30, pricePaise: 5100 });
  const fastShop = offer({ sourceType: 'SHOP', sourceId: 'shop-fast', distanceKm: 3, etaMinutes: 15, pricePaise: 5300 });
  const all = [wh, nearShop, fastShop];

  it('FASTEST picks the lowest ETA', () => {
    expect(bestOffer(all, 'FASTEST')!.sourceId).toBe('shop-fast');
  });
  it('NEAREST picks the shortest distance', () => {
    expect(bestOffer(all, 'NEAREST')!.sourceId).toBe('shop-near');
  });
  it('WAREHOUSE_FIRST prefers warehouses, then ETA', () => {
    expect(rankOffers(all, 'WAREHOUSE_FIRST').map((o) => o.sourceId)).toEqual(['wh', 'shop-fast', 'shop-near']);
  });
  it('RETAILER_FIRST prefers shops, then ETA', () => {
    expect(rankOffers(all, 'RETAILER_FIRST').map((o) => o.sourceId)).toEqual(['shop-fast', 'shop-near', 'wh']);
  });
  it('always ranks in-stock offers first, whatever the strategy', () => {
    const outFast = { ...fastShop, inStock: false };
    expect(bestOffer([outFast, wh], 'FASTEST')!.sourceId).toBe('wh');
    expect(bestOffer([{ ...wh, inStock: false }, nearShop], 'WAREHOUSE_FIRST')!.sourceId).toBe('shop-near');
  });
  it('breaks ETA ties on price', () => {
    const a = offer({ sourceId: 'a', etaMinutes: 20, pricePaise: 4000 });
    const b = offer({ sourceId: 'b', etaMinutes: 20, pricePaise: 3900 });
    expect(bestOffer([a, b], 'FASTEST')!.sourceId).toBe('b');
  });
  it('handles unknown ETA / distance (no delivery point) without NaN ordering', () => {
    const a = offer({ sourceId: 'a', etaMinutes: null, distanceKm: null, pricePaise: 4000 });
    const b = offer({ sourceId: 'b', etaMinutes: null, distanceKm: null, pricePaise: 3000 });
    expect(rankOffers([a, b], 'NEAREST').map((o) => o.sourceId)).toEqual(['b', 'a']);
  });
  it('returns null when there are no offers', () => {
    expect(bestOffer([], 'FASTEST')).toBeNull();
  });
});

describe('filterOffers', () => {
  const wh = offer({ sourceType: 'WAREHOUSE', sourceId: 'wh', distanceKm: 4 });
  const shop = offer({ sourceType: 'SHOP', sourceId: 'shop-1', distanceKm: 1 });
  it('filters by source type, shop and distance', () => {
    expect(filterOffers([wh, shop], { source: 'WAREHOUSE' })).toEqual([wh]);
    expect(filterOffers([wh, shop], { shopId: 'shop-1' })).toEqual([shop]);
    expect(filterOffers([wh, shop], { maxDistanceKm: 2 })).toEqual([shop]);
    expect(filterOffers([wh, shop], {})).toHaveLength(2);
  });
});

const card = (slug: string, over: Partial<CatalogCard> = {}): CatalogCard => ({
  id: slug,
  slug,
  name: slug,
  nameKn: null,
  imageUrl: null,
  categorySlug: 'staples',
  brandName: null,
  rating: 4,
  ratingCount: 10,
  isLocalSpecial: false,
  offer: offer({}),
  listPrice: { variantId: 'v', variantLabel: '1 kg', mrpPaise: 6000, pricePaise: 5500 },
  ...over,
});
const cand = (c: CatalogCard, over: Partial<CandidateCard> = {}): CandidateCard => ({ card: c, createdAt: 0, relevance: 0, ...over });

describe('card filters', () => {
  it('applies the price range to the best offer price', () => {
    const c = card('rice', { offer: offer({ pricePaise: 5000 }) });
    expect(cardMatches(c, { minPrice: 4000, maxPrice: 6000 })).toBe(true);
    expect(cardMatches(c, { maxPrice: 4999 })).toBe(false);
  });
  it('falls back to the list price only when offers are not required', () => {
    const c = card('rice', { offer: null });
    expect(cardMatches(c, { maxPrice: 6000 })).toBe(true);
    expect(cardMatches(c, { maxPrice: 6000, requireOffer: true })).toBe(false);
  });
  it('inStock requires an in-stock offer', () => {
    expect(cardMatches(card('a', { offer: offer({ inStock: false }) }), { inStock: true })).toBe(false);
    expect(cardMatches(card('b', { offer: null }), { inStock: true })).toBe(false);
    expect(cardMatches(card('c'), { inStock: true })).toBe(true);
  });
});

describe('sortCards', () => {
  const cheap = cand(card('cheap', { offer: offer({ pricePaise: 1000, discountPct: 5, distanceKm: 3 }) }), { createdAt: 1 });
  const dear = cand(card('dear', { offer: offer({ pricePaise: 9000, discountPct: 30, distanceKm: 1 }), rating: 4.8 }), { createdAt: 3 });
  const none = cand(card('none', { offer: null }), { createdAt: 2 });
  const out = cand(card('out', { offer: offer({ pricePaise: 500, inStock: false }) }), { createdAt: 0 });
  const all = [none, dear, out, cheap];
  const slugs = (xs: CandidateCard[]) => xs.map((x) => x.card.slug);

  it('price ascending keeps purchasable items first', () => {
    expect(slugs(sortCards(all, 'price_asc'))).toEqual(['cheap', 'dear', 'out', 'none']);
  });
  it('price descending', () => {
    expect(slugs(sortCards(all, 'price_desc'))).toEqual(['dear', 'cheap', 'out', 'none']);
  });
  it('newest, rating, distance and discount', () => {
    expect(slugs(sortCards(all, 'newest'))).toEqual(['dear', 'none', 'cheap', 'out']);
    expect(slugs(sortCards(all, 'rating'))[0]).toBe('dear');
    expect(slugs(sortCards(all, 'distance')).slice(0, 2)).toEqual(['dear', 'cheap']);
    expect(slugs(sortCards(all, 'discount')).slice(0, 2)).toEqual(['dear', 'cheap']);
  });
  it('relevance uses score, then external rank (bestsellers), then availability', () => {
    const a = cand(card('a'), { relevance: 10 });
    const b = cand(card('b'), { relevance: 30 });
    const c = cand(card('c'), { relevance: 10, externalRank: 0 });
    expect(slugs(sortCards([a, b, c], 'relevance'))).toEqual(['b', 'c', 'a']);
  });
});

describe('relevanceScore', () => {
  const tomato = { name: 'Tomato (Local)', nameKn: 'ಟೊಮೆಟೊ', searchKeywords: 'tomato tamata ಟೊಮೆಟೊ thakkali', tags: ['vegetable'], brandName: null };
  const ketchup = { name: 'Tomato Ketchup', nameKn: 'ಟೊಮೆಟೊ ಕೆಚಪ್', searchKeywords: 'sauce', tags: [], brandName: 'Kissan' };
  it('matches English, Kannada and transliterated keywords', () => {
    expect(relevanceScore(tomato, 'tomato')).toBeGreaterThan(0);
    expect(relevanceScore(tomato, 'ಟೊಮೆಟೊ')).toBeGreaterThan(0);
    expect(relevanceScore(tomato, 'tamata')).toBeGreaterThan(0);
    expect(relevanceScore(tomato, 'rice')).toBe(0);
  });
  it('prefers name matches over keyword matches', () => {
    expect(relevanceScore(ketchup, 'ketchup')).toBeGreaterThan(relevanceScore(tomato, 'ketchup'));
    expect(relevanceScore(ketchup, 'kissan')).toBeGreaterThan(0);
  });
  it('is zero without a query', () => {
    expect(relevanceScore(tomato, undefined)).toBe(0);
  });
});
