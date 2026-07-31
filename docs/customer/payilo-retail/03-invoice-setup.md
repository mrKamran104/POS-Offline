# Payilo Retail — Invoice Setup Guide

**Invoice & Receipt Setup · Version ______**

| | |
|---|---|
| **Product** | Payilo Retail |
| **Prepared for** | ________________ |
| **Support** | WhatsApp: ________________ |

---

## Contents

1. [Open Invoice Setup](#1-open-invoice-setup)
2. [Shop details & logo](#2-shop-details--logo)
3. [Thermal receipt (counter)](#3-thermal-receipt-counter)
4. [A4 invoice](#4-a4-invoice)
5. [A4 report layout](#5-a4-report-layout)
6. [Printer & cash drawer](#6-printer--cash-drawer)
7. [First receipt test checklist](#7-first-receipt-test-checklist)
8. [Common problems](#8-common-problems)

---

## 1. Open Invoice Setup

1. Log in as **admin**
2. Go to **Settings** (left menu → System)
3. Click **Invoice Setup** (or open **Templates** from the menu)
4. You will see three tabs: **Thermal · A4 Invoice · A4 Report**

Save after each change. Always run a **test print** before going live at the counter.

---

## 2. Shop details & logo

At the top of Invoice Setup, fill in your shop information:

> If you used **Setup Shop** on first run, name / phone / shop email / address may already be filled. Upload the **logo** here (not during Setup Shop).

| Field | What to enter |
|-------|---------------|
| **Company name** | Your shop name (appears on every receipt) |
| **Address** | Shop address |
| **Phone** | Contact number |
| **Email** | Optional — for A4 invoices |
| **Footer text** | Optional — e.g. "Thank you · No returns on sale items" |
| **Logo** | Upload your shop logo (shows on receipts if enabled) |

**Tips:**

- Use a simple, high-contrast logo — thermal printers print in black only
- Keep footer text short — long text may wrap awkwardly on 58mm paper
- Click **Save** after uploading or changing the logo

---

## 3. Thermal receipt (counter)

This is your main counter receipt. Open the **Thermal** tab.

### Paper width

| Setting | When to use |
|---------|-------------|
| **80mm** | Most common thermal printers |
| **58mm** | Smaller portable printers |

> Match this to your physical printer roll. Wrong width = cut-off text or huge margins.

### What appears on the receipt

Use the toggles to show or hide:

- Shop logo
- Shop address & phone
- Bill number & date
- Cashier name
- Item lines with quantity & amount
- Subtotal, discount, tax
- Payment method & change (for cash)
- Footer message

### Optional: batch & expiry on receipt

If you track batch numbers or expiry dates (e.g. packaged food), enable **Batch / expiry on receipt** in **Settings**. By default this is off for retail shops.

### Margins & layout

- Adjust top/bottom margins if text is too close to the cut edge
- Use **Preview** on screen before printing
- Click **Test print** or **Print preview** to check on real paper

---

## 4. A4 invoice

Open the **A4 Invoice** tab for full-page bills (delivery orders, wholesale, or customer copies).

| Setting | Purpose |
|---------|---------|
| Show logo | Shop logo at top |
| Show address | Full shop details |
| Show item details | Product name, qty, rate, amount |
| Show payment info | Cash / card / credit breakdown |
| Footer | Custom message at bottom |

Use A4 when the customer needs a formal bill — not for every counter sale.

---

## 5. A4 report layout

Open the **A4 Report** tab. This controls how **printed reports** look (sales report, stock report, day close, etc.).

Set your shop name and header once — all reports will use the same layout when you print from the Reports section.

---

## 6. Printer & cash drawer

### Thermal printer

1. Install the printer driver in **Windows** first (Settings → Printers)
2. Print a Windows test page to confirm it works
3. In Payilo Retail → Invoice Setup → select your printer (desktop app)
4. Set paper width (80mm or 58mm) → **Test print**

### Barcode scanner

- USB **keyboard-type** scanner — no setup inside Payilo
- Scan directly into the POS search box

### Cash drawer

The cash drawer connects to the **printer's kick port** (RJ11 cable), not to the PC.

1. Wire drawer → printer cash-drawer port
2. In Invoice Setup → enable **Open cash drawer on sale** (if available)
3. Save a cash sale → drawer should pop open

> If the drawer does not open, check the cable on the printer port and test from the printer driver.

---

## 7. First receipt test checklist

Complete this before your first real customer:

| Step | Done |
|------|------|
| Shop name, phone, and address entered | ☐ |
| Logo uploaded (if using) | ☐ |
| Paper width set to match printer (80mm or 58mm) | ☐ |
| Test thermal receipt printed — text not cut off | ☐ |
| Barcode scan works in POS search box | ☐ |
| Cash drawer opens on sale (if connected) | ☐ |
| Footer text looks correct | ☐ |

---

## 8. Common problems

| Problem | Fix |
|---------|-----|
| Receipt text cut off on right | Paper width wrong — switch 80mm ↔ 58mm |
| Logo too big / blurry | Use a smaller, simpler black logo |
| Printer not listed | Install Windows driver; restart app |
| Drawer does not open | Cable must go to **printer** kick port, not PC USB |
| Blank receipt | Check printer is online; try Windows test page first |
| Wrong shop name on bill | Update company name in Invoice Setup → Save |

---

## Need help?

Contact your provider: WhatsApp ________________

Hardware detail: [../shared/hardware-checklist.md](../shared/hardware-checklist.md)

---

*Payilo Retail — Invoice Setup Guide · Print → Save as PDF (A4, narrow margins)*
