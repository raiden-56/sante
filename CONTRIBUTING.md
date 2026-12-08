# Contributing to SANTHE

SANTHE is a multi-vendor quick-commerce PWA for Gadag district, Karnataka. Customers buy from company
warehouses (dark stores) and approved local retailers. Currency INR, languages English + Kannada.
Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before changing anything.

## Ground rules

- Monorepo (pnpm): `apps/api` (Express 5 + Prisma + Socket.IO), `apps/web` (React PWA), `packages/shared`
  (enums, zod request schemas, response DTOs, pricing engine, state machines, permissions).
- Database schema: `apps/api/prisma/schema.prisma`. Money is **integer paise** everywhere.
- Never trust client-sent roles, prices, totals or statuses. Authorise on the server, check ownership on every
  resource, and answer 404 (not 403) for other people's resources.
- Every stock change goes through `apps/api/src/modules/inventory/stock.service.ts` so the ledger is written.
- Every sensitive or admin mutation writes `audit()` inside the same transaction.
- No mock data in features, no fake success. Integrations without credentials expose a clean interface and
  report `pending-configuration` (see `apps/api/src/config/env.ts` → `integrations`).

## API conventions

- ESM TypeScript; relative imports end in `.js`.
- Helpers: `lib/prisma.ts` (`prisma`, `tx`, `serializable`), `lib/errors.ts`, `lib/http.ts` (`ok`, `paged`,
  `pageArgs`, `query<T>(req)`, `randomCode`), `lib/audit.ts`, `lib/settings.ts` (`getSetting`),
  `middleware/auth.ts` (`requireAuth`, `optionalAuth`, `requirePermission`, `auth(req)`, `assertShopAccess`,
  `assertWarehouseAccess`, `isAdmin`), `middleware/validate.ts`, `modules/notifications/notify.ts`,
  `realtime/socket.ts` (`emit`).
- Core services to reuse: orders (`order.service.ts`, `order.mapper.ts`), payments, delivery, cart,
  locations (`zone.service.ts`), `orders/source.service.ts`.
- Envelope: `{ data }`; lists `{ data, meta }` via `paged()`; errors `{ error: { code, message, details } }`.
- Router mount points are fixed in `apps/api/src/routes.ts`.
- Document endpoints in `docs/api/<area>.md`.

## Web conventions

- React 19, MUI v7 (components), Tailwind v4 (layout utilities only), RTK Query (`baseApi.injectEndpoints`),
  React Router v7, React Hook Form + zod resolvers using the shared schemas, Framer Motion, i18next.
- Design tokens in `src/app/theme.ts`: forest green `#1F5D3A`, cream `#FBF6EC`, white, charcoal `#23262A`,
  restrained orange `#E07A2E`. No purple/blue-dominant palettes, heavy gradients or glassmorphism.
- Each feature folder owns `routes.tsx` (`<feature>Routes`) and `locales.ts` (`<feature>Locales = { en, kn }`).
  Use `useTranslation('<feature>')`. Provide real Kannada strings.
- Shared building blocks: `StatusChip`, `EmptyState` / `ErrorState` / `LoadingSkeleton` / `PageHeader`,
  `ConfirmationDialog`, `Money`, `DataTable`, `DashboardCard`, `OpsLayout`, `NotificationBell`,
  `ImageUploader` (+ `shared/api/upload.ts`), `Guards` (`RequireAuth`, `RequireRole`, `useHasRole`, `useCan`),
  `useToast`, `useSocket` (`useOrderRoom`).
- Every screen: loading, empty, error and success states. Mobile first, usable at 360 px, no horizontal scroll.
  Business logic in hooks, API calls in `api.ts`, presentation in components.

## Cross-module contracts

| Contract | Owner | Consumer |
|---|---|---|
| `POST /api/v1/uploads` multipart `file` + `folder` (`products\|shops\|qr\|documents\|tickets\|avatars`) → `{ data: { url, key } }` | auth/account | everyone (via `shared/api/upload.ts`) |
| `GET /me/notifications`, `GET /me/notifications/unread-count` → `{count}`, `POST /me/notifications/read {ids?}` | auth/account | `NotificationBell` |
| `addressRouter` in `apps/api/src/modules/users/address.routes.ts`, mounted at `/me/addresses` by `meRouter` | customer | auth/account mounts it |
| `accountChildRoutes` in `apps/web/src/features/auth/accountRoutes.tsx` (relative paths `account`, `account/profile`, `account/security`, `account/notifications`, `account/payments`) | auth/account | customer layout mounts them |
| `/account/addresses` page and `/account/saved` | customer | linked from the account menu |
| `supportChildRoutes` in `apps/web/src/features/admin/supportRoutes.tsx` (relative `support`, `support/new`, `support/:id`) | admin/support | customer layout mounts them |
| `generateSettlements(periodStart, periodEnd): Promise<number>` in `apps/api/src/modules/retailers/settlement.service.ts` | retailer/warehouse | admin + jobs |
| `SlideToConfirm` in `apps/web/src/shared/components/SlideToConfirm.tsx` (`label`, `successLabel?`, `disabled?`, `onConfirm: () => Promise<void> \| void`) | delivery/admin | retailer may reuse |
| Shop approval grants the `RETAILER` role; rider approval grants `DELIVERY_PARTNER`; adding warehouse staff grants `WAREHOUSE_MANAGER` / `WAREHOUSE_STAFF` | admin | – |
| Seed: `prisma/seed/core.ts` (customer owner) runs first, then `ops.ts` (retailer/warehouse), then `admin.ts` (admin) | – | – |

## Demo data (development seed)

Password for every demo account: `Santhe@123` (development only). OTP login prints the code to the API log.

| Role | Name | Email | Phone |
|---|---|---|---|
| Super admin | Meera Patil | admin@santhe.local | +919900000001 |
| Support agent | Kiran Hiremath | support@santhe.local | +919900000002 |
| Customer | Asha Kulkarni | asha@santhe.local | +919900000010 |
| Customer | Ravi Angadi | ravi@santhe.local | +919900000011 |
| Retailer (approved) | Basavaraj Shettar – Shree Basaveshwar Kirana, Gadag | basavaraj@santhe.local | +919900000020 |
| Retailer (approved) | Fathima Nadaf – Hubballi Road Fresh Fruits & Vegetables, Gadag | fathima@santhe.local | +919900000021 |
| Retailer (approved) | Prakash Kalburgi – Nargund Super Mart, Nargund | prakash@santhe.local | +919900000022 |
| Retailer (approved) | Savitri Hosamani – Lakshmeshwar Dairy & Bakery | savitri@santhe.local | +919900000023 |
| Retailer (pending) | Iqbal Mulla – Betageri Medicals (awaiting approval) | iqbal@santhe.local | +919900000024 |
| Warehouse manager | Suresh Patil – WH-GDG-01 Gadag dark store | suresh@santhe.local | +919900000030 |
| Warehouse staff | Lakshmi Badiger – WH-GDG-01 picker | lakshmi@santhe.local | +919900000031 |
| Warehouse manager | Mahesh Yaligar – WH-RON-01 Ron dark store | mahesh@santhe.local | +919900000032 |
| Delivery partner (approved) | Manjunath Talawar | manju@santhe.local | +919900000040 |
| Delivery partner (approved) | Imran Shaikh | imran@santhe.local | +919900000041 |
| Delivery partner (pending) | Vinod Lamani | vinod@santhe.local | +919900000042 |

Service locations (approximate centres): Gadag-Betageri 15.4310, 75.6350 (PIN 582101, 582102, 582103);
Nargund 15.7230, 75.3830 (582207); Ron 15.6960, 75.7310 (582209); Mundargi 15.2070, 75.8840 (582118);
Shirahatti 15.2310, 75.5800 (582120); Lakshmeshwar 15.1270, 75.4680 (582116); Gajendragad 15.7330, 75.9710 (582114).

## Verifying changes

```
pnpm --filter @santhe/api exec tsc --noEmit
pnpm --filter @santhe/web exec tsc --noEmit -p tsconfig.json
pnpm test
```
