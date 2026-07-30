# Payilo POS

Single-shop **offline-capable** Point of Sale for retail and pharmacy. React + Express + SQLite, with an optional **Electron desktop** build for Windows/macOS/Linux.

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
| Backend | Node.js, Express, Prisma (SQLite) | `backend/` |
| Desktop | Electron | `electron/` |
| Database | SQLite (`pos.db`) | See [Data storage](#data-storage) |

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

| Mode | Database path |
|------|----------------|
| Web / dev | `backend/data/pos.db` |
| Installed desktop app | `%APPDATA%\Payilo POS\pos.db` (Windows) |

See [DESKTOP.md](./DESKTOP.md) and [docs/customer/04-backup-restore.md](./docs/customer/04-backup-restore.md) for full backup paths (logo, license files, auto backups).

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
| `npm run electron:build` | Installers → `release/` |

---

## Project layout

```
├── src/                 # React UI
├── backend/
│   ├── data/pos.db      # Dev database (created on first run)
│   ├── server.js
│   └── migrate.js       # Schema version + migrations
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

Application code: MIT. **Commercial desktop licenses** are issued separately — see [DESKTOP.md](./DESKTOP.md) and [docs/customer/05-license-guide.md](./docs/customer/05-license-guide.md).
