# Hardware checklist — Payilo POS

Customer / reseller sheet. **“Tested with …”** lines ko apne real devices se update karo.

---

## Required for a smooth counter

| Device | Spec | Notes |
|--------|------|--------|
| **Thermal printer** | USB, **80mm** (or 58mm) | Windows print queue; set paper width in Payilo print settings |
| **Barcode scanner** | USB **keyboard-wedge** (HID) | Scans like typing + Enter — works in POS search without special driver |
| **Cash drawer** | RJ11/RJ12 via printer **kick / pulse** | Drawer opens with printer cash-drawer command (when wired to printer) |
| **PC / laptop** | Windows 10/11 | Offline-capable; keep charger on counter PC |

Optional: second display, UPS, external USB hub.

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

## What usually fails (avoid bad installs)

- Network-only printer without working Windows driver  
- Scanner in “serial / COM” mode instead of keyboard  
- Drawer cable into PC (needs printer kick port, not random USB)  
- Wrong paper width in settings (receipt cut-off / huge margins)

---

## Quick install order

1. Install printer driver → Windows test page  
2. Plug scanner → Notepad mein barcode type hona chahiye  
3. Wire drawer to printer  
4. Open Payilo → print test receipt → check drawer pulse if supported
