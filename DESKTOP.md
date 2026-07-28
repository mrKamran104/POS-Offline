# Payilo POS — Desktop App

Professional desktop build with **safe database updates** and **app versioning**.

## How it works


| Layer               | Location                     | Updates?                         |
| ------------------- | ---------------------------- | -------------------------------- |
| App (UI + API code) | Program Files / `.app`       | Yes — new installer              |
| Shop database       | User data folder (`pos.db`)  | No — stays on PC                 |
| Schema migrations   | Run automatically on startup | Yes — upgrades DB structure only |


### Data folder (per computer)

- **Windows:** `%APPDATA%\Payilo POS\`
- **macOS:** `~/Library/Application Support/Payilo POS/`
- **Linux:** `~/.config/Payilo POS/`

Your invoices, products, and users live in `pos.db` here — **not** inside the app install folder.

Before each DB schema upgrade, a backup is created: `pos.db.backup-pre-v{N}-{timestamp}`.

---

## Development

Monorepo layout: shared UI in `packages/core`, edition apps in `apps/{general,pharmacy,mobile}`. See [docs/monorepo.md](docs/monorepo.md).

### Web (browser)

```bash
npm run dev
# or: npm run dev:pharmacy / npm run dev:mobile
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
# or: npm run electron:dev:pharmacy / npm run electron:dev:mobile
```

Starts Vite (edition app) + Electron. DB uses Electron userData folder.

### License (desktop only)


| Item          | Value                                                                |
| ------------- | -------------------------------------------------------------------- |
| License admin | [https://pos-offline.onrender.com](https://pos-offline.onrender.com) |
| Config file   | `.env.license` (see `.env.license.example`)                          |


1. Copy `.env.license.example` → `.env.license` and set `POS_REGISTRATION_KEY` (must match Render).
2. Run `npm run license:copy-public-key` before `electron:build` (fetches public key from license server).
3. Desktop app: **Register device** → issue license in admin portal → paste token.

JWT license tokens must include a signed **`startDate`** (ISO string or Unix seconds) so the app cannot be used before the licensed period. Fallback order: `startDate` → `nbf` → `iat`. Expiry uses standard JWT `exp`.

**Installed app (.exe):** `.env.license` is bundled at build time from your project root. Rebuild after changing the key. Alternatively, copy `.env.license` into the data folder (`%APPDATA%\Payilo POS\` on Windows).

Web app (`npm run dev`) has **no license check**.

Dev shortcut: `LICENSE_SKIP=1` in `.env.license` (unpackaged / `electron:dev` only). Packaged builds ignore it, and `npm run electron:build` fails if it is set.

**Offline license behavior:** After activation, POS works offline until `nextValidationAt`. A warning appears in the last 7 days. After expiry there is **no grace** — the app locks until online validation. When the internet is available, the app may refresh the license in the background without interrupting use.

**Phase 2 enforcement:** Electron writes a signed `license-gate.json` into the user data folder. The local desktop backend rejects `/api/*` (except `/api/health` and `/api/app/info`) with HTTP 402 until the gate is valid. Opening the data folder is also blocked while locked. Web/`npm run dev` backend is unchanged (`IS_DESKTOP` not set).

**Phase 3:** JWTs carry `tokenEpoch` (bumped on admin block/renew). Background validate revokes locally if the server reports blocked. Release builds require a custom `LICENSE_APP_PEPPER` (`npm run license:assert-release-env`).

---

## Build installers

```bash
npm run electron:build
```

Output: `release/` folder (`.exe` / `.dmg` / `.AppImage` depending on OS).

### Clear / sharp installer on Windows

The **setup wizard** (`.exe` installer UI) can look blurry on 125%/150%/200% display scaling if NSIS is not DPI-aware. `build/installer.nsh` sets `ManifestDPIAware true` so the installer text looks like a normal Windows setup. Rebuild with `npm run electron:build` after this change.

---

## Versioning

1. **App version** — bump in root `package.json` `"version"` (e.g. `1.0.0` → `1.1.0`).
2. **Database schema** — bump `CURRENT_SCHEMA_VERSION` in `backend/migrate.js` and add a new `migrationVN()` function.
3. Rebuild and distribute installers.

Users install the new version; on first launch migrations run automatically; shop data is preserved.

---

## Auto-updates (optional)

Configured via `electron-updater` in `package.json` → `build.publish`.

1. Create a GitHub repo for releases.
2. Update `build.publish` with your `owner` and `repo`.
3. Build and publish:

```bash
npm run electron:build -- --publish always
```

Users see **About → Check for updates** in the desktop app.

Without GitHub publish config, users can still **manually download** new installers from you.

---

## Release checklist

- Bump `package.json` version
- Add DB migration if schema changed (`backend/migrate.js`)
- `npm run build` (test web build)
- `npm run electron:build`
- Test install on a machine with **existing** `pos.db` (upgrade path)
- Upload installer to website / GitHub Releases

---

## Troubleshooting

**App closes immediately / `spawn ENOTDIR`:** Rebuild with latest `electron/main.cjs` (uses `fork` + `Resources/backend`). Run:

```bash
npm run build
cd backend && npm install && cd ..
npm run electron:build
```

`**Cannot GET /` in desktop app:** Frontend must be in `Resources/dist` (included via `extraResources`). Always run `npm run build` before `electron:build`.

**Port in use:** Close other `npm run dev` instances.

**DB reset in dev only:** Delete `backend/data/pos.db` (web dev) or Electron userData folder (desktop).

**Migration failed:** Restore from `pos.db.backup-pre-v`* in the data folder.

**First install — no database needed:** App creates `pos.db` automatically in user data folder on first launch.