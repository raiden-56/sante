# Database

PostgreSQL via Prisma. The source of truth is [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma).
Migrations live in `apps/api/prisma/migrations`.

## Conventions

- UUID primary keys, `createdAt` / `updatedAt` on every table.
- Soft delete (`deletedAt`) on business entities: users, shops, warehouses, products, variants, coupons,
  addresses, zones, payment methods and suppliers.
- **Money is integer paise.** Rates are integer basis points (`1000` = 10 %).
- Enums for every state, mirrored in `packages/shared/src/enums.ts`.

## Entity groups

| Group | Tables |
|---|---|
| Identity & RBAC | User, Role, Permission, RolePermission, UserRole, Session (refresh-token families), OtpCode, PasswordResetToken, Passkey, WebAuthnChallenge |
| Profiles | CustomerProfile, RetailerProfile, DeliveryPartner, WarehouseStaff |
| Geography | Location (town), Pincode, ServiceZone (circle + fees + minimum order + ETA), CustomerAddress |
| Fulfilment locations | Shop, Warehouse |
| Catalogue | Category (commission + GST), Brand, Product (EN/KN names, search keywords), ProductVariant (SKU, barcode, MRP) |
| Inventory | ShopInventory, WarehouseInventory (per location × variant), InventoryTransaction (ledger), InventoryBatch (expiry), Supplier, PurchaseOrder, StockTransfer |
| Shopping | Cart (one per customer × source), CartItem |
| Orders | Order, OrderItem (price snapshot), OrderStatusHistory |
| Delivery | DeliveryAssignment, DeliveryTracking, DeliveryEarning |
| Payments | PaymentMethod (merchant QR), PaymentTransaction, PaymentVerification (ledger), Refund, Commission, RetailerSettlement |
| Engagement | Coupon, Promotion, Review, SavedProduct, FavouriteShop, RecentlyViewed |
| Platform | Notification, NotificationPreference, PushSubscription, SupportTicket, TicketMessage, AuditLog, AppSetting, IdempotencyRecord |

## Integrity rules

Hand-written SQL at the end of the init migration adds the rules Prisma cannot express:

- `availableQty`, `reservedQty`, `damagedQty` and batch `remainingQty` can never be negative.
- An order, cart or merchant QR belongs to exactly one fulfilment location (shop **xor** warehouse,
  matching `sourceType`).
- Order, item, payment and cart amounts and quantities are non-negative; review ratings are 1–5.
- Partial unique indexes ensure one cart per customer per shop or warehouse.
- `PaymentVerification` and `AuditLog` are **append-only**: a trigger rejects `UPDATE` and `DELETE`.

## Inventory model

There is no global stock figure. Each location holds its own row per variant:

```
availableQty ──reserve──▶ reservedQty ──commit (delivered)──▶ (sold)
      ▲                         │
      └───────release (cancel/reject)
```

Every change is one conditional `UPDATE … WHERE availableQty >= q` (or `reservedQty >= q`) in the
order's transaction, plus an `InventoryTransaction` row (`RESERVE`, `RELEASE`, `COMMIT`, `INWARD`,
`ADJUSTMENT`, `DAMAGED`, `EXPIRED`, `TRANSFER_OUT/IN`, `RETURN`) with the balance after the change.
`Order.stockReserved` / `stockCommitted` make release and commit happen at most once. Manual edits use
the row `version` for optimistic locking.

## Payment model

- `PaymentMethod`: a merchant's UPI QR, owned by one shop or warehouse. It is used at checkout only after
  an admin verifies ownership (`ownershipStatus = APPROVED`).
- `PaymentTransaction`: one per order, with `status`, `amountPaise` and `receivedPaise`.
  `customerReference` is information only.
- `PaymentVerification`: an immutable row for every confirmation, reversal or dispute. It records the
  actor, role, amount, reference, IP and a unique idempotency key.
- `Refund` → `Commission` → `RetailerSettlement` carry the money trail to the retailer payout.

## Idempotency

- `Order (customerId, idempotencyKey)` is unique, so a retried checkout returns the original order.
- `PaymentVerification.idempotencyKey` is unique, so a repeated slide-to-confirm is a no-op.
- `RetailerSettlement (shopId, periodStart, periodEnd)` is unique, so settlement generation can be
  re-run safely.
