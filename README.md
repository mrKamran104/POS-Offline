# Payilo License Platform

Hosted service for **Payilo POS** licensing: device registration, license tokens (JWT), and admin portal.

| Part | Stack | Port (dev) |
|------|--------|------------|
| `server/` | Node + Express + Neon PostgreSQL | 4000 |
| `client/` | React + Vite admin UI | 5174 |

POS desktop app lives in the main **POS** monorepo (`electron/license/`).

## Quick start (local)

```bash
cp .env.example .env
# Edit .env — DATABASE_URL, secrets
npm install
npm run keys:generate
npm run db:migrate
```

**API:**

```bash
npm run dev:server
```

**Admin UI** (separate terminal):

```bash
npm run dev:client
```

Open http://localhost:5174 — default admin: `admin@payilo.com` / `changeme123`

**Production smoke test (API + UI one process):**

```bash
npm run build
NODE_ENV=production npm start
```

## Render deployment

Use git branch **`license-platform`** (repo root = this app).

| Setting | Value |
|---------|--------|
| **Build** | `npm install && npm run build && npm run db:migrate` |
| **Start** | `npm start` |
| **Health check** | `/api/health` |

Or use `render.yaml` Blueprint.

Set env vars in Render dashboard (see `.env.example`). Use `npm run keys:print-env` after `keys:generate` to copy RSA keys.

POS builds: `LICENSE_SERVER_URL=https://your-service.onrender.com`

## Split API + admin UI (optional)

Set `SERVE_CLIENT=false` on the API host. Build client with:

```bash
VITE_API_URL=https://license-api.example.com/api/v1 npm run build
```

## API summary

| Endpoint | Auth | Purpose |
|----------|------|---------|
| `GET /api/health` | — | Health check |
| `GET /api/v1/public-key` | — | RSA public key |
| `POST /api/v1/devices/register` | `x-pos-api-key` | POS registers device |
| `GET /api/v1/devices/:deviceId/status` | `x-pos-api-key` | License status |
| `POST /api/v1/admin/login` | — | Admin login |
| `GET /api/v1/admin/me` | Bearer | Admin profile |
| `PATCH /api/v1/admin/me` | Bearer | Update admin profile |
| `GET /api/v1/admin/dashboard` | Bearer | Stats |
| `POST /api/v1/admin/licenses/issue` | Bearer | Issue license JWT |
| `POST /api/v1/admin/licenses/:id/renew` | Bearer | Renew license JWT |
| `POST /api/v1/admin/licenses/:id/revoke` | Bearer | Revoke license |

## Security

- One `.env` at repo root (never commit it).
- Never commit `server/keys/private.pem`.
- Keep RSA keys stable across deploys or issued licenses break.
- Change default admin password after first migrate.
