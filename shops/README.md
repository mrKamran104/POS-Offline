# Locked shop branding (`branding.jwt`)

One signed JWT holds **two identities**. They are **not** stored as the source of truth in `pos.db`. The shop cannot change them in the app.

| JWT block | Where it shows | How you edit |
|-----------|----------------|--------------|
| **`app`** | Sidebar, login, window title, About logo/name, “Powered by Payilo” on prints | `app` in the JSON (bundled files, or keep it when exporting a shop pack) |
| **`shop`** | Receipts, reports, **Shop details** (name, phone, email, address, logo, footer) | Brand Studio (DEV) or the `shop` block in JSON |

Missing `app` → Payilo names/logos from `src/lib/branding.ts` / `public/PayiloLogo*.png`.

## How the app loads branding

1. **Data folder** `branding.jwt` + `branding-icon.png` (shop) + `branding-app-icon.png` (app chrome). App updates **never overwrite** these files.
2. Else the **generic Payilo JWT** shipped in the installer (`extraResources/branding/<edition>/`). App updates refresh this generic file.
3. Invalid / forged data-folder JWT → fall back to bundled Payilo. Do not use the tampered name.

The generic JWT is **not** copied into the data folder. Paste a shop pack only when that shop should show its own **invoice** name. Keep `app` as Payilo unless the customer wants the whole UI white-labelled.

## Brand Studio (your laptop only)

`npm run dev` or `electron:dev` → Settings → **Brand Studio**. This page is **not** in the production renderer. Signing is **not** in the POS backend (`backend-dist`).

Fill **shop** details + receipt/A4 toggles → **Export shop pack**. The export copies current **`app`** (Payilo chrome) into the pack so invoices can change without touching Payilo. Print layout (cashier, batch, paper, titles) is inside the JWT. Printer name / tax / day-close stay in Settings.

```
shops/<stem>.json                 ← your record (app + shop)
shops/out/<stem>/branding.jwt
shops/out/<stem>/branding-icon.png
shops/out/<stem>/branding-app-icon.png
shops/out/<stem>/branding.payload.json   ← readable claims
```

Private key: `shops/private.pem` or `SHOP_BRAND_PRIVATE_KEY_PATH` (same RSA key as licenses). Never copy `private.pem` to a shop PC.

CLI still works:

```bash
SHOP_BRAND_PRIVATE_KEY_PATH=shops/private.pem npm run shop-brand:sign -- shops/ali-medical.json
```

## Copy onto the shop PC

Quit Payilo. Copy **`branding.jwt`**, **`branding-icon.png`**, and **`branding-app-icon.png`** (if present) into the data folder:

- macOS: `~/Library/Application Support/Payilo Pharmacy/`
- Windows: `%APPDATA%\Payilo Pharmacy\`
- Retail: `Payilo Retail` instead of `Payilo Pharmacy`

Settings → Software info → **Data folder** opens this path. Restart the app. No new installer.

## Bundled Payilo JWT (installer)

Edit `shops/bundled-pharmacy.json` / `bundled-retail.json`: **`app`** vs **`shop`** (`_limits` / `_icon` are notes only). Then:

```bash
SHOP_BRAND_PRIVATE_KEY_PATH=shops/private.pem npm run shop-brand:bundle
```

Writes `electron/branding/pharmacy/` and `electron/branding/general/`. Commit those signed files (they are not secret). Rebuild the installer only if you want the **generic** pack inside new installs/updates. An already-installed shop uses the data-folder pack instead.

## About on the shop PC

**Shop details** (title bar) shows invoice identity. The rest of About is Payilo product copy.

## License platform (later)

The same `shop` / `app` objects can live inside the license JWT. This file flow does not wait on that.
