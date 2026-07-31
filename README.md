# Payilo POS

Single-shop **offline-capable** Point of Sale for retail and pharmacy. React + Express + SQLite (default) or PostgreSQL (build-time), with an optional **Electron desktop** build for Windows/macOS/Linux.

| Audience | Start here |
|----------|------------|
| Shop owner / buyer | [docs/customer/](./docs/customer/) — quickstart, backup, hardware |
| Desktop build & license | [DESKTOP.md](./DESKTOP.md) |
| Backend dev quick ref | [README-BACKEND.md](./README-BACKEND.md) |

---

## Architecture

| Layer | Stack | Location |
|-------|-------|----------|
| Frontend | React, TypeScript, Vite, Tailwind, shadcn/ui | `src/` |
| Backend | Node.js, Express, Prisma (SQLite default or PostgreSQL build) | `backend/` |
| Desktop | Electron | `electron/` |
| Database | SQLite (`pos.db`) or PostgreSQL | See [Data storage](#data-storage) |

Shop type (**General retail** or **Pharmacy**) is chosen at first-run setup and stored in shop settings.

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

**First run:** open the frontend → **Setup Shop** (2 steps: admin account, then shop name / phone / shop type) → sign in → add products under **Products**.

**Desktop dev:** see [DESKTOP.md](./DESKTOP.md) (`npm run electron:dev`).

---

## Features (product)

- **POS** — barcode search, retail/wholesale, held bills (F6), customer on bill (F7), **Save Bill (F9)**, reprint (F10), duplicate (Ctrl+D)
- **Pharmacy** — strip/tab stock, batch & expiry, FEFO batch pick, manager PIN override on expired stock
- **Products** — master, CSV import, price list, barcode labels
- **Purchases & suppliers** — purchase register, purchase returns, supplier payments
- **Stock** — adjustments, physical count, expired disposal, low-stock alerts
- **Customers & credit** — credit sales, ledger, aging
- **Sales & returns** — invoice history, sale returns
- **Reports** — sales, stock, purchase, item profit, P&L, audit log
- **Day close** — end-of-day cash reconciliation
- **Expenses**, **quotations**, **users & permissions** (1 admin + up to 4 cashiers)
- **Printing** — thermal (58/80 mm) and A4 templates via **Invoice Setup**
- **Desktop only** — license activation, auto-updates, data folder in user profile

Web dev (`npm run dev`) has **no license check**.

---

## Data storage

| Mode | Database |
|------|----------|
| Web / dev (default) | SQLite: `backend/data/pos.db` |
| Installed desktop app (SQLite build) | `%APPDATA%\Payilo POS\pos.db` (Windows) |
| PostgreSQL build | Server configured via runtime `DATABASE_URL` — no local `pos.db` |

**Build-time provider:** set `DB_PROVIDER=sqlite` (default) or `DB_PROVIDER=postgresql` with `DATABASE_URL` before `npm run backend:prisma:generate` / `npm run electron:build`. End users cannot switch.

**Build-time shop edition:** set `SHOP_TYPE=choose` (default picker), `pharmacy`, or `general` the same way. Locked builds hide the setup picker. See [README-BACKEND.md](./README-BACKEND.md).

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
| `npm run dev:backend` | API only |
| `npm run build` | Production frontend → `dist/` |
| `npm start` | Build + serve API + static UI on 3001 |
| `npm run electron:dev` | Desktop dev |
| `npm run electron:build` | Installers → `release/` (uses `DB_PROVIDER` from env, default SQLite) |
| `npm run backend:prisma:generate` | Generate Prisma client for selected provider |
| `npm run backend:prisma:check-drift` | Validate both schemas and provider adapters |

---

## Project layout

```
├── src/                 # React UI
├── backend/
│   ├── migrate/         # Provider adapters (sqlite / postgresql)
│   ├── prisma/          # models.prisma + provider schemas
│   ├── server.js
│   └── dbProvider.js    # Build/runtime provider config
├── electron/            # Desktop shell + license
├── docs/customer/       # Shop-owner / sales PDFs
├── DESKTOP.md
└── package.json
```

---

## Environment

Optional `.env` in project root:

```env
VITE_API_URL=/api

# Developer/build-time database provider (default sqlite):
# DB_PROVIDER=sqlite
# DB_PROVIDER=postgresql
# DATABASE_URL=postgresql://user:pass@localhost:5432/payilo_pos

# Developer/build-time shop edition (default choose):
# SHOP_TYPE=choose
# SHOP_TYPE=pharmacy
# SHOP_TYPE=general
```

Vite proxies `/api` → `http://localhost:3001` in development.

Desktop license config: `.env.license` (see `.env.license.example` and [DESKTOP.md](./DESKTOP.md)).

---

## Troubleshooting

**Port 3001 in use** — stop other dev instances or change the backend port and update `VITE_API_PROXY_TARGET`.

**Database errors (dev)** — stop the server, then delete `backend/data/pos.db` and restart (data loss).

**Desktop migration failed** — restore `pos.db.backup-pre-v*` from the data folder ([DESKTOP.md](./DESKTOP.md)).

---

## License

Application code: MIT. **Commercial desktop licenses** are issued separately — see [DESKTOP.md](./DESKTOP.md) and [docs/customer/shared/license-guide.md](./docs/customer/shared/license-guide.md).
