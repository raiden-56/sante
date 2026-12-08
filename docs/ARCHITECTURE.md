# SANTHE – Architecture

SANTHE (ಸಂತೆ, "market") is a multi-vendor quick-commerce platform for Gadag district. Customers buy from
company-owned **warehouses** (dark stores) and approved **local retailers**. One storefront, separate
inventory and fulfilment per location.

## 1. System overview

```
             ┌──────────────────────────── apps/web (React PWA) ─────────────────────────────┐
             │  /            customer storefront     /retailer   shop dashboard               │
             │  /delivery    rider app               /warehouse  dark-store ops               │
             │  /admin       super-admin console     shared design system, i18n (en/kn)       │
             └──────────────┬───────────────────────────────────────┬────────────────────────┘
                     REST /api/v1 (JWT)                       Socket.IO (JWT handshake)
             ┌──────────────▼───────────────────────────────────────▼────────────────────────┐
             │                       apps/api  (Express + TypeScript)                         │
             │  middleware: helmet · cors · rate-limit · auth · RBAC · zod validation ·       │
             │              idempotency · error handler · audit                               │
             │  modules: auth · users · locations · catalog · inventory · cart · orders ·     │
             │           payments · delivery · retailers · warehouses · admin · support ·     │
             │           notifications · reviews · coupons · analytics · uploads             │
             │  services: pricing (shared) · allocation · reservation · eta · settlement      │
             │  jobs:     reservation expiry · low-stock scan · settlement generation         │
             └───────┬───────────────────┬───────────────────┬──────────────────┬────────────┘
                PostgreSQL (Prisma)   Redis (optional)   Storage adapter     Push / SMS adapters
                                      socket adapter,    local disk → S3/    web-push (VAPID) /
                                      rate limits, jobs  Cloudinary pending  SMS pending config
```

`packages/shared` holds code both sides must agree on: enums, Zod request schemas, response DTOs,
the pricing engine, the order/payment state machines, permission codes and geo/ETA helpers.

## 2. Module boundaries (API)

| Module | Owns | Talks to |
|---|---|---|
| auth | OTP, password, JWT, refresh rotation, passkeys (WebAuthn), sessions | users, audit |
| locations | locations, PIN codes, service zones, serviceability check | – |
| catalog | categories, brands, products, variants, search, offers | inventory (read) |
| inventory | shop & warehouse stock, ledger, batches, transfers, reservation service | audit, notifications |
| cart | per-source carts, live pricing preview | catalog, inventory, pricing, locations |
| orders | checkout transaction, state machine, cancellation, allocation | inventory, payments, delivery, notifications |
| payments | merchant QRs, payment transactions, verification ledger, reconciliation, refunds | orders, audit |
| delivery | rider onboarding, availability, assignment, tracking, OTP handover, earnings | orders, payments |
| retailers | shop registration, approval, settings, reports, settlements | inventory, orders |
| warehouses | warehouses, staff, suppliers, purchase orders, picking/dispatch | inventory, orders |
| admin | KPIs, analytics, users/roles, settings, audit log, broadcasts | all (read) |
| support | tickets, messages | orders |
| notifications | in-app notifications, web-push fan-out, Socket.IO emit | – |

Rules: a module exposes a router (`*.routes.ts`) and a service (`*.service.ts`). Routers only parse,
authorise and call services. Services hold business logic and run Prisma transactions.
Cross-module calls go service → service, never router → another module's Prisma models.

## 3. Key design decisions

**Money in paise.** All amounts are integers (₹1 = 100 paise). The shared `calculatePricing` is the only
price maths; the API runs it inside the checkout transaction against database prices. The client sends
`expectedTotalPaise`; if the server total differs the order is refused with the fresh breakdown
(`409 PRICE_CHANGED`) so the customer never pays a surprise amount.

**Inventory per location.** `ShopInventory` and `WarehouseInventory` are separate tables keyed by
(location, variant). There is no global stock. Every change writes an `InventoryTransaction` ledger row.

**Reservation without overselling.** Checkout reserves stock with a single conditional statement:
`UPDATE … SET availableQty = availableQty - q, reservedQty = reservedQty + q WHERE id = ? AND availableQty >= q`.
If any line affects zero rows the whole transaction rolls back (`409 OUT_OF_STOCK`). Two customers
racing for the last unit: exactly one wins. Reservation policy (`inventory.reservation` setting):
`ON_PLACE` (default) or `ON_ACCEPT`. Cancel/reject releases (`RELEASE`), delivery commits (`COMMIT`).

**Idempotency.** Checkout requires a client UUID `idempotencyKey`; `(customerId, idempotencyKey)` is unique,
so a retried request after a network drop returns the original order instead of a duplicate.
Payment verifications carry their own unique key; repeating a confirmation is a no-op.

**One source per checkout.** Carts are per (customer, source). The cart screen shows each source's cart
with its own delivery fee and ETA, and each checks out as its own order.

**Manual UPI QR payments.** Merchants upload their QR; admins verify ownership before it is shown to
customers. Customer-supplied UTRs are stored as information only. Only an authenticated rider assigned to
the order, the shop owner, or warehouse staff for that warehouse can confirm (`PaymentVerification`
row: actor, amount, reference, timestamp, IP). Rows are immutable; admins reverse with a reason, which
adds a `REVERSE` row. Gateway payments plug in through `PaymentProvider` without changing checkout.

**Delivery OTP.** A 4-digit OTP is generated at dispatch, stored hashed, shown only to the customer.
The rider must submit it to complete delivery; UPI orders also require a VERIFIED payment, COD orders
record cash collection.

**ETA honesty.** `estimateEtaMinutes` uses distance × road factor, prep time, current queue vs capacity and
rider availability. No fixed promise.

**Allocation.** When a customer browses, offers from every serviceable location are ranked by the
admin-configured strategy (`WAREHOUSE_FIRST`, `NEAREST`, `FASTEST`, `RETAILER_FIRST`) with a max distance.

**Auth.** Access JWT (15 min) in memory; refresh token (30 days) in an `httpOnly`, `SameSite=Strict`
cookie scoped to `/api/v1/auth`, rotated on every use with family-based reuse detection. Refresh/logout
also require the `X-CSRF-Token` header matching the `santhe_csrf` cookie (double submit).
Passkeys via WebAuthn (`@simplewebauthn`) – fingerprint / Face ID stay on the device. Passwords hashed
with Argon2id. Roles and payment statuses are always read from the database, never from the client.

**Realtime.** Socket.IO authenticates with the access token. Rooms: `user:{id}`, `order:{id}`
(customer, source staff, assigned rider, admins only), `shop:{id}`, `warehouse:{id}`, `admin`.

**Integrations pending configuration** (clear interfaces, honest status in `/api/v1/health`):
SMS OTP (dev prints to API log), S3/Cloudinary (dev stores files on local disk), web push (needs VAPID
keys), Google OAuth (needs client ID), payment gateway, map tiles (uses public OSM tiles in dev).

## 4. Frontend structure

```
apps/web/src
  app/          store (RTK), router, theme (MUI + Tailwind tokens), i18n, providers
  shared/       api client, socket, hooks, utils, components/ (ProductCard, SlideToConfirm, …)
  features/
    auth/       login (OTP · password · passkey), register, forgot password
    customer/   home, search, category, product, cart, checkout, payment, orders, tracking, account
    retailer/   register, dashboard, products, inventory, orders, payments/QR, settlements, reports
    warehouse/  dashboard, inventory, inward, batches/expiry, picking, dispatch, suppliers, POs, transfers
    delivery/   onboarding, home (online toggle), assignment, payment verification, OTP, earnings
    admin/      dashboard, approvals, users, shops, warehouses, riders, catalogue, orders, payments,
                refunds, settlements, coupons, locations/zones, support, notifications, roles, settings, audit
```

Server state is fetched with RTK Query (cache + invalidation); only cart badge, auth and UI preferences
live in plain slices. Business logic stays in hooks/services; components render.

See also: [DATABASE.md](DATABASE.md), [USER_JOURNEYS.md](USER_JOURNEYS.md), [API.md](API.md),
[SECURITY.md](SECURITY.md), [ROADMAP.md](ROADMAP.md).
