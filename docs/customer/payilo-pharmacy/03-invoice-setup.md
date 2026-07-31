# Payilo Pharmacy — Invoice Setup Guide

**Invoice & Receipt Setup · Version ______**

| | |
|---|---|
| **Product** | Payilo Pharmacy |
| **Prepared for** | ________________ |
| **Support** | WhatsApp: ________________ |

---

## Contents

1. [Open Invoice Setup](#1-open-invoice-setup)
2. [Shop details & logo](#2-shop-details--logo)
3. [Thermal receipt (counter)](#3-thermal-receipt-counter)
4. [Batch & expiry on receipts](#4-batch--expiry-on-receipts)
5. [A4 invoice](#5-a4-invoice)
6. [A4 report layout](#6-a4-report-layout)
7. [Printer & cash drawer](#7-printer--cash-drawer)
8. [First receipt test checklist](#8-first-receipt-test-checklist)
9. [Common problems](#9-common-problems)

---

## 1. Open Invoice Setup

1. Log in as **admin**
2. Go to **Settings** (left menu → System)
3. Click **Invoice Setup** (or open **Templates** from the menu)
4. You will see three tabs: **Thermal · A4 Invoice · A4 Report**

Save after each change. Always run a **test print** before going live at the counter.

---

## 2. Shop details & logo

At the top of Invoice Setup, fill in your pharmacy information:

> If you used **Setup Shop** on first run, name / phone / shop email / address may already be filled. Upload the **logo** here (not during Setup Shop).

| Field | What to enter |
|-------|---------------|
| **Company name** | Your medical store name |
| **Address** | Shop address |
| **Phone** | Contact number |
| **Email** | Optional — for A4 invoices |
| **Footer text** | Optional — e.g. "Store medicines in a cool, dry place" |
| **Logo** | Upload your pharmacy logo |

**Tips:**

- Use a simple black logo — thermal printers do not print colour
- Keep footer text short on 58mm rolls
- Click **Save** after uploading the logo

---

## 3. Thermal receipt (counter)

This is your main sale receipt. Open the **Thermal** tab.

### Paper width

| Setting | When to use |
|---------|-------------|
| **80mm** | Standard pharmacy counter printers |
| **58mm** | Compact / portable printers |

> Wrong width = batch numbers or expiry dates get cut off. Always test with a real medicine line.

### What appears on the receipt

Typical pharmacy receipt includes:

- Shop name, address, phone
- Bill number & date
- **Medicine name**, quantity, rate, amount
- **Batch number & expiry** (always shown for pharmacy)
- Subtotal, discount, tax
- Payment method & change
- Footer message

Use toggles in the Thermal tab to control logo, address, and layout. Preview on screen before printing.

---

## 4. Batch & expiry on receipts

For Payilo Pharmacy, **batch and expiry tracking is always on**. Each medicine sale can show:

- Batch number
- Expiry date (MM/YYYY or full date)

This appears on the thermal receipt and in stock reports — important for customer trust and your own records.

**Manager PIN:** If a medicine is near expiry or expired, the system may block the sale. Set a **Manager PIN** in **Settings** so the owner can override when needed.

**Expiry warning:** In **Settings**, set how many days before expiry to show warnings (default: 60 days).

---

## 5. A4 invoice

Open the **A4 Invoice** tab for full-page bills.

Useful for:

- Hospital / clinic supply orders
- Insurance or corporate customers
- Customer copy with full batch/expiry detail

Ensure **batch & expiry** columns are visible in the A4 preview before printing.

---

## 6. A4 report layout

Open the **A4 Report** tab. Controls printed layout for:

- Stock report (with expiry)
- Sales report
- Day close report

Set shop name and header once — all reports use this layout.

---

## 7. Printer & cash drawer

### Thermal printer

1. Install printer driver in **Windows** first
2. Print a Windows test page
3. In Payilo Pharmacy → Invoice Setup → select printer (desktop app)
4. Set paper width → **Test print** with a sample medicine line including batch/expiry

> Pharmacy receipts are slightly longer than retail — confirm batch and expiry lines are not cut off.

### Barcode scanner

- USB keyboard-type scanner — scan into POS search box
- Works for medicine barcodes as usual

### Cash drawer

Connect drawer to **printer kick port** (RJ11), not PC USB.

1. Wire drawer → printer
2. Enable **Open cash drawer on sale** in Invoice Setup
3. Save a test sale → drawer should open

---

## 8. First receipt test checklist

| Step | Done |
|------|------|
| Pharmacy name, phone, address entered | ☐ |
| Logo uploaded (if using) | ☐ |
| Paper width matches printer (80mm or 58mm) | ☐ |
| Test receipt shows **medicine name + batch + expiry** | ☐ |
| Text not cut off on right edge | ☐ |
| Barcode scan finds medicine in POS | ☐ |
| Cash drawer opens on sale (if connected) | ☐ |
| Manager PIN set in Settings (recommended) | ☐ |

---

## 9. Common problems

| Problem | Fix |
|---------|-----|
| Batch/expiry missing on receipt | Pharmacy edition always tracks batch — check item has batch entered in Products |
| Expiry cut off on receipt | Reduce footer text or switch to 80mm paper |
| Expired medicine blocked at POS | Expected behaviour — use Manager PIN to override if authorised |
| Receipt too long | Normal for pharmacy — use 80mm printer for best results |
| Printer not listed | Install Windows driver; restart app |

---

## Need help?

Contact your provider: WhatsApp ________________

Hardware detail: [../shared/hardware-checklist.md](../shared/hardware-checklist.md)

---

*Payilo Pharmacy — Invoice Setup Guide · Print → Save as PDF (A4, narrow margins)*
