# Storefront API – catalogue, locations, reviews, addresses

Base path `/api/v1`. Envelope `{ data }`, lists `{ data, meta }`, errors `{ error: { code, message, details } }`.
Money is integer paise. Coordinates are WGS-84 decimal degrees. Owner: customer module.

## Delivery point and offers

Most catalogue endpoints accept `?lat=&lng=` – the customer's delivery point. For every product variant the API
builds **offers**: one per fulfilment source (active warehouse or APPROVED shop) that

* lists the variant (`isListed = true`),
* is within `min(source.serviceRadiusKm, allocation.rules.maxDistanceKm)` of the point, and
* the point itself lies inside an active service zone (otherwise nobody can deliver and every offer is `null`).

`OfferDTO.pricePaise` is the location price after its `discountBps`; `inStock` is `availableQty > 0` **and** the
source is operational right now (approved/active, `isOpen`, inside opening hours IST). `distanceKm` is the
great-circle distance; `etaMinutes` comes from the shared `estimateEtaMinutes` model (distance × road factor, prep
time, live queue vs capacity, online riders) – the same model as `orders/source.service.ts → estimateEta`.

The product's **best offer** (`ProductCardDTO.offer`) follows the admin strategy in the `allocation.rules` setting:

| Strategy | Order (after "in stock now" first) |
|---|---|
| `FASTEST` (default) | ETA → price → distance |
| `NEAREST` | distance → ETA → price |
| `WAREHOUSE_FIRST` | warehouse before shop → ETA → price |
| `RETAILER_FIRST` | shop before warehouse → ETA → price |

The ranking/filter logic is pure (`modules/catalog/offer.ranking.ts`) and unit-tested
(`test/unit/catalog.offers.test.ts`).

Without a point, `offer` is `null` and each card carries **`listPrice`** – the catalogue reference price of the
cheapest active variant (`{ variantId, variantLabel, mrpPaise, pricePaise }`), clearly not a purchasable offer.
`listPrice` is an addition on top of `ProductCardDTO` (see "DTO extensions").

### Efficiency

Per request the source context costs a fixed number of queries: warehouses, approved shops, zone lookup,
queued-order counts grouped by shop and by warehouse, and one online-rider count. Inventory for all products on a
page (or all candidates, below) is loaded with one query per source type. There is no per-product or per-source N+1.

### Listing trade-offs (`GET /catalog/products`)

* **SQL paging** when neither sorting nor filtering depends on offers: `sort=newest|rating`, no `q`, no
  price/stock/distance/source filter, no ranked collection. The page is cut in the database and offers are computed
  for that page only.
* **In-memory ranking** otherwise (relevance search, price sort/filter on the *best offer*, distance, discount,
  in-stock, bestsellers/trending): up to `MAX_CANDIDATES = 500` matching products (most-rated first) are loaded,
  offers for all of them are computed with two inventory queries, then filtered, sorted and sliced. `meta.total`
  is the filtered candidate count. With today's catalogue size (~100 products) this is exact; if the catalogue grows
  past the cap, the least-rated candidates fall off the end of offer-dependent listings – move to a materialised
  "best offer per (zone, product)" table refreshed on stock/price change at that point.

## Locations (public)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/locations` | – | Active served towns: `[{ id, name, nameKn, district, centerLat, centerLng, pincodes[] }]` |
| GET | `/locations/serviceability?lat&lng` | – | `ServiceabilityDTO` + `etaMinutes` (fastest live ETA among open sources that can deliver there, or `null`) + `sourcesInRange`. `message` lists served towns when not serviceable. |
| GET | `/locations/pincode/:code` | – | `{ location: { id, name, nameKn, district, state }, centerLat, centerLng, serviceable }`; 404 `NOT_FOUND` for unknown/inactive PIN codes |

Admin CRUD for locations/zones lives in the admin module.

## Catalogue (`optionalAuth`; signed-in users get personal data)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/catalog/home?lat&lng` | optional | `{ banners, categories, sections, nearbyShops }` – see below |
| GET | `/catalog/categories` | – | Category tree: `CategoryDTO & { productCount, children[] }` (counts include sub-categories) |
| GET | `/catalog/brands` | – | Brands that have active products, local brands first: `BrandDTO[]` |
| GET | `/catalog/products` | optional | `catalogQuery` → paged cards (`ProductCardDTO & { listPrice }`) |
| GET | `/catalog/products/:slug?lat&lng` | optional | `ProductDetailDTO & { listPrice }`; records RecentlyViewed for signed-in users |
| GET | `/catalog/search/suggest?q` | – | `{ products: [{slug,name,nameKn,imageUrl}], categories, brands, shops }`, top 5 each |
| GET | `/catalog/shops?lat&lng&category&q&page&pageSize` | optional | Paged `ShopCardDTO` (approved only) |
| GET | `/catalog/shops/:id?lat&lng&page&pageSize` | optional | `{ shop, categories, products: {data, meta}, reviews, isFavourite }` |
| GET | `/catalog/me/saved-products?lat&lng` | required | Saved products as cards (newest first) |
| PUT / DELETE | `/catalog/me/saved-products/:productId` | required | Save / unsave (idempotent) → `{ productId, saved }` |
| GET | `/catalog/me/favourite-shops?lat&lng` | required | Favourite shops as `ShopCardDTO[]` |
| PUT / DELETE | `/catalog/me/favourite-shops/:shopId` | required | Favourite / unfavourite (idempotent) → `{ shopId, favourite }` |

### `GET /catalog/home`

* `banners` – active `Promotion`s in their window, ordered by placement then `sortOrder`:
  `{ id, title, titleKn, subtitle, imageUrl, linkUrl, placement }`.
* `categories` – top-level categories with `productCount`.
* `sections` – `[{ key, title, titleKn, items: Card[] }]`, empty sections omitted, max 12 items each:

| key | Source |
|---|---|
| `frequentlyOrdered` | signed-in user's own most-repeated variants (non-cancelled orders) |
| `bestsellers` | delivered quantity, last 30 days |
| `trending` | ordered quantity (non-cancelled), last 7 days |
| `warehouse` | SANTHE store picks; cards carry the *warehouse* offer |
| `localSpecials` | `isLocalSpecial` or a local brand – "Local Gadag products" |
| `festival` | `isFestival` |
| `offers` | highest discount |
| `recommended` | top-rated products in categories the user ordered from (not yet bought), else top rated |
| `recentlyViewed` | signed-in user's recently viewed |

  With a delivery point, rails (except `frequentlyOrdered`/`recentlyViewed`) contain only deliverable products, in
  stock first.
* `nearbyShops` – up to 8 shops that deliver to the point (or all approved shops without a point).

### `GET /catalog/products` – `catalogQuery`

| Param | Meaning |
|---|---|
| `q` | Case-insensitive; every word must match `name`, `nameKn`, `searchKeywords` (English + Kannada + transliterations such as "tamata", "eerulli"), a tag or the brand name |
| `category` | Category slug, **including** its sub-categories |
| `brand` | Brand slug |
| `shopId` | Only products listed by that shop; offers restricted to that shop (shown with unknown distance/ETA when no point) |
| `source` | `WAREHOUSE` \| `SHOP` – restrict offers (with a point, products without such an offer are dropped) |
| `minPrice`, `maxPrice` | Paise, applied to the best offer price (list price when no point) |
| `inStock` | `true` → only products with an in-stock offer. Send it only when true (`z.coerce.boolean` reads `"false"` as true). |
| `maxDistanceKm` | Only offers within this distance (requires a point) |
| `sort` | `relevance` (search score → collection rank → availability → popularity), `price_asc`, `price_desc`, `rating`, `distance`, `newest`, `discount` |
| `collection` | `bestsellers`, `trending`, `local`, `festival`, `offers` (discounted, sorted by discount), `warehouse` (= `source=WAREHOUSE`) |
| `page`, `pageSize` | ≤ 100 |

`GET /catalog/products/:slug` returns all in-range offers of all variants sorted by the strategy, the latest 10
visible reviews, up to 10 related products from the same category (deliverable first) and `isSaved`.
Review author names are shortened to "First L." for privacy.

## Reviews

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/reviews?productId=…` or `?shopId=…&page&pageSize` | – | Paged visible `ReviewDTO` (exactly one of productId/shopId) |
| GET | `/reviews/orders/:orderId` | required | Reviewable targets of one of *your* orders: `{ orderId, canReview, shop: {shopId,name,nameKn,myRating} \| null, products: [{productId,slug,name,nameKn,imageUrl,myRating}] }` (404 for other users' orders) |
| POST | `/reviews` | `review:create` | `reviewSchema` → 201 `ReviewDTO` |

Rules for `POST /reviews`: the order must be yours (else 404) and `DELIVERED` (422 `NOT_DELIVERED`); `productId` must be
an item of the order (422 `PRODUCT_NOT_IN_ORDER`); `shopId` must be the order's shop (422 `SHOP_NOT_IN_ORDER`); one of
them is required (400). One review per (user, order, product) and one shop review per (user, order) → 409
`ALREADY_REVIEWED`. The product/shop `rating` (2-decimal average of visible reviews) and `ratingCount` are recomputed
in the same transaction.

## Addresses (`/me/addresses`, mounted by `meRouter`; requires `address:manage:own`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/me/addresses` | Your addresses, default first: `AddressDTO & { serviceable }` |
| POST | `/me/addresses` | `addressSchema` → 201. The first address becomes the default; `isDefault: true` moves the default. Max 20 (422 `ADDRESS_LIMIT`). |
| PUT | `/me/addresses/:id` | Replace fields (`addressSchema`) |
| DELETE | `/me/addresses/:id` | Soft delete; if it was the default, the most recently updated remaining address becomes default |
| POST | `/me/addresses/:id/default` | Make default |

Other users' address ids answer 404. `serviceable` = inside an active service zone (`findZoneForPoint`).
`CustomerProfile.defaultAddressId` is kept in sync.

## DTO extensions (supersets of `packages/shared/src/dto.ts`)

* Cards everywhere: `listPrice: { variantId, variantLabel, mrpPaise, pricePaise } | null`.
* `/locations/serviceability`: `etaMinutes: number | null`, `sourcesInRange: number`.
* `/catalog/shops/:id`: `isFavourite`.

The web types these in `apps/web/src/features/customer/types.ts` and `shared/api/addressApi.ts`.

## Seed (`prisma/seed/core.ts`)

Idempotent upserts by natural key. Demo users (password `Santhe@123`, Argon2id), 7 Gadag locations/PINs/zones
(₹25 base for 2 km, ₹5/km after, free above ₹199, min ₹99, handling ₹5), 14 categories (+ sub-categories for
fruits/vegetables and staples), local and regional brands, ~100 products with Kannada names and transliterated
keywords, warehouses `WH-GDG-01` / `WH-RON-01` with bin locations, shops `SHP-GDG-001`, `SHP-GDG-002`, `SHP-NRG-001`,
`SHP-LKM-001` (approved) and `SHP-BTG-001` (pending), opening-stock ledger rows, sample merchant QRs
(`/uploads/qr/sample-*.svg`, marked "SAMPLE – NOT PAYABLE", `upiId = null`), riders, coupons `WELCOME50`, `SANTHE10`,
`FREEDEL`, `LOCAL15`, promotions and `AppSetting` defaults (never overwriting admin-saved values).
