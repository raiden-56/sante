# Roadmap and known gaps

## Implementation phases

| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | Monorepo, schema and migration, auth (OTP, password, passkeys, sessions), RBAC, PWA shell, design system, locations and zones | Built |
| 2 Customer | Home, categories, search, product, cart per source, checkout, addresses, tracking, payments page | Built |
| 3 Retailers | Registration, approval, dashboard, products, inventory, CSV, orders, QR, earnings | Built |
| 4 Warehouse | Inventory, inward and batches, expiry, damage, picking with scanning, dispatch, POs, transfers, reports | Built |
| 5 Delivery | Onboarding, availability, offers, pickup, navigation, payment verification with slide-to-confirm, OTP handover, earnings | Built |
| 6 Payments | Merchant QR, manual verification ledger, reversal, disputes, reconciliation, refunds, settlements | Built |
| 7 Admin | Dashboard, analytics, all management modules, settings, audit | Built |
| 8 Production | Tests, security review, performance, deployment, monitoring | In progress (see below) |

## Known gaps and next steps

- **Integrations:** SMS, email, S3/Cloudinary, web push keys, Google client ID and a payment gateway are
  pending configuration (interfaces exist).
- **Partial fulfilment:** marking an item unavailable notifies the customer but does not yet re-price the
  order. A partial refund has to be raised by an admin.
- **Batch depletion:** sales reduce location stock but not `InventoryBatch.remainingQty`, so FEFO picking
  is advisory.
- **Retailer products** go live immediately and admins can deactivate them. There is no moderation queue
  yet.
- **Schema follow-ups:**
  - Relations for `PasswordResetToken.userId`, `SupportTicket.assignedToId` and `Shop.approvedById`.
  - An email-verification token model.
  - Columns for `ownerName`, refund rejection notes and settlement hold reasons, which currently live
    only in the audit log.
  - A rider cash-deposit ledger table.
  - `productId` on `OrderItemDTO`.
  - An open/closed flag on `OfferDTO`.
- **Search** uses case-insensitive matching on English, Kannada, keywords and tags. Add `pg_trgm` or a
  search service for typo tolerance at larger catalogue sizes.
- **Scale-out:** Redis Socket.IO adapter and shared rate-limit store for more than one API instance;
  move jobs to a dedicated worker.
- **Observability:** add OpenTelemetry tracing, error tracking (Sentry) and uptime checks on
  `/api/v1/health`.
- **Deployment:** web on Vercel or any static host (SPA fallback to `index.html`); API on a Node host;
  managed PostgreSQL; run `pnpm --filter @santhe/api db:deploy` on release.
