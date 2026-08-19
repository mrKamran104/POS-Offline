# Payilo Commercial Licensing System v2

Production-grade offline-first licensing for commercial Payilo POS deployment.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     Electron POS (Shop)                      │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────────┐  │
│  │ React UI    │  │ License Gate │  │ SQLite (shop data)│  │
│  │ Activate    │  │ useLicense   │  │ NOT license-bound │  │
│  └──────┬──────┘  └──────┬───────┘  └───────────────────┘  │
│         │                 │                                   │
│         └────────┬────────┘                                   │
│                  ▼                                            │
│  ┌───────────────────────────────────────────────────────┐   │
│  │ electron/license/                                      │   │
│  │  fingerprint → storage (AES-GCM) → validator (RSA)    │   │
│  └───────────────────────────┬───────────────────────────┘   │
└──────────────────────────────┼───────────────────────────────┘
                               │ HTTPS (activation + validation only)
                               ▼
┌──────────────────────────────────────────────────────────────┐
│              Render License API (this repo)                   │
│  POST /activate  POST /validate  GET /public-key           │
│  RS256 sign (private key server-only)                        │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
                    PostgreSQL (Neon)
                               ▲
┌──────────────────────────────┴───────────────────────────────┐
│              Admin Dashboard (React)                          │
│  Create license · Renew · Block · Transfer · Device limits   │
└──────────────────────────────────────────────────────────────┘
```

## Licensing Model

**1 license = X shop PCs** (main PC + extra LAN tills). POS enforces this via `maxDevices` / `maxTills` in the license token. Extra tills do **not** each activate on this server; only the main PC binds a fingerprint.

Device limits and validation windows come from **admin-defined plans** (`license_plans`). Defaults: Starter **1 PC**, Standard **2 PCs**. Raise `max_devices` here, then the shop validates online on the **main PC**. Do not UPDATE existing plan rows blindly (`ON CONFLICT DO NOTHING`); issue 2-PC shops with `max_devices: 2`.

The activate API still counts **online-bound fingerprints** (usually the main PC). Shop till seats are enforced in the POS Node process.

Each main PC activates with the **same license key**. Server enforces `max_devices` for activations; POS uses the same number as the till cap.

**Custom plan** (`plan_name = custom`): per-license override — admin sets `maxDevices` (PCs) and `validationPeriodDays` freely (not a row in `license_plans`).

## Validation Strategy (not simple expiry)

1. Customer activates → server sets `current_validation_until` (e.g. +30 days)
2. POS receives signed JWT with `nextValidationAt` = that date
3. **Fully offline** until `nextValidationAt`
4. After that date → POS requires `POST /validate` (internet)
5. Admin manually approves renewal → extends `current_validation_until`
6. Next online validate → POS gets new signed token

## API Reference

All POS endpoints (including `GET /public-key`) require header: `x-pos-api-key: YOUR_POS_REGISTRATION_KEY`

`fingerprintHash` must be **64 hex characters**. `deviceId` min length 16.

### Token epoch (offline revoke)

License JWT claims include `tokenEpoch`. Server bumps `token_epoch` on **renew**, **block**, **device transfer**, and **device deactivate**. POS clients must reject / re-validate tokens when the server’s epoch is higher than the stored token’s epoch (poll via validate/status).

### POST /api/v1/activate

**Request:**
```json
{
  "licenseKey": "PAYILO-ABCD-EFGH-JKLM",
  "deviceId": "payilo-a1b2c3...",
  "fingerprintHash": "sha256-hex-64-chars",
  "deviceLabel": "Cashier PC",
  "hostname": "SHOP-PC-01",
  "platform": "win32",
  "appVersion": "1.0.0",
  "fingerprintMeta": { "arch": "x64" }
}
```

**Response (201):**
```json
{
  "success": true,
  "token": "eyJhbG...",
  "nextValidationAt": "2026-08-01T00:00:00.000Z",
  "maxDevices": 2,
  "activeDevices": 1,
  "license": { "licenseKey": "PAYILO-...", "planName": "standard", "maxDevices": 2 },
  "device": { "deviceId": "payilo-...", "deviceLabel": "Cashier PC" }
}
```

**Errors:** `403` device limit reached, license blocked, fingerprint mismatch

### POST /api/v1/validate

**Request:**
```json
{
  "licenseKey": "PAYILO-ABCD-EFGH-JKLM",
  "deviceId": "payilo-a1b2c3...",
  "fingerprintHash": "sha256-hex-64-chars",
  "appVersion": "1.0.0"
}
```

**Response (200):**
```json
{
  "success": true,
  "token": "eyJhbG...",
  "nextValidationAt": "2026-09-01T00:00:00.000Z",
  "maxDevices": 2,
  "activeDevices": 2,
  "planName": "standard"
}
```

### GET /api/v1/license/:licenseKey

Check license status (optional online poll).

### Admin endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/api/v1/admin/plans` | List / create plans |
| PATCH/DELETE | `/api/v1/admin/plans/:id` | Update / delete (or deactivate if in use) |
| POST | `/api/v1/admin/licenses` | Create license (limits from plan or custom) |
| POST | `/api/v1/admin/licenses/:id/renew` | Extend `current_validation_until` (does not overwrite plan period) |
| POST | `/api/v1/admin/licenses/:id/block` | Block license |
| POST | `/api/v1/admin/licenses/:id/unblock` | Unblock |
| POST | `/api/v1/admin/licenses/:id/transfer-device` | Free device slot (+ bump `token_epoch`) |
| PATCH | `/api/v1/admin/licenses/:id` | Update customer fields or assign a different plan |
| GET | `/api/v1/admin/licenses/:id` | Full detail + history |

## Database Tables

| Table | Purpose |
|-------|---------|
| `license_plans` | Admin-defined plans (devices + validation days) |
| `licenses` | Commercial license keys, plan slug, validation period |
| `license_devices` | Devices bound to each license |
| `validation_history` | Every online validate call |
| `device_transfers` | Admin device transfer records |
| `license_events` | Activation, renewal, block events |
| `audit_logs` | Admin actions |

## Security

| Threat | Mitigation |
|--------|------------|
| License sharing | Device limit + fingerprint binding in JWT |
| Unlimited PCs | Server counts active devices per license key |
| Edit local license file | AES-256-GCM encrypted, key derived from fingerprint |
| Copy SQLite to another PC | License bound to fingerprint hash, not DB |
| Windows date rollback | `lastTrustedTime` anchor, lock if clock goes backward |
| Reuse old token | JWT `exp` = nextValidationAt, RSA signature |
| Token tampering | RS256 verify with embedded public key |

## Recommended Libraries

| Purpose | Library | Why |
|---------|---------|-----|
| RSA signing | **jose** | Modern JWT, RS256, already in stack |
| Device fingerprint | **Custom composite + Windows MachineGuid** | Survives updates better than MAC-only |
| Optional hardware ID | **node-machine-id** | Add for extra entropy if needed |
| Secure local storage | **Node crypto (scrypt + AES-256-GCM)** | Machine-bound encryption without native deps |
| OS keychain (optional) | **keytar** | Store encryption salt in Windows Credential Manager |
| Validation | **jose jwtVerify** | Signature + claims verification |
| Anti-tampering | **RSA + fingerprint in claims + encrypted storage** | Defense in depth |
| Admin body checks | Ad-hoc + shared helpers | POS routes use **zod**; admin uses explicit validation |

## POS desktop app (`main` branch)

This repository is **API + admin portal only**. The Electron POS client (license gate, activation UI, encrypted local storage, fingerprint) is implemented on the **`main`** branch of the POS repo.

POS app requirements (on `main`):

1. Call `POST /api/v1/activate` and `POST /api/v1/validate` with `x-pos-api-key`
2. Embed RSA public key from `GET /api/v1/public-key` (or copy from `server/keys/public.pem` after `npm run keys:generate`)
3. Set `LICENSE_SERVER_URL` and `POS_REGISTRATION_KEY` (same value as this server's env)

## Deployment (this repo)

```bash
cp .env.example .env
npm install
npm run keys:generate
npm run db:migrate
npm run build
```

Render: branch `license-platform`, health check `/api/health`

## Manual Renewal Flow

```
Customer pays → You verify payment
       ↓
Admin → License detail → "Approve renewal"
       ↓
Server extends current_validation_until
       ↓
Customer opens POS (internet required)
       ↓
POS calls POST /validate → new token → offline again
```

## Device Transfer Flow

```
Customer gets new PC → contacts you
       ↓
Admin → License detail → Transfer/Deactivate old device
       ↓
Customer enters same license key on new PC
       ↓
POST /activate registers new device (within limit)
```
