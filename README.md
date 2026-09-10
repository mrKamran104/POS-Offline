# Payilo Pharmacy / Payilo Retail

Single-shop **offline-capable** Point of Sale. React + Express + SQLite (default) or PostgreSQL (build-time), with an optional **Electron desktop** build for Windows/macOS/Linux.

| Audience | Start here |
|----------|------------|
| Shop owner / buyer | [docs/customer/](./docs/customer/) — quickstart, backup, hardware |
| Multi-PC / LAN tills | [docs/MULTI-PC.md](./docs/MULTI-PC.md) |
| All documentation | [docs/README.md](./docs/README.md) |
| Desktop build & license | [DESKTOP.md](./DESKTOP.md) |
| Backend dev quick ref | [README-BACKEND.md](./README-BACKEND.md) |
| Scripts index (npm commands) | [scripts/README.md](./scripts/README.md) |

---

## Architecture

| Layer | Stack | Location |
|-------|-------|----------|
| Frontend | React, TypeScript, Vite, Tailwind, shadcn/ui | `src/` |
| Backend API | Node.js, Express, Prisma | `backend/` — entry [`server.js`](./backend/server.js) |
| Backend routes | Domain handlers (`registerXRoutes`) | `backend/routes/` (wired from [`registerRoutes.js`](./backend/registerRoutes.js)) |
| Backend services | Business logic | `backend/services/`, `backend/mappers/`, `backend/utils/` |
| Backend data | Repositories | `backend/repositories/` |
| Desktop | Electron | `electron/` |
| Tooling | npm scripts | `scripts/{dev,docs,backend,electron}/` |
| Database | SQLite (`pos.db`) or PostgreSQL | See [Data storage](#data-storage) |
| Docs | Customer + dev guides | [`docs/`](./docs/README.md) |
| Release output | Installers (gitignored) | `release/pharmacy/`, `release/retail/` |

**Shop edition is build-time** (`SHOP_TYPE=pharmacy` → **Payilo Pharmacy**, `SHOP_TYPE=general` → **Payilo Retail**). Product branding lives in `src/lib/branding.ts` (keep `electron/editionBrand.cjs` and `scripts/electron/build-edition.mjs` in sync). Root `.env` is loaded by Vite, `npm run dev`, and the backend (`backend/loadRootEnv.js`) so `SHOP_TYPE` applies in web/desktop dev without packaging.

---

## Quick start (web / dev)

```bash
npm install
cd backend && npm install && cd ..
npm run dev
```

| Service | URL |
|---------|-----|
| Frontend | http://localhost:8080 |
| Backend API | http://localhost:3001 |

**First run:** open the frontend → **Setup Shop** (admin account; then shop name *, phone, shop email, address — edition locked by `SHOP_TYPE`) → sign in → add logo under **Templates** → add item catalog under **Products** → bring stock in via **Purchases** (or Stock Adjust → Opening).

**Desktop dev:** see [DESKTOP.md](./DESKTOP.md) (`npm run electron:dev`).

---

## Features (product)

- **POS** — barcode search, retail/wholesale, held bills (F6), customer on bill (F7), **Save Bill (F9)**, reprint (F10), duplicate last bill (Ctrl+D); pharmacy sells in **pieces** (pack size is for Purchase / labels)
- **Pharmacy** — pieces-per-pack on master, batch & expiry on Purchase / Stock Adjust, FEFO batch pick, manager PIN override on expired stock
- **Products** — item catalog only (CSV import), price list, barcode labels — **no stock entry on master**
- **Purchases & suppliers** — purchase orders, stock-in (packs + loose → pieces), **FOC** bonus lines, purchase returns, supplier invoice #, supplier payments
- **Stock** — adjustments (incl. Opening), physical count, expired disposal, low-stock alerts
- **Customers & credit** — credit sales, **credit limit**, ledger, aging
- **Sales & returns** — invoice history, sale returns, saved bill modify
- **Reports** — sales (incl. **Item History**), stock, purchase, item profit, P&L, **audit log** (timestamps to the second; detail panel shows field changes, sale/purchase snapshots, day-close totals)
- **Day close** — end-of-day cash reconciliation (close/reopen recorded in audit)
- **Expenses**, **quotations**, **users & permissions** (1 admin + up to 4 cashiers)
- **Printing** — thermal receipts (58/80 mm) and A4 invoices via **Invoice Setup**; table reports print from each report screen
- **Password fields** — show/hide eye toggle on login, setup, profile, users, and manager PIN
- **Desktop only** — license activation, auto-updates, data folder in user profile

Web dev (`npm run dev`) has **no license check**.

---

## Data storage

| Mode | Database |
|------|----------|
| Web / dev (default) | SQLite: `backend/data/pos.db` |
| Installed desktop (Pharmacy) | `%APPDATA%\Payilo Pharmacy\pos.db` (Windows) |
| Installed desktop (Retail) | `%APPDATA%\Payilo Retail\pos.db` (Windows) |
| PostgreSQL build | Server configured via runtime `DATABASE_URL` — no local `pos.db` |

**Build-time provider:** set `DB_PROVIDER=sqlite` (default) or `DB_PROVIDER=postgresql` with `DATABASE_URL` before `npm run backend:prisma:generate` / `npm run electron:build`. End users cannot switch.

**Build-time shop edition:** set `SHOP_TYPE=pharmacy` (default) or `SHOP_TYPE=general` the same way. See [README-BACKEND.md](./README-BACKEND.md).

`DB_PROVIDER` is baked into the generated Prisma client. PostgreSQL credentials
are **not** baked into the installer: the deployed backend process must receive
the real `DATABASE_URL` again at runtime.

See [DESKTOP.md](./DESKTOP.md) and [docs/customer/shared/backup-restore.md](./docs/customer/shared/backup-restore.md) for full backup paths (logo, license files, auto backups).

SQLite WAL mode may create `pos.db-wal` and `pos.db-shm` alongside `pos.db` — stop the app before copying for a clean backup.

---

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Backend + frontend (port 8080) |
| `npm run electron:dev` | Desktop development |
| `SHOP_TYPE=pharmacy npm run electron:build` | Pharmacy installer |
| `SHOP_TYPE=general npm run electron:build` | Retail installer |

---

## Environment

Optional `.env` in project root:

```env
VITE_API_URL=/api

# Developer/build-time database provider (default sqlite):
# DB_PROVIDER=sqlite
# DB_PROVIDER=postgresql
# DATABASE_URL=postgresql://user:pass@localhost:5432/payilo_pos

# Developer/build-time shop edition (default pharmacy):
# SHOP_TYPE=pharmacy
# SHOP_TYPE=general
```

Loaded automatically by Vite, `npm run dev`, and the backend. Restart backend/Electron after changing `SHOP_TYPE`.

Vite proxies `/api` → `http://localhost:3001` in development.

Desktop license config: `.env.license` (see `.env.license.example` and [DESKTOP.md](./DESKTOP.md)).

---

## Troubleshooting

**Port in use** — `npm run free:ports` (3001 + 8080). Add `-- --force` if needed. `npm run dev` / `electron:dev` also clear a leftover Payilo backend automatically.

**Database errors (dev)** — stop the server, then delete `backend/data/pos.db` and restart (data loss).

**Desktop migration failed** — restore `pos.db.backup-pre-v*` from the data folder ([DESKTOP.md](./DESKTOP.md)).

---

## License

Application code: MIT. **Commercial desktop licenses** are issued separately — see [DESKTOP.md](./DESKTOP.md) and [docs/customer/shared/license-guide.md](./docs/customer/shared/license-guide.md).
