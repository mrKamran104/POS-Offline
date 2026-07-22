# Payilo License Platform v2

Hosted licensing service for **Payilo POS**: commercial license keys, multi-device limits, offline validation periods, and admin portal.

| Part | Stack | Port (dev) |
|------|--------|------------|
| `server/` | Node + Express + PostgreSQL | 4000 |
| `client/` | React admin dashboard | 5174 |

The **Payilo POS desktop app** (Electron) lives on the `main` branch — not in this repo.

**API documentation:** [docs/LICENSING.md](docs/LICENSING.md)

## Quick start

```bash
cp .env.example .env
npm install
npm run keys:generate
npm run db:migrate
```

**API:** `npm run dev:server`  
**Admin UI:** `npm run dev:client` → http://localhost:5174

Default admin (after migrate): `admin@payilo.com` / value of `DEFAULT_ADMIN_PASSWORD` in `.env`  
(must be **≥12 characters** and not a weak default like `changeme123`)

## Licensing model

- **1 license key = X devices** via **Plans** (Starter / Standard / Professional / Enterprise) or per-license **Custom**
- Customer enters the same key on each POS machine (up to device limit)
- **Offline until validation date** — then POS calls `POST /validate` (internet required)
- **Manual renewal** — admin approves in portal after payment; customer validates online
- **tokenEpoch** — bumped on renew / block / device transfer / deactivate; POS should discard JWTs with a lower epoch

## POS API

| Endpoint | Purpose |
|----------|---------|
| `POST /api/v1/activate` | First activation with license key |
| `POST /api/v1/validate` | Online validation after period ends |
| `GET /api/v1/public-key` | RSA public key for JWT verify (requires `x-pos-api-key`) |
| `GET /api/v1/license/:key` | License status check |

Header (all POS routes including public-key): `x-pos-api-key: YOUR_POS_REGISTRATION_KEY`

## Admin API

Base path: **`/api/v1/admin`** (Bearer JWT after login)

| Endpoint | Purpose |
|----------|---------|
| `POST /api/v1/admin/licenses` | Create license (plan or custom) |
| `GET /api/v1/admin/licenses/:id` | Detail + devices + history |
| `POST /api/v1/admin/licenses/:id/renew` | Approve renewal |
| `POST /api/v1/admin/licenses/:id/block` | Block license |
| `POST /api/v1/admin/licenses/:id/transfer-device` | Free device slot (+ bump tokenEpoch) |
| `PATCH /api/v1/admin/licenses/:id` | Update customer / assign plan / custom limits |

## Render deployment

Branch: `license-platform`  
Build: `npm install && npm run build`  
Pre-deploy: `npm run db:migrate`  
Start: `npm start`  
Health: `/api/health`

Set `RSA_PRIVATE_KEY`, `RSA_PUBLIC_KEY`, `DATABASE_URL`, `POS_REGISTRATION_KEY`, `ADMIN_JWT_SECRET` in Render env. Prefer `DATABASE_CA_CERT` for verified Postgres TLS.

POS desktop (`main` branch): `LICENSE_SERVER_URL=https://your-service.onrender.com`

## Security

- RSA private key **only on server** (never commit `server/keys/private.pem`)
- Public key via `GET /api/v1/public-key` (with POS API key) or `server/keys/public.pem` for POS embed
- Keep RSA keys stable across deploys or issued tokens break
- Rate limits and login lockout are **in-memory** (single Node instance)