# Backup & Restore

**For Payilo Pharmacy and Payilo Retail · Close the app before copying files**

---

## Where is data stored?

Shop data is **not** in the install folder — it lives on the Windows PC. The folder name matches your edition:

| Edition | Folder |
|---------|--------|
| **Payilo Pharmacy** | `C:\Users\<username>\AppData\Roaming\Payilo Pharmacy\` |
| **Payilo Retail** | `C:\Users\<username>\AppData\Roaming\Payilo Retail\` |

Shortcuts: `%APPDATA%\Payilo Pharmacy` or `%APPDATA%\Payilo Retail`

In the app: **Settings → Software info → Data folder** (opens the folder).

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
| **`device-id.json`** | This PC's device ID |

With all files, you may avoid re-activating the license after reinstall on the same PC. With **`pos.db` only**, data returns but license may need validation again.

### Optional — extra safety

| File | Contents |
|------|----------|
| `pos.db.backup-pre-v*` | Auto backup created during app updates |

### Not needed

- Program Files / `.exe` install folder
- `license-gate.json` — recreated on start
- `manager-pin-lock.json` — temporary file

---

## How to back up

1. **Fully close** the app (exit from tray too)
2. Copy `%APPDATA%\Payilo Pharmacy\` or `%APPDATA%\Payilo Retail\`  
   Or minimum: `pos.db` + `logos\` + `license.enc` + `device-id.json`
3. Save to USB, external drive, or cloud
4. **Back up regularly** — daily or weekly

**Tip:** Take a copy before app updates.

---

## Restore (contact your provider)

If Windows is replaced or the PC fails, your provider will reinstall the software and restore your backup. Do not attempt restore alone unless instructed.

General steps (provider-assisted):

1. Reinstall the same edition (Payilo Pharmacy or Payilo Retail)
2. Close app once (creates data folder)
3. Paste backup files into that edition’s `%APPDATA%\…` folder
4. Open app — data should return
5. If license error: **Settings → License → Validate online**

---

## What to send support?

- `pos.db` (app closed)
- Screenshot of the error
- App version: **Settings → Software info**

---

*Payilo · Backup & Restore · Print → Save as PDF*
