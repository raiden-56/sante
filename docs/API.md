# API reference

Base URL: `/api/v1`.

- **Authentication:** `Authorization: Bearer <access token>`. Refresh and logout also use the `santhe_rt`
  cookie and the `X-CSRF-Token` header.
- **Envelope:** `{ data }`; lists `{ data, meta: { page, pageSize, total, totalPages } }`; errors
  `{ error: { code, message, details? } }`.
- **Schemas:** request bodies are the Zod schemas in `packages/shared/src/schemas.ts`; response shapes are
  in `packages/shared/src/dto.ts`.

| Area | Mount | Detail |
|---|---|---|
| Auth, account, notifications, uploads | `/auth`, `/me`, `/uploads` | [api/auth.md](api/auth.md) |
| Locations, catalogue, reviews, addresses | `/locations`, `/catalog`, `/reviews`, `/me/addresses` | [api/catalog.md](api/catalog.md) |
| Retailer | `/retailer` | [api/retailer.md](api/retailer.md) |
| Warehouse | `/warehouses` | [api/warehouse.md](api/warehouse.md) |
| Admin | `/admin` | [api/admin.md](api/admin.md) |
| Support | `/support` | [api/support.md](api/support.md) |
| Cart, orders, payments, delivery | see below | – |

## Cart (`/cart`, customer)

| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/cart` | `addressId` or `lat,lng` | One `CartDTO` per fulfilment source, server-priced |
| PUT | `/cart/items` | `cartItemSchema` | Set quantity (0 removes); 422 `INSUFFICIENT_STOCK` / `NOT_LISTED` |
| PATCH | `/cart/items/:id` | `{ savedForLater }` | Save for later |
| DELETE | `/cart/items/:id` | – | Remove line |
| POST | `/cart/coupon` | `applyCouponSchema` | 400 `COUPON_INVALID` with reason |

## Orders (`/orders`)

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/orders/checkout` | customer | `checkoutSchema`. 201 new, 200 idempotent replay. Errors: 409 `PRICE_CHANGED` (details.cart), 422 `OUT_OF_STOCK`, `OUT_OF_SERVICE_AREA`, `PAYMENT_UNAVAILABLE`, `COUPON_INVALID`, `CHECKOUT_BLOCKED` |
| GET | `/orders` | customer | Own orders, `scope=active\|completed\|cancelled` |
| GET | `/orders/:id` | anyone related | Customer, shop owner, warehouse staff, assigned rider or admin; others get 404 |
| GET | `/orders/:id/invoice` | related | Printable HTML invoice |
| POST | `/orders/:id/transition` | store / admin | `{ to, note?, prepMinutes? }` for ACCEPTED, REJECTED, PREPARING, PACKED, CANCELLED |
| POST | `/orders/:id/cancel` | customer / store / admin | `{ reason }`; customers only before preparation |
| POST | `/orders/:id/items` | store | Mark items unavailable / suggest replacement |
| POST | `/orders/:id/reorder` | customer | Copy items back to the cart |
| POST | `/orders/:id/request-rider` | store | Offer to the next rider |
| POST | `/orders/:id/reassign` | super admin | `{ partnerId?, reason }` |

## Payments (`/orders/:id/payment`)

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/` | related | `PaymentDTO` with merchant QR, UPI intent (verified merchants only) and the verification ledger |
| POST | `/reference` | customer | `{ transactionRef? }` moves to AWAITING_VERIFICATION. Information only. |
| POST | `/verify` | assigned rider, shop owner, warehouse staff | `verifyPaymentSchema` (requires `merchantSideConfirmed: true`, `idempotencyKey`). 201 new, 200 replay, 409 `ALREADY_VERIFIED`. COD: rider records cash. |
| POST | `/reverse` | super admin | `reversePaymentSchema` (reason required). Appends a REVERSE row. |
| POST | `/dispute` | customer / admin | `{ reason, idempotencyKey }` |

## Delivery (`/delivery`)

| Method | Path | Notes |
|---|---|---|
| POST | `/register` | Apply as a delivery partner (`riderRegistrationSchema`) |
| GET | `/me` | Rider profile and status |
| PATCH | `/availability` | `{ isOnline }`. Going offline is refused during an active delivery. |
| POST | `/location` | `{ lat, lng }` broadcast to watched order rooms |
| GET | `/assignments?scope=active\|history` | Own assignments only |
| GET | `/assignments/:id` | 404 for another rider's assignment |
| POST | `/assignments/:id/respond` | `{ accept, reason? }`. A reject re-offers to the next rider. |
| POST | `/assignments/:id/pickup` | RIDER_ASSIGNED → PICKED_UP |
| POST | `/assignments/:id/start` | PICKED_UP → OUT_FOR_DELIVERY |
| POST | `/assignments/:id/complete` | `{ otp }`. Requires a VERIFIED payment; 422 `OTP_INVALID`, 409 `PAYMENT_NOT_VERIFIED`. |
| GET | `/earnings` | Today, week and total, cash in hand |

## Realtime (Socket.IO, path `/socket.io`)

Connect with `auth: { token }`. The server joins you to `user:{id}`, plus `shop:{id}`, `warehouse:{id}`,
`riders` and `admin` rooms as your roles allow. Emit `order:watch` with an order id to join its room
(ownership is checked). Events: `order:updated`, `order:new`, `payment:updated`, `assignment:offered`,
`rider:location`, `notification:new`.

## Health

`GET /api/v1/health` returns database status and the configuration status of each integration.
