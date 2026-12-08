# Retailer API (`/api/v1/retailer`)

Source: `apps/api/src/modules/retailers/` (`retailer.routes.ts`, `retailer.service.ts`, `listing.service.ts`,
`product.service.ts`, `settlement.service.ts`). All routes require a bearer token (`requireAuth`).

Ownership: every `/shops/:shopId/**` route runs `assertShopAccess` first. A shop that is not the caller's
(or does not exist, or a malformed id) answers **404 `NOT_FOUND`**, never 403. Super admins pass the check.
Money is integer paise. Lists return `{ data, meta }` (`page`, `pageSize` ≤ 100, `q`).

## Registration (any signed-in user)

| Method | Path | Body / query | Purpose |
|---|---|---|---|
| POST | `/register` | `shopRegistrationSchema` | Upserts `RetailerProfile` (business name, GSTIN, bank details) and creates a `PENDING` shop with a unique `SHP…` code, `isOpen=false`, zone from `findZoneForPoint`. Notifies admins (`RETAILER_APPROVAL`). Does **not** grant `RETAILER` – admin approval does. At most 3 pending applications per user. → `201 { id, code, status }` |
| GET | `/application` | – | The caller's shops with `status`, `rejectionReason`, `zoneName` and a `form` object for pre-filling the wizard (the bank account number is never returned – `bankAccountNo: ""`). Works before approval. |
| PUT | `/application/:applicationId` | `shopRegistrationSchema` | Edit & resubmit a `PENDING`/`REJECTED` application (status back to `PENDING`, reason cleared, admins notified). `409 ALREADY_APPROVED` for approved shops. |

Errors: `422 OUT_OF_SERVICE_AREA` when the pin is outside every active zone; `409 TOO_MANY_PENDING`.
Audit: `SHOP_REGISTERED`, `SHOP_RESUBMITTED` (includes `ownerName`).

## Shops & settings

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/shops` | `shop:manage:own` | Caller's shops (id, code, name, status, isOpen, photo) – drives the shop switcher. |
| GET | `/shops/:shopId` | `shop:manage:own` | Full shop incl. hours, prep time, radius, licences, zone, masked bank details. |
| PATCH | `/shops/:shopId` | `shop:manage:own` | `shopSettingsSchema` (`isOpen`, `openingTime`, `closingTime`, `avgPrepMinutes`, `serviceRadiusKm`, `description`). Opening requires `APPROVED` (`409 SHOP_NOT_APPROVED`). Audited `SHOP_OPENED` / `SHOP_CLOSED` / `SHOP_SETTINGS_UPDATED`. |
| GET | `/shops/:shopId/dashboard` | `shop-reports:read:own` or `shop:manage:own` | `today {salesPaise, orders, cancelled}`, `pendingOrders`, `completedOrders`, `totalRevenuePaise`, `platformCommissionPaise`, `estimatedSettlementPaise` (unsettled delivered orders − commission − processed refunds), `unsettledOrders`, `awaitingPaymentVerification`, `lowStockCount`, `outOfStockCount`, `bestSellers[]` (30 days), `lowStock[]`, `salesSeries` / `ordersSeries` (14 IST days, `SeriesPoint[]`). "Sales" = items total − coupon discount. |

## Catalogue, inventory & products (`shop-inventory:manage:own`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/shops/:shopId/catalog-search?q` | Global catalogue variants (and the shop's own products) with the shop's current `listing` if any. Other shops' private products never appear. |
| GET | `/shops/:shopId/inventory?q&filter=low\|out\|unlisted\|listed&sort=name\|stock\|updated` | Paged rows: `productName`, `variantLabel`, `sku`, `barcode`, `mrpPaise`, `pricePaise`, `discountBps`, `availableQty`, `reservedQty`, `lowStockAt`, `isListed`, `version`, `isLow`, `ownProduct`. |
| PUT | `/shops/:shopId/inventory` | `listingSchema` upsert. New listing → stock booked as `INWARD "Initial stock"` via `adjustStock`; changed `availableQty` on an existing listing → `ADJUSTMENT`. `422 PRICE_ABOVE_MRP`. Price/discount/listed/low-stock changes audited (`LISTING_CREATED` / `LISTING_UPDATED`). `201` on create. |
| POST | `/shops/:shopId/inventory/adjust` | `stockAdjustSchema` (`delta`, `type`, `reason`, optional `expectedVersion`). `409 STALE_VERSION` if someone else changed the row, `409 INSUFFICIENT_STOCK` if it would go negative. Audited `STOCK_<TYPE>`. |
| GET | `/shops/:shopId/inventory/movements?variantId&type&from&to` | Paged ledger (`InventoryTransaction`) with product names and actor name. |
| GET | `/shops/:shopId/inventory/export.csv` | CSV: `sku,product,variant,barcode,mrp,price,discount_pct,stock,reserved,low_stock_at,listed` (rupees, formula-safe). |
| POST | `/shops/:shopId/inventory/import` | JSON `{ csv }` (≤ 2 MB, ≤ 2000 rows). Columns `sku` (required) + any of `price` (₹), `discount_pct`, `stock` (target qty), `listed` (yes/no); blank = keep. Every row validated and processed in its own transaction; stock differences go through `adjustStock` as `ADJUSTMENT "CSV import"`; an unlisted SKU is listed when the row has a price. → `{ total, updated, unchanged, errors, results: [{ row, sku, status: 'updated'\|'error', message }] }`. `422 CSV_INVALID` for a missing `sku` header or broken quoting. |
| POST | `/shops/:shopId/inventory/reconcile` | `{ counts: [{ variantId, countedQty }] }` – counted sellable units; each difference becomes `ADJUSTMENT "Stock count"`, all-or-nothing (`409 STOCK_CHANGED` if stock moved meanwhile). → `{ lines: [{variantId, before, counted, delta}], adjusted }`. |
| GET | `/shops/:shopId/products?q` | Products created by this shop with variants and this shop's listing per variant. |
| POST | `/shops/:shopId/products` | `productSchema` → `Product` (`createdByShopId`, unique slug, status `ACTIVE`) + variants + a listing per variant (base price, 0 stock). `409 CODE_TAKEN` for a used SKU/barcode. |
| GET / PUT | `/shops/:shopId/products/:productId` | Read / update an own product. Variants with `id` are updated, new ones created and listed, omitted ones soft-deleted (codes freed) and unlisted. Listings above a lowered MRP are capped. |
| DELETE | `/shops/:shopId/products/:productId` | Soft delete (`deletedAt`, `INACTIVE`), variants inactive, every listing unlisted. Only products created by this shop (else 404). |

## Orders (`shop-order:manage:own`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/shops/:shopId/orders` | `orderListQuery` (`status`, `scope=active\|completed\|cancelled`, `from`, `to`, `q` = order number) plus `statuses=ACCEPTED,PREPARING` for board tabs. Paged `OrderSummaryDTO`, `customerName` = first name only. Active queues sort oldest first. |
| GET | `/shops/:shopId/orders/counts` | `{ PLACED: n, ACCEPTED: n, … }` for active statuses (board badges). |

Actions use the order module: `GET /orders/:id`, `POST /orders/:id/transition {to, note?, prepMinutes?}`,
`POST /orders/:id/items`, `POST /orders/:id/request-rider`, `POST /orders/:id/payment/verify`.

## Merchant QR (`merchant-qr:manage:own`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/shops/:shopId/qrs` | QRs (not deleted), newest first, with `inUseAtCheckout` (the most recently updated active `APPROVED` QR). |
| POST | `/shops/:shopId/qrs` | `merchantQrSchema` (requires `ownershipDeclaration: true`). Created `ownershipStatus: PENDING`, admins notified, audited `MERCHANT_QR_SUBMITTED`. Max 10. |
| PATCH | `/shops/:shopId/qrs/:qrId` | `{ isActive }` – audited. QR details cannot be edited (that would bypass verification); upload a new one. |
| DELETE | `/shops/:shopId/qrs/:qrId` | Soft delete + deactivate, audited. |

## Payments, earnings, settlements, reports

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/shops/:shopId/payments?status` | `shop-order:manage:own` | UPI orders; default = open orders whose payment is `PENDING`/`AWAITING_VERIFICATION`/`PARTIALLY_PAID`/`DISPUTED`. Rows: `orderId`, `orderNumber`, statuses, `amountPaise`, `receivedPaise`, `customerReference` (customer's claim, informational only), first name. |
| GET | `/shops/:shopId/settlements` | `shop-reports:read:own` | Paged `RetailerSettlement` with `orderCount`. |
| GET | `/shops/:shopId/earnings?from&to` | `shop-reports:read:own` | By delivery date (default last 30 days, max 366): `grossPaise`, `commissionPaise`, `refundsPaise`, `netPaise`, `unsettledPaise`, `unsettledOrders`, `paidOutPaise`, daily `series`. |
| GET | `/shops/:shopId/reports/sales.csv?from&to` | `shop-reports:read:own` | One row per order placed in range: amounts in rupees, `commission` and `shop_net` for delivered orders. |

## Settlement generation (service contract)

`generateSettlements(periodStart, periodEnd): Promise<number>` in `settlement.service.ts` (called by admin and jobs):
one `RetailerSettlement` per shop for `DELIVERED` shop orders with `deliveredAt ∈ [start, end)` whose `Commission`
has no `settlementId`. `gross = Σ(itemsTotal − couponDiscount)`, `commission = Σ commission.amountPaise`,
`adjustments = −Σ PROCESSED refunds`, `net = gross − commission + adjustments`. Commissions are linked in the same
transaction with a conditional update; the unique `(shopId, periodStart, periodEnd)` makes re-runs no-ops. Late
deliveries for a period whose settlement is still `PENDING` are added to it. Returns the number **created**.
Pure maths: `settlement.calc.ts` (`computeSettlement`), unit-tested.
