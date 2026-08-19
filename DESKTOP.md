# Payilo Pharmacy / Payilo Retail — Desktop App

Professional desktop build with **safe database updates**, **licensing**, and **app versioning**.

Edition is build-time: `SHOP_TYPE=pharmacy` → **Payilo Pharmacy**, `SHOP_TYPE=general` → **Payilo Retail**. Installer `productName` / `appId` / artifact names follow the edition (see `scripts/electron/build-edition.mjs`).

Keep branding copy aligned across:

| File | Role |
|------|------|
| `src/lib/branding.ts` | UI / receipts (source of truth) |
| `electron/editionBrand.cjs` | Window title / Electron |
| `backend/shopType.js` | API `productName` / edition lock |
| `scripts/electron/build-edition.mjs` | Installer names + `site.webmanifest` |

Root `.env` `SHOP_TYPE` is loaded for Electron/dev; **restart** Electron after changing it (packaged builds stay locked to bake-time metadata).

**Developer docs:** [docs/README.md](./docs/README.md) · [README-BACKEND.md](./README-BACKEND.md) · [scripts/README.md](./scripts/README.md)

## How it works

| Layer | Location | Updates? |
|-------|----------|----------|
| App (UI + API code) | Program Files / `.app` | Yes — new installer |
| Shop database | User data folder (`pos.db`) | No — stays on PC |
| Schema migrations | Run automatically on startup | Yes — upgrades DB structure only |

### Data folder (per computer)

Folder name matches the installer / edition product name (Electron `userData`). **Pharmacy and Retail never share a folder** — Electron calls `app.setPath('userData', …/Payilo Pharmacy|Payilo Retail)` from `SHOP_TYPE` / build metadata before the backend starts.

| Edition | Windows | macOS | Linux |
|---------|---------|-------|-------|
| **Payilo Pharmacy** | `%APPDATA%\Payilo Pharmacy\` | `~/Library/Application Support/Payilo Pharmacy/` | `~/.config/Payilo Pharmacy/` |
| **Payilo Retail** | `%APPDATA%\Payilo Retail\` | `~/Library/Application Support/Payilo Retail/` | `~/.config/Payilo Retail/` |

`npm run electron:dev` with `SHOP_TYPE=general` uses the Retail folder; `SHOP_TYPE=pharmacy` uses Pharmacy. Browser `npm run dev` still uses shared `backend/data/pos.db` (not edition-split).

Your invoices, products, and users live in `pos.db` here — **not** inside the app install folder.

In the app: **Settings → Software info → Data folder** opens this location.

### Several PCs on the shop LAN

Full steps (SQLite vs PostgreSQL, extra-till install, updates, backup): **[docs/MULTI-PC.md](./docs/MULTI-PC.md)**.

Short version: one main PC shares the API; extra tills connect with **Settings → This PC on LAN**. Backup only on the main PC. PostgreSQL is a separate installer (`DB_PROVIDER`); tills still talk HTTP, not the database.

Before each DB schema upgrade, a backup is created: `pos.db.backup-pre-v{N}-{timestamp}`.

**Note:** Renaming the product (e.g. from a generic “Payilo POS” folder) creates a **new** data folder. Migrate by copying `pos.db` (and license files) from the old folder into the new one with the app closed.

---

## Backup & restore

### What to copy (app closed)

| Priority | File / folder | Contents |
|----------|---------------|----------|
| **Required** | `pos.db` | All shop data — products, sales, stock, users, settings |
| Recommended | `logos/` | Uploaded shop logo (if used on receipts) |
| Recommended | `license.enc` | Activated license token |
| Recommended | `device-id.json` | Device identity (pairs with license on this PC) |
| Optional | `pos.db.backup-pre-v*` | Auto backups from app updates |
| Optional | `.env.license` | Registration key, if placed in data folder |

**Do not need:** Program Files install folder, `license-gate.json` (recreated on launch), `manager-pin-lock.json` (temporary).

Customer-facing guide: [docs/customer/shared/backup-restore.md](./docs/customer/shared/backup-restore.md).

### Restore on a new Windows PC

1. Install the matching edition (Pharmacy or Retail) from the setup file
2. Launch once, then close the app (creates an empty data folder)
3. Paste your backup files into `%APPDATA%\Payilo Pharmacy\` or `%APPDATA%\Payilo Retail\`
4. Open the app — data should load; re-activate license only if `license.enc` / `device-id.json` were not restored

---

## Development

Single app in `src/`; shop edition is build-time (`SHOP_TYPE=pharmacy` default, or `SHOP_TYPE=general`). There is no first-run edition picker — branding follows the installed build.

### Web (browser)

```bash
npm run dev
```

Open [http://localhost:8080](http://localhost:8080) — DB in `backend/data/pos.db`.

### Desktop (development)

```bash
npm install
cd backend && npm install && cd ..
cp .env.license.example .env.license
# Edit .env.license — set POS_REGISTRATION_KEY (same as Render)
npm run license:copy-public-key
npm run electron:dev
```

Starts Vite + Electron. DB uses Electron userData folder (edition product name).

---

## License (desktop only)

| Item | Value |
|------|-------|
| License admin | [https://pos-offline.onrender.com](https://pos-offline.onrender.com) |
| Config file | `.env.license` (see `.env.license.example`) |
| In-app | **Settings → License** (summary) or `/license` (activate / validate) |

1. Copy `.env.license.example` → `.env.license` and set `POS_REGISTRATION_KEY` (must match Render).
2. Run `npm run license:copy-public-key` before `electron:build` (fetches public key from license server).
3. Desktop app: **Register device** → issue license in admin portal → paste token.

JWT license tokens must include a signed **`startDate`** (ISO string or Unix seconds) so the app cannot be used before the licensed period. Fallback order: `startDate` → `nbf` → `iat`. Expiry uses standard JWT `exp`.

**Installed app (.exe):** `.env.license` is bundled at build time from your project root. Rebuild after changing the key. Alternatively, copy `.env.license` into the data folder (`%APPDATA%\Payilo Pharmacy\` or `%APPDATA%\Payilo Retail\` on Windows).

Web app (`npm run dev`) has **no license check**.

Dev shortcut: `LICENSE_SKIP=1` in `.env.license` (unpackaged Electron / `electron:dev` only — backend must see `ELECTRON_IS_PACKAGED=0`). Packaged builds ignore it, and `npm run electron:build` fails if it is set.

### Phase 0 release harden (free)

| Control | Behavior |
|---------|----------|
| Session TTL | Login sessions expire after **14 days** (re-login required) |
| API bind | Desktop defaults to `127.0.0.1`. **Share this PC on LAN** binds `0.0.0.0` for extra tills. |
| CORS | Loopback only by default; hosted web must set `CORS_ORIGIN` |
| DevTools | Disabled in packaged builds (shortcuts blocked) |
| Electron fuses | `afterPack` flips `runAsNode` / Node CLI inspect off; app loads from ASAR only. Backend runs via `utilityProcess.fork` (does not need `ELECTRON_RUN_AS_NODE`). |
| License gate | Backend returns HTTP 402 when validation period ends or license is locked |

**Installer checksum (until paid code signing):** after `npm run electron:build`, publish the SHA-256 of the artifact so shops can verify the download:

```bash
# macOS / Linux (Pharmacy example)
shasum -a 256 release/pharmacy/PayiloPharmacy-*
# Retail:
shasum -a 256 release/retail/PayiloRetail-*
# Windows PowerShell
Get-FileHash .\release\pharmacy\PayiloPharmacy-Setup-1.0.0.exe -Algorithm SHA256
Get-FileHash .\release\retail\PayiloRetail-Setup-1.0.0.exe -Algorithm SHA256
# Retail uses PayiloRetail-* stems
```

**Offline behavior:** After activation, POS works offline until the next **check-in** (`nextValidationAt`). A warning appears in the last 7 days. After check-in is overdue, the app locks until **Validate online** succeeds (if the license is still active on the server). **Renewal / extension** is not automatic — contact the developer. Going online alone does not extend a expired plan.

**Online revoke:** While the app is running and the machine is online, Electron re-validates with the license server about every **15 minutes**, plus on startup (~20s), window focus, OS resume/unlock, and when the browser reports `online` again. Admin **block / deactivate / remove device** then revokes locally and locks the UI (backend returns HTTP 402). Offline machines cannot be locked instantly — they stay usable until the next successful check-in or until `nextValidationAt` is overdue.

**Enforcement:** Electron writes a signed `license-gate.json` into the user data folder. The local desktop backend rejects `/api/*` (except `/api/health` and `/api/app/info`) with HTTP 402 until the gate is valid. Opening the data folder is also blocked while locked.

**Token epoch:** JWTs carry `tokenEpoch` (bumped on admin block/renew). Background validate revokes locally if the server reports blocked/deactivated. Release builds require a custom `LICENSE_APP_PEPPER` (`npm run license:assert-release-env`).

Customer guide: [docs/customer/shared/license-guide.md](./docs/customer/shared/license-guide.md).

**Shop branding (inside the app):** generic Payilo JWT in the installer; a shop pack (`branding.jwt`) in the data folder overrides it and is never overwritten by updates. See [shops/README.md](./shops/README.md).

---

## Build installers

```bash
# Pharmacy (default)
SHOP_TYPE=pharmacy npm run electron:build

# Retail
SHOP_TYPE=general npm run electron:build
```

Output (separate folder per edition):

| Edition | Command | Folder |
|---------|---------|--------|
| Pharmacy | `SHOP_TYPE=pharmacy npm run electron:build` | `release/pharmacy/` |
| Retail | `SHOP_TYPE=general npm run electron:build` | `release/retail/` |

Installers: `PayiloPharmacy-Setup-…` / `PayiloRetail-Setup-…` (`.exe` / `.dmg` / `.AppImage` by OS). Both builds can stay on disk without overwriting each other.

### Clear / sharp installer on Windows

The **setup wizard** (`.exe` installer UI) can look blurry on 125%/150%/200% display scaling if NSIS is not DPI-aware. `build/installer.nsh` sets `ManifestDPIAware true` so the installer text looks like a normal Windows setup. Rebuild with `npm run electron:build` after this change.

---

## Versioning

1. **App version** — bump in root `package.json` `"version"` (e.g. `1.0.0` → `1.1.0`).
2. **Database schema** — bump `CURRENT_SCHEMA_VERSION` in `backend/migrate.js` and add a new `migrationVN()` function (baseline is currently **v1**; never rewrite past versions after you ship).
3. Rebuild and distribute installers.

Users install the new version; on first launch migrations run automatically; shop data is preserved **within the same productName data folder**.

---

## Auto-updates (optional)

Configured via `electron-updater` in `package.json` → `build.publish`.

1. Create a GitHub repo for releases.
2. Update `build.publish` with your `owner` and `repo`.
3. Build and publish:

```bash
npm run electron:build -- --publish always
```

Users see **Settings → Software info → Check updates** in the desktop app.

Without GitHub publish config, users can still **manually download** new installers from you.

---

## Release checklist

- Bump `package.json` version
- Add DB migration if schema changed (`backend/migrate.js`)
- `npm run build` (test web build)
- `SHOP_TYPE=pharmacy` or `general` → `npm run electron:build`
- Test install on a machine with **existing** `pos.db` (upgrade path for that edition’s data folder)
- Upload installer to website / GitHub Releases

---

## Troubleshooting

**App closes immediately / `spawn ENOTDIR`:** Rebuild with latest `electron/main.cjs` (uses `fork` + `Resources/backend`). Run:

```bash
npm run build
cd backend && npm install && cd ..
npm run electron:build
```

**Cannot GET / in desktop app:** Frontend must be in `Resources/dist` (included via `extraResources`). Always run `npm run build` before `electron:build`.

**Port in use:** `npm run free:ports` (3001 + 8080). `npm run electron:dev` clears a leftover Payilo backend on 3001 automatically.

**Installer size:** `backend:obfuscate` ships a slim backend (bundled deps + one Prisma engine for the build target). Cross-build example: `POS_PACK_TARGETS=windows npm run backend:obfuscate` before a Windows pack from Mac.

**DB reset in dev only:** Delete `backend/data/pos.db` (web dev) or Electron userData folder (desktop).

**Migration failed:** Restore from `pos.db.backup-pre-v*` in the data folder.

**First install — no database needed:** App creates `pos.db` automatically in user data folder on first launch.

**License locked:** Open **Settings → License** or `/license` → **Validate online** if the plan is active; otherwise contact the developer for renewal.

**Empty shop after upgrade:** Confirm you opened the same edition, then copy `pos.db` from any old `%APPDATA%\Payilo POS\` folder into the new Pharmacy/Retail folder (app closed).
