# Payilo scripts

Scripts are grouped by purpose. Prefer **npm run …** commands from the project root (paths stay stable if files move later).

**Docs index:** [docs/README.md](../docs/README.md) · **Backend layout:** [README-BACKEND.md](../README-BACKEND.md#backend-code-layout)

**Tests:** `npm test` (frontend) · `npm run test:backend` (API integration) · CI: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)

| Folder | Purpose |
|--------|---------|
| [`dev/`](./dev/) | Local web + Electron development |
| [`docs/`](./docs/) | Customer Word guides, screenshots, promo videos |
| [`backend/`](./backend/) | Prisma schema, DB checks, backend obfuscation |
| [`electron/`](./electron/) | Desktop build, license, icons, packaging asserts |

---

## Commands → scripts

### Dev

| Command | Script |
|---------|--------|
| `npm run dev` | `dev/dev.mjs` (frees leftover Payilo backend on 3001 first) |
| `npm run electron:dev` | `dev/electron-dev.mjs` (same port clear) |
| `npm run free:ports` | Free backend **3001** + frontend **8080**; add `-- --force` if needed |


### Customer docs & marketing

| Command | Script |
|---------|--------|
| `npm run docs:screenshots` | `docs/capture-doc-screenshots.mjs` |
| `npm run docs:word` | `docs/build-customer-docx.mjs` |
| `npm run docs:build` | `docs/build-customer-docx.mjs --screenshots` |
| `npm run docs:video` | Help only — pick `:short` / `:long` / `:howto` |
| `npm run docs:video:short` | Pharmacy short → `Payilo-Pharmacy-Short.mp4` |
| `npm run docs:video:long` | Pharmacy long → `Payilo-Pharmacy-Long.mp4` |
| `npm run docs:video:howto` | Pharmacy how-to → `Payilo-Pharmacy-HowTo.mp4` |
| `npm run docs:video:retail` | Help only — pick `:retail:short` / `:long` / `:howto` |
| `npm run docs:video:retail:short` | Retail short → `Payilo-Retail-Short.mp4` |
| `npm run docs:video:retail:long` | Retail long → `Payilo-Retail-Long.mp4` |
| `npm run docs:video:retail:howto` | Retail how-to → `Payilo-Retail-HowTo.mp4` |
| `npm run playwright:install` | Playwright Chromium (only if system Chrome missing) |

Urdu video: `--lang=ur` → `marketing/ur/` · `--lang=ur-roman` → `marketing/ur-roman/` · English → `marketing/en/` — see [VIDEO-README.md](../docs/customer/marketing/VIDEO-README.md).

Related helpers (not usually run alone):

| File | Role |
|------|------|
| `docs/docs-demo-env.mjs` | Temp demo DB + seed for screenshots/videos |
| `docs/promo-voices.mjs` | EN/UR TTS voices + speech rate (`--lang=ur` / `ur-roman`) |
| `docs/promo-narration.mjs` | Pick Urdu script vs Roman vs English text |
| `docs/promo-recorder.mjs` | Live frame capture + on-screen cursor |
| `docs/promo-scenario-utils.mjs` | Shared Playwright helpers |
| `docs/playwright-browser.mjs` | Chromium launcher for docs/video |
| `docs/*-promo-scenario.mjs` | Narration + UI steps per edition |
| `docs/*-promo-config.mjs` | Scene catalog / `--list` help |

How-to: [docs/customer/marketing/VIDEO-README.md](../docs/customer/marketing/VIDEO-README.md) · [docs/customer/README.md](../docs/customer/README.md)

### Backend / database

| Command | Script |
|---------|--------|
| `npm run backend:prisma:generate` | `backend/prisma-generate.mjs` |
| `npm run backend:prisma:check-drift` | `backend/check-db-provider-drift.mjs` |
| `npm run backend:obfuscate` | `backend/obfuscate-backend.mjs` (slim pack; `POS_PACK_TARGETS`) |
| `npm --prefix backend run prisma:assemble` | `backend/assemble-prisma-schema.mjs` |
| `npm --prefix backend run prisma:validate` | assemble + `backend/validate-prisma-schemas.mjs` |

Also: `backend/generate-postgresql-bootstrap.mjs`, `backend/db-smoke-test.mjs`

### Electron / release

| Command | Script |
|---------|--------|
| `npm run electron:build` | `electron/build-edition.mjs` → `release/pharmacy/` or `release/retail/` |
| `npm run electron:build:dir` | same (unpacked dir inside edition folder) |
| `npm run electron:publish` | `electron/build-and-publish.mjs` |
| `npm run shop-brand:sign` | `sign-shop-brand.mjs` — JWT for `shops/` (see [shops/README.md](../shops/README.md)) |
| `npm run shop-brand:bundle` | Generic Payilo JWTs into `electron/branding/` for the installer |
| `npm run icons:prepare` | `electron/prepare-icons.mjs` |
| `npm run license:copy-public-key` | `electron/copy-license-public-key.cjs` |
| `npm run license:assert-no-skip` | `electron/assert-no-license-skip.cjs` |
| `npm run license:assert-release-env` | `electron/assert-release-license-env.cjs` |
| `npm run packaging:assert` | `electron/assert-packaging-config.cjs` |
| `npm run frontend:assert-dist` | `electron/assert-frontend-dist.cjs` |
| `npm run backend:assert-dist` | `electron/assert-backend-dist.cjs` |

`package.json` → `build.afterPack` → `electron/after-pack-fuses.cjs`

Desktop notes: [DESKTOP.md](../DESKTOP.md)
