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

**1 license = X allowed devices** (not 1:1)

| Plan | Devices | Use case |
|------|---------|----------|
| Starter | 1 | Single counter |
| Standard | 2 | Admin + Cashier |
| Professional | 5 | Multi-counter |
| Enterprise | Custom | Large stores |

Each device activates with the **same license key**. Server enforces `max_devices`.

## Validation Strategy (not simple expiry)

1. Customer activates → server sets `current_validation_until` (e.g. +30 days)
2. POS receives signed JWT with `nextValidationAt` = that date
3. **Fully offline** until `nextValidationAt`
4. After that date → POS requires `POST /validate` (internet)
5. Admin manually approves renewal → extends `current_validation_until`
6. Next online validate → POS gets new signed token

## API Reference

All POS endpoints require header: `x-pos-api-key: YOUR_POS_REGISTRATION_KEY`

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
| POST | `/admin/licenses` | Create license + key |
| POST | `/admin/licenses/:id/renew` | Manual renewal approval |
| POST | `/admin/licenses/:id/block` | Block license |
| POST | `/admin/licenses/:id/unblock` | Unblock |
| POST | `/admin/licenses/:id/transfer-device` | Free device slot |
| PATCH | `/admin/licenses/:id` | Increase device limit |
| GET | `/admin/licenses/:id` | Full detail + history |

## Database Tables

| Table | Purpose |
|-------|---------|
| `licenses` | Commercial license keys, plans, validation period |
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
| Admin API validation | **zod** | Request schema validation |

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
