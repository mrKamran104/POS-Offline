# Hardware Checklist

**For Payilo Retail and Payilo Pharmacy · Update "Tested with" before delivery**

---

## Required for a smooth counter

| Device | Spec | Notes |
|--------|------|--------|
| **Thermal printer** | USB, **80mm** (or 58mm) | Set paper width in **Invoice Setup** |
| **Barcode scanner** | USB **keyboard-wedge** (HID) | Scans like typing + Enter — use in POS search |
| **Cash drawer** | RJ11/RJ12 via printer **kick port** | Connects to printer, not PC USB |
| **PC / laptop** | Windows 10/11 | Keep charger / UPS at counter |

Optional: second display, UPS, USB hub.

---

## Tested with (fill before delivery)

| Role | Model | Result | Date |
|------|--------|--------|------|
| Thermal 80mm | _e.g. Xprinter XP-N160I_ | ☐ OK | |
| Thermal 58mm | _…_ | ☐ OK | |
| Scanner (wedge) | _e.g. Honeywell / HID scanner_ | ☐ OK | |
| Cash drawer | _via printer kick port_ | ☐ OK | |

---

## Payilo Pharmacy (extra)

- Receipts include batch & expiry — use a reliable **80mm** printer
- POS sells in **pieces** (scanner works as usual; pack size is set on the medicine master)
- Set **Manager PIN** in Settings before go-live
- Expired stock blocked at POS unless PIN override

---

## What usually fails

- Network printer without Windows driver
- Scanner in serial/COM mode instead of keyboard wedge
- Drawer cable in PC USB (needs **printer kick** port)
- Wrong paper width in Invoice Setup
- Wi-Fi shared printer without stable Windows queue

---

## Install order (provider)

1. Printer driver → Windows test page
2. Scanner → barcode types in Notepad + Enter
3. Drawer → printer kick port
4. Invoice Setup → paper width → test receipt → drawer pulse

---

## Data folder (support)

| Item | Location |
|------|----------|
| Shop database | `%APPDATA%\Payilo Pharmacy\pos.db` or `%APPDATA%\Payilo Retail\pos.db` |
| Open folder | **Settings → Software info → Data folder** |

Backup: [backup-restore.md](./backup-restore.md)

---

*Payilo · Hardware Checklist · Reseller internal + customer handout*
