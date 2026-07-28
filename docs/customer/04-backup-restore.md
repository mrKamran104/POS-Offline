# Backup & restore — Payilo POS

**Audience:** shop owner, reseller, support. **Close the app** before copying files.

---

## Where is data stored?

Shop data is **not** in the install folder — it lives in the Windows user profile:

```
C:\Users\<username>\AppData\Roaming\Payilo POS\
```

Shortcut: `%APPDATA%\Payilo POS`

In the desktop app: **Settings → Software info → Data folder** (opens the folder).

| Install type | Database path |
|--------------|---------------|
| Desktop `.exe` (normal customer) | `%APPDATA%\Payilo POS\pos.db` |
| Developer folder / browser dev | `backend\data\pos.db` |

---

## What to copy?

### Required — business data

| File / folder | Contents |
|---------------|----------|
| **`pos.db`** | Entire shop — products, sales, purchases, stock, users, settings |

### Recommended — full restore

| File / folder | Contents |
|---------------|----------|
| **`logos\`** | Uploaded shop logo (on receipts) |
| **`license.enc`** | Activated license |
| **`device-id.json`** | This PC’s device ID (pairs with the license) |

With these files, you may avoid re-activating the license after reinstall on the same PC. With **`pos.db` only**, your **data comes back**, but you may need to activate the license again.

### Optional — extra safety

| File | Contents |
|------|----------|
| `pos.db.backup-pre-v*` | Auto DB backups created during app updates |
| `.env.license` | If stored in the data folder |

### Not needed

- Program Files / `.exe` install folder (can reinstall the app)
- `license-gate.json` — recreated when the app starts
- `manager-pin-lock.json` — temporary file

---

## How to back up

1. **Fully close** Payilo POS (exit from the tray too)
2. Copy the `%APPDATA%\Payilo POS\` folder  
   Or at minimum: `pos.db` + `logos\` + `license.enc` + `device-id.json`
3. Save to USB, external drive, or cloud
4. **Back up regularly** — daily or weekly (make it a habit after sales)

**Tip:** Take a copy before app updates too. Updates may create `pos.db.backup-pre-v*` — keep that file as well.

---

## Restore on a new or corrupted Windows PC

1. **Reinstall** Payilo POS (seller’s setup file)
2. Open the app **once**, then **close** it (creates an empty data folder)
3. **Paste** your backup files into `%APPDATA%\Payilo POS\` (overwrite existing files)
4. Open the app — products, sales, and settings should return
5. If you see a license error: **Settings → License** → **Validate online**, or contact the developer for renewal

---

## What to send support?

- `pos.db` (app closed)
- Screenshot of the error
- App version: **Settings → Software info**
- For license issues: `license.enc` + `device-id.json` (via developer only)

---

## If Windows is corrupted?

| Copy | Do not copy |
|------|-------------|
| Entire `%APPDATA%\Payilo POS\` folder | Program Files install folder |
| Or minimum: `pos.db` + logo + license files | Source code / node_modules |

If the install folder is lost, that is fine — as long as the **data folder** is saved, the shop can run again.

---

## Related

- Quick start: [01-quickstart-1page.md](./01-quickstart-1page.md)  
- Remote support: [02-remote-support.md](./02-remote-support.md)  
- Developer detail: [DESKTOP.md](../../DESKTOP.md)
