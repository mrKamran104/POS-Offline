# Locked shop branding (`branding.jwt`)

Shop name, tagline, phone, email, address, logo, and promo lines come from a **signed JWT**. They are **not** stored as the source of truth in `pos.db`. The shop cannot change them in the app.

## How the app loads branding

1. **Data folder** `branding.jwt` (+ `branding-icon.png`) — shop pack you pasted. App updates **never overwrite** this file.
2. Else the **generic Payilo JWT** shipped in the installer (`extraResources/branding/<edition>/`). App updates refresh this generic file.
3. Invalid / forged data-folder JWT → fall back to bundled Payilo. Do not use the tampered name.

The generic JWT is **not** copied into the data folder. Paste a shop pack only when that shop should show its own name.

## Brand Studio (your laptop only)

`npm run dev` or `electron:dev` → Settings → **Brand Studio**. This page is **not** in the production renderer. Signing is **not** in the POS backend (`backend-dist`).

Fill shop details + receipt/A4 toggles → **Export shop pack**. Print layout (cashier, batch, paper, titles) is inside the JWT. Printer name / tax / day-close stay in Settings.

```
shops/<stem>.json                 ← your record
shops/out/<stem>/branding.jwt
shops/out/<stem>/branding-icon.png
shops/out/<stem>/branding.payload.json   ← readable claims
```

Private key: `shops/private.pem` or `SHOP_BRAND_PRIVATE_KEY_PATH` (same RSA key as licenses). Never copy `private.pem` to a shop PC.

CLI still works:

```bash
SHOP_BRAND_PRIVATE_KEY_PATH=shops/private.pem npm run shop-brand:sign -- shops/ali-medical.json
```

## Copy onto the shop PC

Quit Payilo. Copy **only** `branding.jwt` and `branding-icon.png` into the data folder:

- macOS: `~/Library/Application Support/Payilo Pharmacy/`
- Windows: `%APPDATA%\Payilo Pharmacy\`
- Retail: `Payilo Retail` instead of `Payilo Pharmacy`

Settings → Software info → **Data folder** opens this path. Restart the app.

## Bundled Payilo JWT (installer)

After changing Payilo’s own name/tagline/logo, edit `shops/bundled-pharmacy.json` / `bundled-retail.json` (`_limits` / `_icon` are notes only). Then:

```bash
SHOP_BRAND_PRIVATE_KEY_PATH=shops/private.pem npm run shop-brand:bundle
```

Writes `electron/branding/pharmacy/` and `electron/branding/general/`. Commit those signed files (they are not secret). Rebuild the installer.

## Settings / About on the shop PC

Read-only shop card: name, phone, email, logo. Invoice designer is not in the build.

## License platform (later)

The same `shop` object can live inside the license JWT. This file flow does not wait on that.
