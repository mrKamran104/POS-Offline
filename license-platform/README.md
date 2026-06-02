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

### Option A — Single service on Render (recommended)

One Node process serves **API + admin UI** from `license-platform/`:

1. [Render](https://render.com) → **New Web Service** → connect repo.
2. **Root Directory:** `license-platform`
3. **Build:** `npm install && npm run build && npm run db:migrate`
4. **Start:** `npm start`
5. **Health check path:** `/api/health`

Or use **Blueprint** with `license-platform/render.yaml`.

**Environment variables** (Render dashboard):

| Variable | Notes |
|----------|--------|
| `DATABASE_URL` | Neon connection string |
| `ADMIN_JWT_SECRET` | Min 32 random chars |
| `POS_REGISTRATION_KEY` | Same as POS desktop builds |
| `RSA_PRIVATE_KEY` / `RSA_PUBLIC_KEY` | PEM text (`\n` for newlines). Generate locally: `npm run keys:generate` in `server/`, then paste. **Keep the same keys across deploys** or issued licenses break. |
| `DEFAULT_ADMIN_PASSWORD` | Change after first login |

After deploy, open `https://your-service.onrender.com` for the admin portal. POS apps use:

```bash
LICENSE_SERVER_URL=https://your-service.onrender.com
```

**Local production smoke test:**

```bash
cd license-platform
cp .env.example .env   # fill DATABASE_URL + secrets
npm install
cd server && npm run keys:generate && cd ..
npm run build
NODE_ENV=production npm start
```

### Option B — Split API and admin UI

| Service | Example |
|---------|---------|
| API | `https://license-api.payilo.com` |
| Admin UI | `https://license.payilo.com` |

Set `SERVE_CLIENT=false` on the API host. Build client with:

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
