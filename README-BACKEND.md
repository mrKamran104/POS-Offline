# Payilo POS — Backend & dev quick reference

Single-shop POS: **1 admin** + up to **4 cashiers** (5 accounts max), SQLite file database, offline-ready.

**Desktop installers, license, and data folder:** [DESKTOP.md](./DESKTOP.md)  
**Shop-owner docs:** [docs/customer/](./docs/customer/)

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

**Desktop installed app:** database is in the Electron user data folder (`%APPDATA%\Payilo POS\` on Windows), not `backend/data/`.

---

## First run

1. Open http://localhost:8080
2. Click **Setup Shop** (shown when no admin exists)
3. Step 1 — admin name, email, password
4. Step 2 — shop name, phone (optional), **shop type** (General / Pharmacy)
5. Sign in as admin
6. **Users** → **Add Cashier** (optional; max 4 cashiers + 1 admin)

---

## Roles & permissions

| Role | Access |
|------|--------|
| **Admin** | Full access — products, reports, users, settings, day close, etc. |
| **Cashier** | Configurable per user — POS, customers, invoices, and other pages can be toggled; actions like wholesale, discounts, and cost view are permission-controlled |

---

## Main API areas

Beyond basic CRUD, the backend includes modules for:

- Auth & users (`/api/auth`, `/api/users`)
- Products, batches, barcodes (`/api/products`, stock alerts)
- POS sales & held bills (`/api/invoices`, `/api/pos/...`)
- Sale returns, purchase returns
- Purchases, suppliers, supplier payments
- Stock adjust, stock count, expired disposal
- Customers, credit ledger, aging
- Expenses, quotations, day close
- Reports (analytics, stock, purchase, profit, audit)
- Settings, invoice/about templates, logo upload
- License gate (desktop only — HTTP 402 when locked)

Health check: `GET /api/health`

---

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Backend + frontend |
| `npm run dev:backend` | API only |
| `npm run dev:frontend` | UI only (backend must be running) |
| `npm run build` | Build frontend to `dist/` |
| `npm start` | Build + serve API + static UI on port 3001 |

Backend-only from `backend/`:

```bash
cd backend
npm start      # production
npm run dev    # watch / dev
npm run prisma:validate
npm run prisma:generate
```

---

## Schema migrations

- Current version: `CURRENT_SCHEMA_VERSION` in `backend/migrate.js` (baseline **v1** = full current schema; pre-release history squashed)
- Runs automatically on server startup
- Before catch-up migrations, a full backup is written: `pos.db.backup-pre-v{N}-{timestamp}` next to `pos.db`
- After first public release, add `migrationV2`, `migrationV3`, … for schema changes — do not rewrite v1

---

## Prisma transition

- Prisma 6 is configured in `backend/prisma/schema.prisma` against SQLite.
- Desktop startup overrides the schema's CLI URL with `POS_DATA_DIR/pos.db`.
- All SQLite access goes through Prisma (`@prisma/client`); schema migrations run via `backend/migrate.js` at startup.
- `backend/migrate.js` remains the schema migration authority during this transition.
- Keep `prisma` and `@prisma/client` on the exact same version. Prisma 6 is pinned because the current Electron runtime does not meet Prisma 7's Node requirement.
- `schema.prisma` `binaryTargets` include mac/Windows/Linux so `backend-dist` can ship all installer platforms from one generate step.

---

## Environment

Optional `.env` in project root:

```env
VITE_API_URL=/api
```

Desktop sets `POS_DATA_DIR` to the Electron user data folder; web dev defaults to `backend/data/`.

---

## Tech stack

- **Frontend:** React, TypeScript, Vite, Tailwind, shadcn/ui
- **Backend:** Express, SQLite WAL via Prisma
- **Desktop:** Electron, electron-updater (optional)
