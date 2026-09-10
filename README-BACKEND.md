# Payilo Pharmacy / Payilo Retail — Backend & dev quick reference

Single-shop POS: **1 admin** + up to **4 cashiers** (5 accounts max), SQLite or PostgreSQL (build-time choice), offline-ready.

**Desktop installers, license, and data folder:** [DESKTOP.md](./DESKTOP.md)  
**Multi-PC / LAN tills (SQLite or PostgreSQL):** [docs/MULTI-PC.md](./docs/MULTI-PC.md)  
**Shop-owner docs:** [docs/customer/](./docs/customer/)  
**All documentation index:** [docs/README.md](./docs/README.md)

---

## Backend code layout

Entry point: [`backend/server.js`](./backend/server.js) — Express boot, CORS, license gate, Prisma client, `createAppContext` + `registerRoutes`, static UI, shutdown.

| Path | Role |
|------|------|
| [`createAppContext.js`](./backend/createAppContext.js) | Repos, services, auth middleware, template cache, day-close helpers |
| [`registerRoutes.js`](./backend/registerRoutes.js) | Wires all `register*Routes` modules |
| [`backend/routes/`](./backend/routes/) | Domain HTTP handlers (`registerXRoutes(app, deps)`); reports split under `report*Routes.js` |
| [`backend/services/`](./backend/services/) | Business services (stock, credit, payables, audit, sale create, product import) |
| [`backend/utils/`](./backend/utils/) | `dateKey`, `rawSql`, `nowSqlText`, `phoneNormalize` |
| [`backend/mappers/`](./backend/mappers/) | API DTO mappers (product, invoice, …) |
| [`backend/repositories/`](./backend/repositories/) | Prisma data access |
| [`backend/middleware/`](./backend/middleware/) | Auth sessions, desktop license gate |
| [`backend/migrate/`](./backend/migrate/) | SQLite / PostgreSQL schema adapters |
| [`backend/prisma/`](./backend/prisma/) | Canonical `models.prisma` + assembled provider schemas |

**Adding a route:** create `backend/routes/fooRoutes.js` with `export function registerFooRoutes(app, deps) { … }`, register it from [`registerRoutes.js`](./backend/registerRoutes.js).

### Route modules → API

| Module | Endpoints |
|--------|-----------|
| `authRoutes.js` | `/api/auth/*`, `/api/users/*`, manager PIN verify |
| `healthRoutes.js` | `/api/health`, `/api/app/info` |
| `productRoutes.js` | `/api/products/*` (CRUD, batches, CSV import) |
| `supplierRoutes.js` | `/api/suppliers` |
| `purchaseRoutes.js` | `/api/purchases` |
| `customerRoutes.js` | `/api/customers` |
| `invoiceRoutes.js` | `/api/invoices` (POS sales; exports `mapInvoice` for reports) |
| `returnRoutes.js` | `/api/returns` |
| `settingsRoutes.js` | `/api/settings/invoice`, `/api/settings/about`, logo upload |
| `creditRoutes.js` | `/api/credit/*` |
| `dayCloseRoutes.js` | `/api/day-close/summary`, `/api/day-closes` |
| `heldBillRoutes.js` | `/api/held-bills` |
| `purchaseReturnRoutes.js` | `/api/purchase-returns` |
| `payableRoutes.js` | `/api/payables/*` |
| `stockAdjustRoutes.js` | `/api/stock-adjustments/*` |
| `expenseRoutes.js` | `/api/expenses` |
| `quotationRoutes.js` | `/api/quotations/*` |
| `priceListRoutes.js` | `/api/price-list` |
| `reportRoutes.js` | `/api/reports/*` |

Health check: `GET /api/health` · App metadata: `GET /api/app/info`

---

## Database provider (build-time)

End users **cannot** switch database at runtime. The developer sets `DB_PROVIDER` before `prisma generate` / `electron:build`:

| Build | Command |
|-------|---------|
| **SQLite** (default) | `npm run backend:prisma:generate` then `npm run electron:build` |
| **PostgreSQL** | `DB_PROVIDER=postgresql DATABASE_URL=postgresql://... npm run electron:build` |

- Default dev tooling remains **SQLite** (`backend/data/pos.db`).
- Shared repositories, routes, and business queries are single-source; only `dbProvider.js`, `prismaClient.js`, migration adapters, and build scripts branch on provider.
- `backend/build-metadata.json` records the generated provider; runtime fails fast on mismatch.
- Drift check (both schemas + adapters): `npm run backend:prisma:check-drift`
- `DB_PROVIDER` is build-locked, but PostgreSQL credentials are not stored in the
  installer. Set the real `DATABASE_URL` in the backend process environment at
  deployment/launch time as well. A packaged desktop app launched from a GUI
  needs an operator-managed launcher/service environment for this value.
- Multi-till: extra Electron tills talk HTTP to one Node process (SQLite or PostgreSQL on that PC). Guide: [docs/MULTI-PC.md](./docs/MULTI-PC.md). SQLite uses WAL + `busy_timeout` and busy retries.

---

## Shop edition (build-time)

End users **cannot** switch shop type. Set `SHOP_TYPE` before generate / Electron build (same pattern as `DB_PROVIDER`):

| Build | Behavior |
|-------|----------|
| **`SHOP_TYPE=pharmacy`** (default) | **Payilo Pharmacy** — product name / data folder / receipts |
| **`SHOP_TYPE=general`** | **Payilo Retail** — product name / data folder / receipts |

There is no `choose` / first-run edition picker. Mode is recorded in `backend/build-metadata.json` as `shopTypeMode`. Setup ignores a client-sent `shopType` body field (build-locked).

Unlike `DB_PROVIDER`, shop type affects no Prisma generate step, so **no regenerate is needed to try an edition in dev** — just `SHOP_TYPE=pharmacy npm run electron:dev` (or `general`). Packaged builds ignore the env var (warn + keep baked mode) so a shipped edition cannot be flipped at launch.

Desktop packaging also patches `productName` / `appId` / installer artifact names via `scripts/electron/build-edition.mjs` (data folder = Electron product name).

---

## Quick start

From project root:

```bash
npm install
cd backend && npm install && cd ..
npm run dev
```

| Service | URL |
|---------|-----|
| Backend API | http://localhost:3001 |
| Frontend UI | http://localhost:8080 |
| Dev database | `backend/data/pos.db` |

Open **http://localhost:8080** (not 3001 — that is API only in dev).

---

## SQLite files

WAL mode uses one database plus helper files:

| File | Purpose |
|------|---------|
| `pos.db` | Main database — **backup this** |
| `pos.db-wal` | Write-ahead log (temporary) |
| `pos.db-shm` | Shared memory for WAL (temporary) |

Stop the server before copying `pos.db`. Do not delete `.wal` / `.shm` while the server is running.

**Desktop installed app:** database is in the Electron user data folder (`%APPDATA%\Payilo Pharmacy\` or `%APPDATA%\Payilo Retail\` on Windows), not `backend/data/`.

---

## First run

1. Open http://localhost:8080
2. Click **Setup Shop** (shown when no admin exists)
3. Create the admin account — **Full Name ***, **Email ***, **Password ***. Shop name, phone, email, address, and logo come from the signed branding JWT (installer generic or shop pack), not this form. Edition comes from `SHOP_TYPE`.
4. Sign in as admin
5. **Users** → **Add Cashier** (optional; max 4 cashiers + 1 admin)

---

## Roles & permissions

| Role | Access |
|------|--------|
| **Admin** | Full access — products, reports, users, settings, day close, etc. |
| **Cashier** | Configurable per user — POS, customers, invoices, and other pages can be toggled; actions like wholesale, discounts, and cost view are permission-controlled |

---

## Main API areas

Grouped by product feature (see [route modules](#route-modules--api) above for file names):

- **Auth & users** — login, setup, sessions, cashier permissions
- **Products** — item catalog, batches (via purchase/adjust), barcodes, CSV import (catalog only), low-stock alerts
- **POS** — invoices (`/api/invoices`), held bills (`/api/held-bills`); stock deducted in **pieces**
- **Returns** — sale returns (`returnRoutes.js`); purchase returns (`purchaseReturnRoutes.js`)
- **Purchases & suppliers** — purchase register (FOC lines, supplier invoice #), supplier master, supplier payments / payables
- **Stock** — adjustments (Opening / damage / …), bulk count, expired disposal, stock reports
- **Customers & credit** — ledger, payments, aging report, **credit limit** on sale create/update
- **Expenses & quotations** — expense register, quote → convert to sale
- **Day close** — end-of-day summary, close/reopen business date
- **Reports** — analytics (incl. item sale history), stock, purchase, P&L, item profit, audit log (field-level meta)
- **Settings** — shop profile, receipt templates, logo, manager PIN, tax/day-close flags
- **Desktop license** — `/api/*` blocked until valid gate file (HTTP 402 when locked)

---

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Backend + frontend |
| `npm run dev:backend` | API only |
| `npm run dev:frontend` | UI only (backend must be running) |
| `npm run build` | Build frontend to `dist/` |
| `npm start` | Build + serve API + static UI on port 3001 |
| `npm test` | Frontend unit tests (Vitest) |
| `npm run test:backend` | API integration tests (temp SQLite + Supertest) |
| `npm run test:all` | Frontend + backend tests |
| `npm run backend:prisma:generate` | Assemble schema + generate Prisma client for `DB_PROVIDER` |
| `npm run backend:prisma:validate` | Validate both SQLite and PostgreSQL schemas |
| `npm run backend:prisma:check-drift` | Drift check (schemas, bootstrap SQL, adapters) |

Backend integration tests live in [`backend/tests/`](./backend/tests/) and use [`createApp.js`](./backend/createApp.js) with an isolated temp data dir (no license gate — `IS_DESKTOP=0`).

Backend-only from `backend/`:

```bash
cd backend
npm start      # production
npm run dev    # watch / dev
npm run prisma:validate
npm run prisma:generate
```

**PostgreSQL dev example:**

```bash
DB_PROVIDER=postgresql DATABASE_URL=postgresql://user:pass@localhost:5432/payilo_pos npm run backend:prisma:generate
DB_PROVIDER=postgresql DATABASE_URL=postgresql://user:pass@localhost:5432/payilo_pos npm run dev:backend
```

---

## Schema migrations

- Current version: `CURRENT_SCHEMA_VERSION` in `backend/migrate/shared.js` (baseline **v1**, IMEI cleanup **v2**)
- Runs automatically on server startup via provider adapter (`backend/migrate/sqlite.js` or `backend/migrate/postgresql.js`)
- **SQLite:** before catch-up migrations, a full backup is written: `pos.db.backup-pre-v{N}-{timestamp}` next to `pos.db`
- **PostgreSQL:** fresh empty database bootstrap only (no SQLite file backup, no data copy tool)
- After first public release, add `migrationV2`, `migrationV3`, … per provider adapter — do not rewrite v1

---

## Prisma & dual schema

- Canonical models: `backend/prisma/models.prisma`
- Checked provider schemas: `schema.sqlite.prisma`, `schema.postgresql.prisma` (assembled by `scripts/backend/assemble-prisma-schema.mjs`)
- Active `schema.prisma` is copied from the selected provider at generate time
- Desktop SQLite startup overrides the CLI URL with `POS_DATA_DIR/pos.db`; PostgreSQL uses `DATABASE_URL`
- All business data access goes through Prisma and portable SQL (`backend/rawSql.js`); schema migrations run via provider adapters at startup
- Keep `prisma` and `@prisma/client` on the exact same version. Prisma 6 is pinned because the current Electron runtime does not meet Prisma 7's Node requirement
- `binaryTargets` generate mac/Windows/Linux engines; `npm run backend:obfuscate` keeps only `POS_PACK_TARGETS` (default: host) in `backend-dist`
- Packaged `backend-dist` bundles express/etc. into `server.js` and ships a slim `@prisma/client` (no Prisma CLI / vitest)

---

## Environment

Optional `.env` in project root:

```env
VITE_API_URL=/api

# Developer/build-time only (default sqlite / pharmacy):
# DB_PROVIDER=sqlite
# DB_PROVIDER=postgresql
# DATABASE_URL=postgresql://user:pass@localhost:5432/payilo_pos
# SHOP_TYPE=pharmacy
# SHOP_TYPE=general
```

`npm run dev` / `npm run electron:dev` and the Express backend load this file automatically (does not override vars already set in the shell). After changing `SHOP_TYPE`, **restart** the backend/Electron process — Vite HMR alone is not enough for the API edition lock.

Desktop sets `POS_DATA_DIR` to the Electron user data folder (license, logo, manager lock; SQLite `pos.db` when built for SQLite). Web dev defaults to `backend/data/` for SQLite.

---

## Audit log

`GET /api/reports/audit` returns events with optional `meta` JSON. Newer writes store:

| Event type | Typical meta |
|------------|--------------|
| Updates (product, customer, settings, …) | `changes[]` — field / from / to |
| Sales, purchases, returns | Totals, payment, line `items[]` |
| Day close / reopen | Cash counts, sales/returns/expenses snapshot |
| Creates / deletes | Entity snapshot (name, amounts, …) |

UI: **Audit Log** detail panel shows Details, Changes, and Items. Timestamps use seconds (`datetimeSeconds`). Older rows may have summary only; some (day close, invoice, product) can be enriched from the live record when still present.

---

## Tech stack

- **Frontend:** React, TypeScript, Vite, Tailwind, shadcn/ui
- **Backend:** Express, SQLite WAL or PostgreSQL via Prisma (provider locked at build)
- **Desktop:** Electron, electron-updater (optional)
