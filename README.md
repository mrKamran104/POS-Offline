# Payilo License Platform

Separate hosted service for **Payilo POS** commercial licensing: device registration, monthly license tokens (JWT), and a professional admin portal.

| Part | Stack | Port (dev) |
|------|--------|------------|
| `server/` | Node + Express + Neon PostgreSQL | 4000 |
| `client/` | React + Vite admin UI | 5174 |
| POS integration | `electron/license/` in main repo | — |

## Architecture

```
Payilo POS (Electron)                    License Platform (your host)
        │                                        │
        ├─ Register device ─────────────────────► POST /api/v1/devices/register
        ├─ Offline verify (public.pem)         │
        └─ Paste license JWT ◄──────────────── Admin issues token
```

- **Device binding**: stable `deviceId` stored in POS user data + fingerprint metadata.
- **License**: RS256-signed JWT; POS verifies offline with embedded `public.pem`.
- **Grace period**: 7 days after `expiresAt` (configurable).

## Quick start (local)

### 1. Server

```bash
cd license-platform/server
cp .env.example .env
# Edit .env — paste Neon DATABASE_URL, secrets
npm install
npm run keys:generate
npm run db:migrate
npm run dev
```

Default admin (change after first login): `admin@payilo.com` / `changeme123`

### 2. Admin portal

```bash
cd license-platform/client
cp .env.example .env
npm install
npm run dev
```

Open http://localhost:5174

### 3. Connect Payilo POS

From repo root:

```bash
npm install
npm run license:copy-public-key
```

Set environment for Electron (e.g. in shell or CI):

```bash
export LICENSE_SERVER_URL=http://localhost:4000
export POS_REGISTRATION_KEY=same-as-server-.env
```

Run desktop app:

```bash
npm run electron:dev
```

Flow:

1. POS opens → **License** screen → **Register online** (device appears in Admin → Devices).
2. Admin: create **Account** → assign device → **Issue license** → copy token.
3. Customer pastes token in POS → app unlocks.

Dev shortcut (skip license check):

```bash
LICENSE_SKIP=1 npm run electron:dev
```

## Production deployment

Deploy **server** and **client** on separate hosts (recommended):

| Service | Example |
|---------|---------|
| API | `https://license-api.payilo.com` |
| Admin UI | `https://license.payilo.com` |

**Server `.env`:**

- `DATABASE_URL` — Neon connection string (you will add later)
- `ADMIN_JWT_SECRET` — min 32 random chars
- `POS_REGISTRATION_KEY` — shared secret with POS builds
- `CORS_ORIGINS` — admin portal URL(s)

**Client build:**

```bash
VITE_API_URL=https://license-api.payilo.com/api/v1 npm run build
```

Serve `client/dist` as static site (Vercel, Netlify, Nginx, etc.).

**POS build:** set `LICENSE_SERVER_URL` and `POS_REGISTRATION_KEY` when building Electron; `npm run electron:build` copies `public.pem` automatically.

## API summary

| Endpoint | Auth | Purpose |
|----------|------|---------|
| `GET /api/health` | — | Health check |
| `GET /api/v1/public-key` | — | RSA public key (optional) |
| `POST /api/v1/devices/register` | `x-pos-api-key` | POS registers device |
| `GET /api/v1/devices/:deviceId/status` | `x-pos-api-key` | Online license status |
| `POST /api/v1/admin/login` | — | Admin login |
| `GET /api/v1/admin/dashboard` | Bearer | Stats |
| `POST /api/v1/admin/licenses/issue` | Bearer | Generate license JWT |

## Security notes

- Never commit `server/keys/private.pem`.
- Rotate `POS_REGISTRATION_KEY` if leaked.
- Change default admin password immediately after migrate.
- Use HTTPS in production for API and admin portal.
