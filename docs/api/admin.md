# Admin API (`/api/v1/admin`)

Super admin console. Source: `apps/api/src/modules/admin/` (`admin.routes.ts` mounts one sub-router per area).

- Every route needs a signed-in user (`Authorization: Bearer …`) **and** the permission listed. Permissions are read
  from the database on every request, so role changes and suspensions apply immediately.
- `SUPPORT_AGENT` has `ticket:manage` + `order:manage:all`: read access to orders (list here, detail via `GET /orders/:id`)
  and the support desk (`docs/api/support.md`). Everything else is super admin only by default.
- Every mutation writes an `AuditLog` row (`before` / `after`) in the same transaction. Destructive or
  irreversible actions require a `reason` (≥ 5 characters) that is stored in the audit log.
- Envelope: `{ data }`; lists `{ data, meta: { page, pageSize, total, totalPages } }`; errors `{ error: { code, message, details } }`.
- Lists accept `page` (default 1), `pageSize` (default 20, max 100) and `q` (search).
- Date filters `from` / `to` accept ISO timestamps or `YYYY-MM-DD`. A date-only value is an IST calendar day and
  `to` includes that whole day. Reports default to the last 30 days.
- Money is integer paise; rates are basis points (1000 = 10 %).

## Dashboard and analytics

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/dashboard?from&to` | `admin:dashboard` | `{ range, kpis: KpiDTO, charts }` |
| GET | `/analytics?from&to` | `admin:dashboard` | Deeper analytics (below) |
| GET | `/approvals/counts` | `shop:approve` \| `rider:manage` \| `admin:dashboard` | `{ shops, riders, merchantQrs, total, openRefunds, openTickets }` for nav badges |

**KPI formulas** (`analytics.service.ts`):

| Field | Formula |
|---|---|
| `gmvPaise` | Σ `Order.totalPaise` of DELIVERED orders with `deliveredAt` in range |
| `commissionPaise` | Σ `Order.commissionPaise` of DELIVERED **shop** orders in range (warehouse orders carry no commission) |
| `revenuePaise` | commission + Σ `deliveryFeePaise` + Σ `handlingFeePaise` of DELIVERED orders in range |
| `orders` | orders placed in range (any status) |
| `activeCustomers` | distinct customers who placed an order in range |
| `retailers` / `warehouses` / `deliveryPartners` | currently APPROVED shops / active warehouses / APPROVED riders |
| `pendingApprovals` | PENDING shops + PENDING riders + PENDING merchant QRs (now) |
| `pendingPayments` | payment transactions PENDING / AWAITING_VERIFICATION / PARTIALLY_PAID / DISPUTED on non-cancelled orders (now) |
| `cancelledOrders` | CANCELLED or REJECTED with `cancelledAt` in range |
| `refundsPaise` | Σ PROCESSED refunds with `processedAt` in range |
| `deliverySuccessRate` | delivered ÷ (delivered + CANCELLED orders that had been picked up), 0–1; 0 when nothing was attempted |

**Charts** (`charts.*`): `dailyRevenue` (net revenue per IST day, gaps filled with 0), `weeklyOrders` (orders placed per
IST week, label = Monday), `monthlyRevenue` (net revenue for the 12 months ending at `to`), `categorySales`
(Σ delivered line totals by top-level category, top 12), `retailerPerformance[]`
`{ shopId, name, orders, delivered, cancelled, gmvPaise, commissionPaise, avgPrepMinutes, rating }` (top 10 by GMV),
`warehousePerformance[]` `{ warehouseId, name, code, orders, delivered, cancelled, gmvPaise, avgPickMinutes, avgDeliveryMinutes }`,
`deliveryPerformance[]` `{ partnerId, name, deliveries, avgDeliveryMinutes (pickup→handover), rejectedOffers, earningsPaise, rating }`.

**Analytics** response: `demandByZone[]` `{ zoneId, zoneName, locationId, locationName, orders, delivered, gmvPaise, customers }`,
`demandByLocation[]`, `gmvVsNet[]` `{ label, gmvPaise, netRevenuePaise }` per day, `retailers[]` (top 50), `warehouses[]`,
`riders[]` (top 50), `retention` `{ customers, repeatCustomers, repeatOrderRate, returningCustomers, newCustomers, ordersPerCustomer }`
(customers with a delivered order in range; repeat = 2+ in range; returning = had a delivered order before `from`),
`topProducts[]` `{ variantId, productName, variantLabel, quantity, revenuePaise, orders }`,
`reconciliation` `{ byStatus[], byType[], codCashInHandPaise, deliveredNotVerified }`.

## Users, roles and permissions

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/users?q&role&status` | `user:manage` | Paged `{ id, fullName, email, phone, status, locale, roles[], lastLoginAt, createdAt, isSystem }` |
| GET | `/users/:id` | `user:manage` | Detail + `roleDetails`, `shops`, `warehouses`, `rider`, `stats { orders, activeSessions, tickets }`, `recentOrders` |
| PATCH | `/users/:id/status` | `user:manage` | `userStatusSchema` `{ status: ACTIVE\|SUSPENDED, reason }`. Suspending revokes every session, forces a rider offline and withdraws open offers. You cannot change yourself; the last active super admin cannot be suspended (`409 LAST_SUPER_ADMIN`); the system account is immutable |
| PUT | `/users/:id/roles` | `role:manage` | `userRolesSchema` `{ roles: RoleCode[] }` replaces the set. Cannot remove your own SUPER_ADMIN or the last one |
| GET | `/roles` | `role:manage` \| `user:manage` | `{ id, code, name, description, isSystem, immutable, userCount, permissions[] }` |
| GET | `/permissions` | `role:manage` \| `user:manage` | `{ id, code, description }[]` |
| PUT | `/roles/:id/permissions` | `role:manage` | `{ permissions: string[] }` replaces the role's permissions. SUPER_ADMIN is immutable (`403`) |

## Shops and merchant QR verification

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/shops?status&category&zoneId&q` | `shop:approve` | Paged shop rows (owner, zone, commission, status) |
| GET | `/shops/:id` | `shop:approve` | Full detail: licences, photos, owner (PAN and bank account **masked**), merchant QRs, stats, decision history |
| POST | `/shops/:id/decision` | `shop:approve` | `approvalDecisionSchema`. APPROVED sets `approvedAt`, `approvedById`, optional `commissionBps`, clears the rejection reason and grants the owner the `RETAILER` role. REJECTED (from DRAFT/PENDING) and SUSPENDED (from APPROVED) need a reason and set `isOpen=false`. Owner is notified (`SHOP_DECISION`). Invalid moves → `409 INVALID_DECISION` |
| PATCH | `/shops/:id/commission` | `settlement:manage` \| `shop:approve` | `{ commissionBps: 0–5000 \| null, reason }` – shop override; `null` = use category rates |
| GET | `/merchant-qrs?status&ownerType&q` | `shop:approve` \| `payment:reconcile` | Paged QRs with owner name, verifier, timestamps |
| POST | `/merchant-qrs/:id/decision` | `shop:approve` | `{ decision: APPROVED\|REJECTED, reason? }` (reason required to reject; rejecting deactivates the QR). Sets `verifiedById/At`; notifies the shop owner |

## Warehouses and staff

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/warehouses?active&zoneId&q` | `warehouse:manage` | Paged, with zone, staff count, SKU count, active orders |
| GET | `/warehouses/:id` | `warehouse:manage` | Detail + staff + QRs + `stats { lowStockItems, deliveredOrders, gmvPaise }` |
| POST | `/warehouses` | `warehouse:manage` | `warehouseSchema` (code unique, zone must exist) |
| PATCH | `/warehouses/:id` | `warehouse:manage` | Partial `warehouseSchema` |
| DELETE | `/warehouses/:id` | `warehouse:manage` | `{ reason }` soft delete; refused while orders are in progress (`409 HAS_ACTIVE_ORDERS`); deactivates staff links |
| GET | `/warehouses/:id/staff` | `warehouse:manage` | Staff rows `{ id, userId, fullName, phone, position, isActive }` |
| POST | `/warehouses/:id/staff` | `warehouse:manage` | `warehouseStaffSchema` `{ phone, fullName, position }`. Finds the user by phone or creates one (ACTIVE, CUSTOMER role, signs in by OTP). Grants `WAREHOUSE_MANAGER` for MANAGER, otherwise `WAREHOUSE_STAFF`. Re-adding reactivates |
| DELETE | `/warehouses/:id/staff/:staffId` | `warehouse:manage` | `{ reason }` deactivates; removes the warehouse role when no other active assignment needs it |

## Delivery partners

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/riders?status&online&zoneId&q` | `rider:manage` | Paged, with active assignments, deliveries, cash in hand |
| GET | `/riders/:userId` | `rider:manage` | Detail: documents, vehicle, licence, location, earnings, last 15 assignments, history |
| POST | `/riders/:userId/decision` | `rider:manage` | `approvalDecisionSchema`. APPROVED grants `DELIVERY_PARTNER`. REJECTED / SUSPENDED need a reason and force offline; suspending withdraws open offers (re-offered to others) and is refused while the rider has an accepted / picked-up order (`409 ACTIVE_DELIVERY`) |
| POST | `/riders/:userId/cash-deposit` | `rider:manage` | `{ amountPaise ≥ 1, reference }` reduces `cashInHandPaise` with a conditional update – never below 0 (`409 EXCEEDS_CASH_IN_HAND`). Audited as `RIDER_CASH_DEPOSIT` |

## Catalogue

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/categories?q&active` | `catalog:manage` | All categories with parent, product/child counts, `commissionBps`, `taxBps` |
| POST / PATCH | `/categories`, `/categories/:id` | `catalog:manage` | `categorySchema` (+ `imageUrl`); two levels max; slug unique |
| DELETE | `/categories/:id` | `catalog:manage` | `{ reason }` soft delete; refused while it has products or sub-categories (`409 CATEGORY_IN_USE`) |
| GET | `/brands?local&q` | `catalog:manage` | Paged brands with product counts |
| POST / PATCH / DELETE | `/brands`, `/brands/:id` | `catalog:manage` | `brandSchema` (+ `logoUrl`); delete refused while products use it |
| GET | `/products?q&categoryId&brandId&status&shopCreated` | `catalog:manage` | Paged product rows (search also matches SKU / barcode) |
| GET | `/products/:id` | `catalog:manage` | Product with variants |
| POST | `/products` | `catalog:manage` | `productSchema`; slug generated from the name (`toor-dal`, `toor-dal-2`, …); SKUs/barcodes must be unique |
| PATCH | `/products/:id` | `catalog:manage` | Partial `productSchema`. When `variants` is sent it is the full list: ids update, new rows create, omitted variants are deactivated (never deleted) |
| PATCH | `/products/:id/status` | `catalog:manage` | `{ status: ACTIVE\|INACTIVE\|PENDING_APPROVAL, reason }` (reason required unless activating) |

## Orders

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/orders?status&sourceType&shopId&warehouseId&zoneId&paymentStatus&paymentType&customerId&riderId&from&to&q&sort&dir` | `order:manage:all` | Paged `OrderSummaryDTO` + `customerName`, `zoneName`, `riderName`, `cancelReason`. `status` / `paymentStatus` accept comma lists; `q` matches order number, customer name or phone |

Actions reuse existing endpoints: `GET /orders/:id` (detail incl. timeline and payment ledger), `POST /orders/:id/cancel`,
`POST /orders/:id/transition`, `POST /orders/:id/reassign` (`order:manage:all`), `POST /orders/:id/payment/reverse`
(`payment:reverse`), `POST /orders/:id/payment/dispute`.

## Payments and refunds

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/payments?status&type&sourceType&shopId&warehouseId&mismatch&from&to&q` | `payment:reconcile` | Reconciliation rows: order number/status, customer, source, type, status, amount, received, difference, customer reference ("customer says – not proof"), merchant, last verification `{ action, actorName, actorRole, amountPaise, transactionRef, reason, at }`. `mismatch=true` → received ≠ amount |
| GET | `/payments/summary?from&to` | `payment:reconcile` | `{ totals { count, amountPaise, receivedPaise, outstandingPaise }, byStatus[], byType[], bySource[], codCashInHand[] { partnerId, name, phone, cashInHandPaise, isOnline }, codCashInHandTotalPaise }` |
| GET | `/refunds?status&from&to&q` | `refund:manage` | Paged refunds with order/payment context and `refundablePaise` |
| POST | `/refunds` | `refund:manage` | `{ orderId, amountPaise, reason }` opens a refund manually; amount ≤ received − open/processed refunds |
| POST | `/refunds/:id/decision` | `refund:manage` | `refundDecisionSchema` + `note`. REQUESTED → APPROVED / REJECTED (note ≥ 5) / PROCESSED (needs `method`); APPROVED → PROCESSED / REJECTED. A refund can never exceed received − refunds already PROCESSED (`422 REFUND_EXCEEDS_RECEIVED`). When the processed total reaches the received amount the payment and the order become REFUNDED. Customer notified (`REFUND_UPDATE`) |

Reversing a wrong confirmation: `POST /orders/:id/payment/reverse` (`payment:reverse`, reason ≥ 10, idempotency key).

## Settlements and commissions

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/settlements?status&shopId&from&to&q` | `settlement:manage` | Paged rows + `summary[] { status, count, netPaise }` |
| GET | `/settlements/:id` | `settlement:manage` | Settlement with its commission rows and masked payout account |
| POST | `/settlements/generate` | `settlement:manage` | `{ periodStart, periodEnd }` (end > start, ≤ 92 days, not in the future) → `generateSettlements()`; returns `{ created }`. Idempotent per period |
| POST | `/settlements/:id/pay` | `settlement:manage` | `{ reference, note? }` → PAID with `paidAt`; shop owner notified. Paid settlements are final |
| PATCH | `/settlements/:id/status` | `settlement:manage` | `{ status: PENDING\|PROCESSING\|ON_HOLD, reason }` |

Commission configuration: category `commissionBps` (catalogue) and shop overrides (`/shops/:id/decision` with
`commissionBps`, or `PATCH /shops/:id/commission`).

## Coupons and promotions

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/coupons?active&state=live\|scheduled\|expired&q` | `coupon:manage` | Paged coupons with `shopName`, `state` |
| POST / PATCH | `/coupons`, `/coupons/:id` | `coupon:manage` | `couponSchema`; `endsAt > startsAt`; PERCENT needs `valueBps > 0`, FLAT needs `flatPaise > 0`; code unique |
| DELETE | `/coupons/:id` | `coupon:manage` | `{ reason }` soft delete (code freed for reuse, row kept for order history) |
| GET | `/promotions?placement&q` | `coupon:manage` | Paged banners with `state` |
| POST / PATCH | `/promotions`, `/promotions/:id` | `coupon:manage` | `{ title, titleKn?, subtitle?, imageUrl?, linkUrl? (in-app path), placement: HOME_CAROUSEL\|FESTIVAL\|LOCAL_SPECIAL, sortOrder, startsAt, endsAt, isActive }` |
| DELETE | `/promotions/:id` | `coupon:manage` | `{ reason }` (banner removed; copy kept in the audit log) |

## Locations and zones

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/locations?active&q` | `zone:manage` | Towns with active PIN codes and zone count |
| POST / PATCH | `/locations`, `/locations/:id` | `zone:manage` | `locationSchema`; `pincodes` is the full list (a PIN code active in another town → `409 PINCODE_TAKEN`) |
| PATCH | `/locations/:id/active` | `zone:manage` | `{ isActive, reason? }` (reason required to deactivate) |
| DELETE | `/locations/:id` | `zone:manage` | `{ reason }` soft delete of the town and its zones; refused with active orders |
| GET | `/zones?locationId&active` | `zone:manage` | Zones with fees, counts of warehouses/shops/riders and active orders |
| POST / PATCH | `/zones`, `/zones/:id` | `zone:manage` | `zoneSchema` (fees in paise) |
| PATCH | `/zones/:id/active` | `zone:manage` | `{ isActive, reason? }` |
| DELETE | `/zones/:id` | `zone:manage` | `{ reason }` soft delete; refused while the zone has orders in progress (`409 HAS_ACTIVE_ORDERS`); unlinks warehouses/shops/riders |

## Notifications

| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/notifications/broadcast` | `notification:broadcast` | `broadcastSchema` `{ roles[], title, body }` → `202 { broadcastId, recipients }`. Sent to every ACTIVE user with any of the roles, in batches of 200, after the response; respects users' promotion preference |
| GET | `/notifications/history` | `notification:broadcast` | Paged broadcasts grouped by `broadcastId`: `{ title, body, roles, sentAt, sentByName, recipients, read }` |

## Settings

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/settings` | `settings:manage` | Every key in `SETTING_DEFAULTS` merged with the stored value: `{ key, value, defaultValue, isDefault, description, updatedAt, updatedByName }` |
| PUT | `/settings/:key` | `settings:manage` | `{ value }` validated per key (`settings.schemas.ts`), stored, cache invalidated (`invalidateSetting`) |

Keys: `pricing` `{ pricesIncludeTax, includedKm }`; `allocation.rules` (`allocationRulesSchema`);
`inventory.reservation` `{ policy: ON_PLACE|ON_ACCEPT }`; `orders.cancellation`
`{ customerCancellableStatuses ⊆ [PLACED, ACCEPTED, PREPARING] incl. PLACED, autoRejectAfterMinutes 2–240 }`;
`delivery.earnings` `{ basePaise, perKmPaise, includedKm }`; `payments.cod` `{ enabled, maxOrderPaise }`;
`app.general` `{ supportPhone, supportEmail, maintenanceMode }`. Unknown keys → 404.

## Audit log (read only)

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/audit-logs?action&entityType&entityId&actorId&from&to&q` | `audit:read` | Paged entries with actor name/email/role, before/after, IP, user agent. `action` supports a trailing `*` prefix match (e.g. `PAYMENT_*`) |
| GET | `/audit-logs/facets` | `audit:read` | `{ actions[], entityTypes[] }` for filters |

There is deliberately no endpoint to edit or delete audit rows.

## Background jobs (`apps/api/src/jobs/`)

`startJobs()` / `stopJobs()` (called by `server.ts`). Each run takes `pg_try_advisory_xact_lock(key)` inside one
interactive transaction, so only one API instance runs a job at a time and the lock is released automatically when
the run ends; errors are logged, never thrown. Disabled when `NODE_ENV=test` or `DISABLE_JOBS=true`.

| Job | Every | Does |
|---|---|---|
| `expire-rider-offers` | 1 min | OFFERED > 90 s → REJECTED ("No response") and `offerToNextRider`; re-offers PACKED orders with no open assignment when an idle online rider who has not declined exists |
| `auto-reject-orders` | 1 min | PLACED orders older than `orders.cancellation.autoRejectAfterMinutes` → REJECTED via `transitionOrder` as the system user (`system@santhe.internal`, SUPER_ADMIN, no password/phone, no tokens) with reason "Store did not respond in time" |
| `low-stock-scan` | 30 min | Listed shop/warehouse items with `availableQty ≤ lowStockAt` → `LOW_STOCK` notification to the shop owner / active warehouse staff, at most once per item per 12 h (de-duplicated on `data.sourceId` + `data.variantId`), max 25 per location per run |
| `weekly-settlements` | 1 h | On Monday after 02:00 IST, if last week (Mon 00:00 → Mon 00:00 IST) has no settlements, calls `generateSettlements` |
| `cleanup` | 24 h | Deletes expired OTP codes, WebAuthn challenges, password reset tokens, sessions expired > 7 days, idempotency records > 2 days |
