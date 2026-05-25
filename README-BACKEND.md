# POS System - Full Stack with SQLite

Single-shop Point of Sale: **1 admin** + **1 cashier**, file-based SQLite database (offline-ready).

**Desktop app (installers + auto-update):** see [DESKTOP.md](./DESKTOP.md)

## Quick Start

From project root (starts backend, then frontend automatically):

```bash
npm install
cd backend && npm install && cd ..
npm run dev
```

- **Backend API**: http://localhost:3001
- **Frontend UI**: http://localhost:8080
- **Database file**: `backend/data/pos.db` (see note below about `.db-wal` / `.db-shm`)

### SQLite files (not multiple databases)

SQLite WAL mode creates **one** database with helper files:

| File | What it is |
|------|------------|
| `pos.db` | Main database (your data) |
| `pos.db-wal` | Write-ahead log (temporary, safe to ignore) |
| `pos.db-shm` | Shared memory for WAL (temporary) |

Do **not** delete `.wal` / `.shm` while the server is running. Backup only `pos.db` (stop server first for a clean copy).

## First Run

1. Open **http://localhost:8080** (not port 3001 — that is API only in dev)
2. Click **Setup Admin Account** (only shown when no admin exists)
3. Sign in as admin
4. Go to **Users** → **Add Cashier** (max 2 accounts total)

## Roles

| Role    | Access |
|---------|--------|
| Admin   | Products, Analytics, Users, Settings, everything |
| Cashier | Dashboard, POS, Customers, Invoices, Profile |

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Backend + frontend together |
| `npm run dev:backend` | API only |
| `npm run dev:frontend` | UI only (needs backend running) |
| `npm run build` | Build frontend to `dist/` |
| `npm start` | Build + serve API + static UI on port 3001 |

## Environment

Optional `.env` in project root:

```
VITE_API_URL=/api
```

Vite proxies `/api` → `http://localhost:3001` in development.

## API Overview

- `GET /api/health` — server status
- `GET /api/auth/admin-exists`
- `POST /api/auth/login` / `register`
- CRUD: `/api/products`, `/api/customers`, `/api/invoices`, `/api/users`
- Settings: `/api/settings/invoice`, `/api/settings/about`

## Tech Stack

- **Frontend**: React, TypeScript, Vite, Tailwind, shadcn/ui
- **Backend**: Express, better-sqlite3
- **DB**: SQLite (WAL mode) — copy `pos.db` for backup or offline sync later
