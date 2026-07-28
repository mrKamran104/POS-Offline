# Hardware checklist — Payilo POS

Customer / reseller sheet. Update **“Tested with …”** lines with your real devices.

---

## Required for a smooth counter

| Device | Spec | Notes |
|--------|------|--------|
| **Thermal printer** | USB, **80mm** (or 58mm) | Windows print queue; set paper width in **Invoice Setup** |
| **Barcode scanner** | USB **keyboard-wedge** (HID) | Scans like typing + Enter — no special driver needed in POS search |
| **Cash drawer** | RJ11/RJ12 via printer **kick / pulse** | Drawer connects to the printer cash-drawer port (not directly to PC USB) |
| **PC / laptop** | Windows 10/11 | Offline-capable; keep charger / UPS on the counter PC |

Optional: second display (customer-facing total), UPS, external USB hub.

---

## Tested with (fill before you sell)

Update after you personally test:

| Role | Model | Result | Date |
|------|--------|--------|------|
| Thermal 80mm | _e.g. Xprinter XP-N160I / …_ | ☐ OK | |
| Thermal 58mm | _…_ | ☐ OK | |
| Scanner (wedge) | _e.g. Symbol / Honeywell / cheap HID_ | ☐ OK | |
| Cash drawer | _via printer pinout_ | ☐ OK | |

**Brochure line (example):**  
*“Tested with USB 80mm thermal printers and keyboard-wedge barcode scanners on Windows 10/11.”*

---

## Pharmacy shops (extra)

- Batch / expiry labels may appear on receipts or internal reports — use a reliable printer  
- **Strip / Tab** sale unit toggle on POS — barcode scanning works as usual  
- Expired stock may require a **manager PIN** — have the admin set the PIN in **Settings**

---

## What usually fails (avoid bad installs)

- Network-only printer without a working Windows driver  
- Scanner in “serial / COM” mode instead of keyboard wedge  
- Drawer cable plugged into PC USB (needs **printer kick** port)  
- Wrong paper width in **Invoice Setup** (receipt cut-off / huge margins)  
- Printer shared over Wi‑Fi without a stable Windows queue

---

## Quick install order

1. Install printer driver → Windows test page  
2. Plug scanner → barcode should type in Notepad + Enter  
3. Wire drawer to printer kick port  
4. Payilo → **Invoice Setup** → paper width → test receipt → check drawer pulse

---

## Software paths (support)

| Item | Location |
|------|----------|
| Shop database | `%APPDATA%\Payilo POS\pos.db` |
| Open folder | **Settings → Software info → Data folder** |

Backup guide: [04-backup-restore.md](./04-backup-restore.md)
