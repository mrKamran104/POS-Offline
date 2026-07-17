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

Default admin: `admin@payilo.com` / `changeme123`

## Licensing model

- **1 license key = X devices** (Starter 1, Standard 2, Professional 5, Enterprise custom)
- Customer enters the same key on each POS machine (up to device limit)
- **Offline until validation date** — then POS calls `POST /validate` (internet required)
- **Manual renewal** — admin approves in portal after payment; customer validates online

## POS API

| Endpoint | Purpose |
|----------|---------|
| `POST /api/v1/activate` | First activation with license key |
| `POST /api/v1/validate` | Online validation after period ends |
| `GET /api/v1/public-key` | RSA public key for JWT verify |
| `GET /api/v1/license/:key` | License status check |

Header: `x-pos-api-key: YOUR_POS_REGISTRATION_KEY`

## Admin API

| Endpoint | Purpose |
|----------|---------|
| `POST /admin/licenses` | Create license |
| `GET /admin/licenses/:id` | Detail + devices + history |
| `POST /admin/licenses/:id/renew` | Approve renewal |
| `POST /admin/licenses/:id/block` | Block license |
| `POST /admin/licenses/:id/transfer-device` | Free device slot |
| `PATCH /admin/licenses/:id` | Change device limit |

## Render deployment

Branch: `license-platform`  
Build: `npm install && npm run build && npm run db:migrate`  
Start: `npm start`  
Health: `/api/health`

Set `RSA_PRIVATE_KEY`, `RSA_PUBLIC_KEY`, `DATABASE_URL`, `POS_REGISTRATION_KEY` in Render env.

POS desktop (`main` branch): `LICENSE_SERVER_URL=https://your-service.onrender.com`

## Security

- RSA private key **only on server** (never commit `server/keys/private.pem`)
- Public key via `GET /public-key` or `server/keys/public.pem` for POS embed
- Keep RSA keys stable across deploys or issued tokens break
