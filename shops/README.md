# Locked shop branding (`branding.jwt`)

Shop name, tagline, phone, email, address (and optional logo) are **signed**. The shop cannot change them from Invoice Setup or by editing `pos.db`. Desktop icon / `Payilo Pharmacy.app` name stay Payilo — this only changes **inside** the app (sidebar, login, bills, reports).

`appId` stays `com.payilo.pharmacy` (or Retail). Feature updates use the **same generic installer**. Branding lives in the data folder and is not overwritten by a new setup.

## 1. Fill a JSON file

Copy `shops/example.json`. Optional `"icon"` is a path on **your** computer (PNG/JPEG). Sample: `shops/example-icon.png`. If the image is missing, tiny, huge, or unreadable, signing **skips the icon** and still writes the JWT.

```json
{
  "name": "Ali Medical Store",
  "tagline": "Your health, our care",
  "phone": "0300-1234567",
  "email": "shop@ali.pk",
  "address": "Shop 12, Main Bazaar, Lahore",
  "promo": "Ali Medical Store · 0300-1234567",
  "icon": "./example-icon.png"
}
```

| Field | Where it shows | Max |
|---|---|---|
| `name` | Sidebar, login, bills header | 48 |
| `tagline` | Under the name in the sidebar | 80 |
| `phone` / `email` / `address` | Report / bill header | 30 / 60 / 120 |
| `promo` | Thermal receipt, A4 invoice, **report page footer** (empty = hide Payilo line) | 80 |
| `icon` | Sidebar / bills logo (not Dock) | PNG/JPEG |

## 2. Sign (your laptop — private key never on the shop PC)

Same RSA key that signs licenses (PKCS8 PEM):

```bash
SHOP_BRAND_PRIVATE_KEY_PATH=/path/to/private.pem npm run shop-brand:sign -- shops/ali-medical.json
```

Or `LICENSE_PRIVATE_KEY_PATH`. Output:

```
shops/out/ali-medical/branding.jwt
shops/out/ali-medical/branding-icon.png   # only if icon was accepted
```

Do not commit `shops/out/` or the private key.

## 3. AnyDesk install

1. Install the generic Payilo Pharmacy / Retail app (same `appId` as updates).
2. Activate the license as usual.
3. **Quit** the app.
4. Copy `branding.jwt` (and `branding-icon.png` if you have it) into the data folder:

| OS | Folder |
|---|---|
| Windows | `%APPDATA%\Payilo Pharmacy\` |
| macOS | `~/Library/Application Support/Payilo Pharmacy/` |
| Linux | `~/.config/Payilo Pharmacy/` |

Retail edition: `Payilo Retail` instead of `Payilo Pharmacy`. In the app: **Settings → Software info → Data folder**.

5. Open the app. Sidebar and prints should show the shop name. Invoice Setup shop fields are read-only.

## 4. Change later (typo / new phone)

Sign a new JSON, copy the new `branding.jwt` (and icon if needed) over the old files, restart the app. **Do not** change `appId`. **Do not** build a per-shop installer.

## 5. If the shop edits the file

The public key in the app will reject a forged JWT. Branding falls back to Payilo until a valid file is restored.

## License platform (later)

You can put the same `shop` object inside the license JWT later. This file is the path that does not wait on that branch.
