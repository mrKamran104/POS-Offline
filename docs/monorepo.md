# Payilo monorepo (Phase 1)

## Layout

```
apps/general|pharmacy|mobile   Edition Vite apps (thin entry + locked VITE_SHOP_EDITION)
packages/core                  Shared React UI (former src/)
backend/                       Shared Express + SQLite API
electron/                      Shared Electron shell
```

## Commands (from repo root)

| Command | Edition |
|---|---|
| `npm run dev` / `npm run electron:dev` | general |
| `npm run dev:pharmacy` / `npm run electron:dev:pharmacy` | pharmacy |
| `npm run dev:mobile` / `npm run electron:dev:mobile` | mobile |
| `npm run electron:build:pharmacy` | pharmacy installer |
| `npm run electron:build:mobile` | mobile installer |

Frontend builds write to repo-root `dist/` for Electron packaging.

## Phase 2 (later)

- **Done:** Mobile Products lives in `apps/mobile/src/pages/Products.tsx`; `apps/mobile/src/App.tsx` routes to it (general/pharmacy still use `@payilo/core` App).
- Move mobile-only POS screens into `apps/mobile/src` the same way.
