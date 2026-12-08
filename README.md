# SANTHE · ಸಂತೆ

Multi-vendor quick-commerce PWA for **Gadag district, Karnataka**. Customers order groceries and daily
essentials from company-owned **dark stores** and approved **local retailers** through one storefront,
while inventory, fulfilment and payouts stay separate per location.

One installable web app, five role areas:

| Area | Path | Who |
|---|---|---|
| Storefront | `/` | Customers |
| Shop dashboard | `/retailer` | Retailers (after admin approval) |
| Dark-store ops | `/warehouse` | Warehouse managers and staff |
| Rider app | `/delivery` | Delivery partners (after admin approval) |
| Admin console | `/admin` | Super admin, support agents |

English and Kannada throughout, light mode by default with optional dark mode.

## Live guest demo

**https://raiden-56.github.io/sante/**: pick a role (Customer, Shop owner, Dark-store manager, Delivery partner or
Super admin). No sign-up is needed.

GitHub Pages serves static files only, so the hosted demo runs without the API:

- **Browsing** (catalogue, dashboards, admin lists) replays responses recorded from a real SANTHE server
  (`apps/web/public/demo/data`).
- **The order journey** (cart, checkout, UPI-QR payment, shop accept and pack, rider accept, pickup,
  slide-to-confirm payment and OTP handover) is simulated in the browser by `apps/web/src/demo/engine.ts`. It uses
  the same shared pricing engine and order state machine as the API, and each visitor's demo orders are kept in
  their own browser storage.
- **Other changes** (admin edits, uploads, sign-in) are turned off and say so.

The demo is built with `pnpm build:demo` and deployed by `.github/workflows/pages.yml` on every push to `main`.
To refresh the recorded data, run the recorder against a seeded local instance:

1. Run `node scripts/demo-recorder.mjs` in `apps/web`.
2. Start the web app with `API_PROXY=http://localhost:4001`.
3. Visit the pages for each role. The recorder keeps a separate recording per role, selected with
   `GET :4001/__label/<role>`.
4. Call `GET :4001/__save`.
5. Run `node scripts/demo-finalize.mjs`.

## Stack

- **Web** (`apps/web`): React 19, TypeScript, Vite 7, MUI 7, Tailwind 4, Redux Toolkit + RTK Query, React
  Router 7, React Hook Form + Zod, Framer Motion, i18next, Leaflet/OpenStreetMap, Recharts, vite-plugin-pwa
  (Workbox).
- **API** (`apps/api`): Node 20+, Express 5 (modular), Prisma 6 + PostgreSQL, Socket.IO, Argon2id, JWT with
  refresh rotation, WebAuthn passkeys (`@simplewebauthn`), Web Push, in-process jobs with Postgres advisory
  locks.
- **Shared** (`packages/shared`): Zod request schemas, response DTOs, the pricing engine, order/payment state
  machines, permission matrix, geo/ETA helpers.

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first.

## Getting started

Prerequisites: Node 20+ (tested on 24) and pnpm 10+. PostgreSQL is optional for development (see below). Redis is
optional.

```powershell
pnpm install
```

### Option A – no PostgreSQL install (dummy data, development only)

The repo ships a built-in PostgreSQL 18 (`embedded-postgres`) that runs from `node_modules`. Its data lives in
`apps/api/.local-db` (git-ignored). `apps/api/.env` must point at it:

```
DATABASE_URL=postgresql://postgres:santhe-local@localhost:54329/santhe?schema=public
TEST_DATABASE_URL=postgresql://postgres:santhe-local@localhost:54329/santhe_test?schema=public
```

Keep this running in its own terminal:

```powershell
pnpm db:local
```

The first time only, create the tables and load the Gadag dummy data:

```powershell
pnpm demo
```

Then start the app with `pnpm dev`, as below. To wipe the dummy data, stop `pnpm db:local`, delete
`apps/api/.local-db`, then run both commands again.

### Option B – your own PostgreSQL (real data)

When you have a real database, stop using `pnpm db:local`.

```powershell
Copy-Item apps/api/.env.example apps/api/.env
```

Edit `apps/api/.env` and set at least:

- `DATABASE_URL`, for example `postgresql://postgres:<password>@localhost:5432/santhe?schema=public`
- `TEST_DATABASE_URL`, a separate database whose name contains `test`. The integration tests wipe it.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`. Generate each with
  `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.

Then create the schema and load the Gadag demo data:

```powershell
pnpm db:migrate
```

```powershell
pnpm db:seed
```

Run the API (port 4000) and the web app (port 5180) together:

```powershell
pnpm dev
```

Open http://localhost:5180. The web dev server proxies `/api`, `/uploads` and `/socket.io` to the API.

### Demo accounts

Every account's password is `Santhe@123` (development only). OTP sign-in prints the code in the API log,
and the login screen shows it while SMS is pending configuration.

| Role | Email | Phone |
|---|---|---|
| Super admin | admin@santhe.local | +919900000001 |
| Support agent | support@santhe.local | +919900000002 |
| Customer | asha@santhe.local | +919900000010 |
| Retailer – Shree Basaveshwar Kirana | basavaraj@santhe.local | +919900000020 |
| Retailer (pending approval) | iqbal@santhe.local | +919900000024 |
| Warehouse manager – WH-GDG-01 | suresh@santhe.local | +919900000030 |
| Warehouse picker – WH-GDG-01 | lakshmi@santhe.local | +919900000031 |
| Delivery partner | manju@santhe.local | +919900000040 |

The full list is in [CONTRIBUTING.md](CONTRIBUTING.md#demo-data-development-seed).

### Try the whole flow

1. Sign in as **Asha**, pick a Gadag address, add items from *Shree Basaveshwar Kirana* and check out with
   **UPI QR**. The payment page shows the shop's sample QR, which is marked "SAMPLE – NOT PAYABLE".
2. In a second browser profile sign in as **Basavaraj** (`/retailer`). Accept the order, then mark it
   preparing and packed.
3. In a third profile sign in as **Manjunath** (`/delivery`) and go online. Accept the offer, confirm
   pickup, start the trip, verify the payment with slide-to-confirm, and enter the OTP shown on Asha's
   tracking screen.
4. Asha's timeline updates live. As **Meera** (`/admin`) you can see the order, the payment ledger, the
   audit log and the dashboard.

## Scripts

| Command | What it does |
|---|---|
| `pnpm db:local` | Built-in development PostgreSQL on port 54329 (keep running) |
| `pnpm demo` | Apply migrations and load the Gadag dummy data |
| `pnpm dev` | API and web in watch mode |
| `pnpm build` | Typecheck shared, bundle API (`apps/api/dist`), build PWA (`apps/web/dist`) |
| `pnpm test` | All unit, component and integration tests |
| `pnpm typecheck` | `tsc --noEmit` in every package |
| `pnpm db:migrate` | `prisma migrate dev` |
| `pnpm db:seed` | Idempotent Gadag seed (`apps/api/prisma/seed.ts`) |
| `pnpm db:reset` | Drop, re-migrate and re-seed the dev database |

## Testing

- **Shared** (`packages/shared/test`): pricing engine, state machines, ETA and request schemas.
- **API unit** (`apps/api/test/unit`): auth policy, uploads, catalogue ranking, CSV, settlements,
  warehouse logic, admin helpers, job timing.
- **API integration** (`apps/api/test/integration/critical.test.ts`): runs the brief's critical scenarios
  against PostgreSQL. They include two customers racing for the last unit, retailer rejection, stock
  vanishing mid-checkout, cancellation rules, rider rejection and re-offer, unverified payments blocking
  handover, rider confirmation guards, idempotent and duplicate confirmations, admin reversal,
  cross-rider and cross-retailer isolation, out-of-zone checkout, network retries, price changes and
  wrong OTPs. These tests are skipped when `TEST_DATABASE_URL` is not set.
- **Web** (`apps/web/src/**/*.test.tsx`): ProductCard, PriceBreakdown, OrderTimeline, SlideToConfirm, OTP
  form and feature logic.

## Integrations pending configuration

These integrations have working interfaces but no live credentials yet. `GET /api/v1/health` reports the
status of each.

| Integration | Today | To go live |
|---|---|---|
| SMS OTP | Code printed to the API log (development only; production refuses OTP) | Implement the provider in `apps/api/src/integrations/sms.ts` (DLT template) |
| File storage | Local disk `apps/api/uploads` | S3/Cloudinary driver in `integrations/storage.ts` |
| Web push | Disabled | Set `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` |
| Google sign-in | 501 `PENDING_CONFIGURATION` | Set `GOOGLE_CLIENT_ID` |
| Password-reset email | Link printed to the API log | Add an email provider |
| Payment gateway | Manual UPI QR + COD | Add a provider; checkout already supports `PaymentType.GATEWAY` |
| Redis | Single node | Set `REDIS_URL` (Socket.IO adapter / shared rate limits) |

## Documentation

- [Architecture](docs/ARCHITECTURE.md): system design, modules and key decisions
- [Database](docs/DATABASE.md): entities, constraints, inventory and payment ledgers
- [User journeys](docs/USER_JOURNEYS.md)
- [API reference](docs/API.md), with per-area detail in `docs/api/`
- [Security](docs/SECURITY.md)
- [Roadmap and known gaps](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md)
