# Locked shop branding (`branding.jwt`)

Shop name, tagline, phone, email, address (and optional logo) are **signed**. The shop cannot change them from Invoice Setup or by editing `pos.db`. Desktop icon / app name stay Payilo Pharmacy or Payilo Retail — this only changes **inside** the app (sidebar, login, bills, reports).

`appId` stays `com.payilo.pharmacy` (or Retail). Feature updates use the **same generic installer**. Branding lives in the data folder and is not overwritten by a new setup.

## 1. Fill a JSON file

**Pharmacy:** copy `shops/example.json`  
**Retail:** copy `shops/example-retail.json`

```bash
cp shops/example.json shops/ali-medical.json
```

Windows:

```bat
copy shops\example.json shops\ali-medical.json
```

Edit `shops/ali-medical.json`:

1. Change `name`, `phone`, promos, `icon` path, etc.
2. **Delete any field the shop should type in Invoice Setup.** Example: no `"email"` key → email stays editable. Same for phone/address. `name` is required and always locked.
3. Leave `"email": ""` out — blank or missing both mean editable.
4. `_limits` / `_icon` / `_comment` are notes only (not signed).

Then sign:

```bash
SHOP_BRAND_PRIVATE_KEY_PATH=shops/private.pem npm run shop-brand:sign -- shops/ali-medical.json
```

Sign prints `used / max` per field, or `omitted (editable in app)`.

If the image is missing, tiny, huge, or unreadable, signing **skips the icon** and still writes the JWT.

Legacy `"promo"` still works: it fills all three footers if the new promo fields are empty.

| Field | Where it shows | Max |
|---|---|---|
| `name` | Login, Invoice Setup, bill/report header | 80 |
| `shortName` | Sidebar + window title (falls back to `name`) | 24 |
| `tagline` | Login / long copy | 80 |
| `shortTagline` | Sidebar + window title (falls back to `tagline`) | 40 |
| `phone` / `email` / `address` | Report / bill header | 30 / 60 / 120 |
| `promoThermal` | Thermal receipt footer (empty = no Payilo line) | 80 |
| `promoA4` | A4 invoice footer | 80 |
| `promoReport` | Reports / Day Close page footer | 80 |
| `icon` | Sidebar / bills logo (not Dock; About stays Payilo) | PNG/JPEG, 32–2048 px, source ≤4MB; output ≤800KB at ≤512×512 |

## 2. Sign (your laptop — private key never on the shop PC)

Same RSA key that signs licenses (PKCS8 PEM):

```bash
SHOP_BRAND_PRIVATE_KEY_PATH=shops/private.pem npm run shop-brand:sign -- shops/ali-medical.json
```

Key file is **only on your laptop** (`shops/private.pem` is gitignored). Same as Render `RSA_PRIVATE_KEY`. Never copy `private.pem` to the shop PC.

Output:

```
shops/out/ali-medical/branding.jwt
shops/out/ali-medical/branding-icon.png   # only if icon was accepted
```

Do not commit `shops/out/` or the private key.

## 3. Copy onto the shop PC (AnyDesk)

Quit Payilo first. Copy **only** the signed files — not `private.pem`, not the JSON.

**macOS (this machine → shop Mac):**

```bash
cp shops/out/ali-medical/branding.jwt \
  "$HOME/Library/Application Support/Payilo Pharmacy/branding.jwt"

cp shops/out/ali-medical/branding-icon.png \
  "$HOME/Library/Application Support/Payilo Pharmacy/branding-icon.png"
```

If you signed on your laptop and the shop Mac is remote: copy those two files into the shop’s same folder (Finder → Go → Go to Folder → paste the path). Retail: `Payilo Retail` instead of `Payilo Pharmacy`.

**Windows shop PC:**

```bat
copy shops\out\ali-medical\branding.jwt "%APPDATA%\Payilo Pharmacy\branding.jwt"
copy shops\out\ali-medical\branding-icon.png "%APPDATA%\Payilo Pharmacy\branding-icon.png"
```

Or AnyDesk: send the two files, then on the shop PC put them in `%APPDATA%\Payilo Pharmacy\` (Retail: `Payilo Retail`).

**Linux:**

```bash
cp shops/out/ali-medical/branding.jwt ~/.config/Payilo\ Pharmacy/branding.jwt
cp shops/out/ali-medical/branding-icon.png ~/.config/Payilo\ Pharmacy/branding-icon.png
```

In the running app: **Settings → Software info → Data folder** opens this directory.

Then start the app. Sidebar and prints should show the shop name. Invoice Setup shop fields are read-only.

Replace `ali-medical` with whatever JSON stem you signed (`shops/out/<stem>/`).

## 4. Change later (typo / new phone)

Sign a new JSON, copy the new `branding.jwt` (and icon if needed) over the old files, restart the app. **Do not** change `appId`. **Do not** build a per-shop installer.

## 5. If the shop edits the file

The public key in the app will reject a forged JWT. Branding falls back to Payilo until a valid file is restored.

## License platform (later)

You can put the same `shop` object inside the license JWT later. This file is the path that does not wait on that branch.
