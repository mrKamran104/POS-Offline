# Payilo Pharmacy — User Guide

**Complete Usage Manual · Version ______ · For medical store owners & cashiers**

| | |
|---|---|
| **Product** | Payilo Pharmacy |
| **Prepared for** | ________________ |
| **Support** | WhatsApp: ________________ |

---

## Contents

1. [About Payilo Pharmacy](#1-about-payilo-pharmacy)
2. [POS — daily billing](#2-pos--daily-billing)
3. [Medicines & stock](#3-medicines--stock)
4. [Batch, expiry & Strip/Tab sales](#4-batch-expiry--striptab-sales)
5. [Stock & expiry reports](#5-stock--expiry-reports)
6. [Sales & returns](#6-sales--returns)
7. [Optional: customers & credit](#7-optional-customers--credit)
8. [Optional: suppliers & purchases](#8-optional-suppliers--purchases)
9. [Reports](#9-reports)
10. [Day close & expenses](#10-day-close--expenses)
11. [Users & permissions](#11-users--permissions)
12. [Settings](#12-settings)
13. [Menu overview](#13-menu-overview)
14. [Common questions](#14-common-questions)

---

## 1. About Payilo Pharmacy

Payilo Pharmacy is billing and inventory software built for medical stores. It runs on your Windows PC and works **even when the internet is off**.

**Built for pharmacies:**

- Batch number & expiry tracking on every medicine
- **Strip / Tab** sale units at the counter
- Search by brand or **generic / salt name**
- Block expired medicines at POS (Manager PIN override)
- Expiry warnings on stock reports

Your software has been installed and activated by your provider. Open the desktop icon and log in with the credentials they gave you.

**Add cashiers:** **Users** (admin) — up to **4 cashiers + 1 admin**.

**Default setup:** Customers, suppliers, and purchases are **off** by default — enable in **Settings** if your store needs them.

---

## 2. POS — daily billing

Open **POS** — title shows **Pharmacy Sale**.

### Making a sale

1. **Search or scan** medicine (barcode or name)
2. If multiple batches exist, pick the correct **batch / expiry**
3. Choose sale unit: **Strip** or **Tab (Tablet)**
4. Set quantity
5. Choose payment method
6. **Save Bill (F9)** → confirm → receipt prints with batch & expiry

### Search tips

| Method | How |
|--------|-----|
| Brand name | Type or scan in search box |
| Generic / salt | **Ctrl+G** — generic-only search toggle |
| Barcode | Scan into search box |

### Strip vs Tab

| Unit | Meaning |
|------|---------|
| **Strip** | Sell whole strip (pack size = tabs per strip, set on product) |
| **Tab** | Sell individual tablets loose from a strip |

Toggle on POS before adding quantity.

### Payment methods

| Method | When to use |
|--------|-------------|
| **Cash** | Enter received amount → change calculated |
| **Card / Bank / Cheque** | Non-cash |
| **JazzCash / EasyPaisa** | Mobile wallet |
| **Credit** | Udhaar — needs customer (enable Customers in Settings first) |

### Hold & recall

- **F5** — hold bill
- **F6** — recall held bill

### After saving

- **F10** — reprint last bill (no stock change)
- **Ctrl+D** — duplicate last bill
- **Ctrl+Shift+D** — duplicate selected cart line (e.g. same medicine, different batch)

### Clear cart

- **F8** — clear bill

### Keyboard shortcuts

| Key | Action |
|-----|--------|
| **Enter** | Add / confirm |
| **F2** | Focus search |
| **F5** | Hold bill |
| **F6** | Recall held bill |
| **F8** | Clear bill |
| **F9** | Save bill |
| **F10** | Reprint last bill |
| **Ctrl+G** | Generic-only search |
| **Ctrl+D** | Duplicate last bill |
| **Ctrl+Shift+D** | Duplicate selected line |
| **Del** | Remove selected line |

---

## 3. Medicines & stock

Go to **Products** — labelled for **Pharmacy / medical**.

### Add a medicine

| Field | Purpose |
|-------|---------|
| **Name** | Brand name on receipt |
| **Generic name** | Salt name — used with **Ctrl+G** search |
| **Selling price** | Per strip or per tab (match your pricing) |
| **Pack size** | Tablets per strip |
| **Barcode** | For scanner |
| **Batch no.** | Required for pharmacy stock |
| **Expiry date** | Required — MM/YYYY or full date |
| **Stock** | Quantity (strips or tabs per your unit) |
| **Cost price** | For profit reports |

Each batch is tracked separately. Same medicine with a new batch = add batch under the product or create new stock entry.

### Tabs

| Tab | Purpose |
|-----|---------|
| **Products** | Add, edit medicines & batches |
| **Import** | Bulk CSV upload (pharmacy columns) |
| **Labels** | Print barcode / batch labels |

---

## 4. Batch, expiry & Strip/Tab sales

### At POS

- System picks **nearest expiry first** (FEFO) when possible
- **Expired** medicines are **blocked** — cannot sell without Manager PIN
- **Near expiry** — warning shown (days set in Settings, default 60)

### Manager PIN

Set in **Settings → Manager PIN**. Owner/manager enters PIN to override expired or restricted sales.

### On receipt

Batch number and expiry print on thermal receipt automatically.

Detail: [03-invoice-setup.md](./03-invoice-setup.md)

---

## 5. Stock & expiry reports

**Stock Report** shows:

- Medicine name, quantity
- Batch & expiry per line
- Low stock alerts
- Items nearing expiry

**Stock Adjust** — correct damaged, expired write-off, or counting errors. Always add a reason.

---

## 6. Sales & returns

**Sales** — all bills, search, reprint.

**Returns:**

1. **Sales → Returns**
2. Select original bill
3. Return items — stock added back to correct batch where possible

---

## 7. Optional: customers & credit

**Off by default.** Enable in **Settings → Enable Customers** if you sell on udhaar.

Then:

- Add customers under **Customers**
- **F7** at POS to select customer
- **Credit** payment method
- Track balances in **Credit** and **Aging** tabs

---

## 8. Optional: suppliers & purchases

**Off by default.** Enable **Suppliers** and **Purchases** in Settings if you record stock purchases in the system.

**Purchases** → select supplier, add medicines with batch/expiry, save — stock increases.

---

## 9. Reports

| Report | Shows |
|--------|-------|
| **Sales Report** | Daily sales, payment breakdown |
| **Stock Report** | Stock + **expiry dates** |
| **Purchase Report** | Purchases (if enabled) |
| **Profit & Loss** | Income vs expenses |
| **Item Profit** | Profit per medicine |
| **Audit Log** | Who changed what — open a row for **Details** (amounts, cash, names), **Changes** (field from → to), and line **Items** when relevant. Times show **seconds** so same-minute events stay ordered. Day close entries include sales/cash snapshot. |

---

## 10. Day close & expenses

**Day Close** — count cash in drawer, close day, print report. Enable in Settings if not visible. Closing (and reopening) a day is recorded in **Audit Log** with cash and sales totals.

**Expenses** — record shop costs (rent, utilities). Shows in Profit & Loss.

---

## 11. Users & permissions

**Admin** — full access.

**Cashiers** — limit to POS only in **Users** for counter staff.

Password: **Profile** (name at bottom of menu). On login, setup, profile, and user forms, use the **eye icon** on the password field to show or hide what you type. Manager PIN fields have the same toggle.

---

## 12. Settings

| Setting | Default (Pharmacy) | Notes |
|---------|-------------------|-------|
| Batch / expiry | Always on | Cannot turn off |
| Expiry warning days | 60 days | Adjust as needed |
| Low stock threshold | 15 | Warning level |
| Enable Customers | Off | Turn on for udhaar |
| Enable Suppliers / Purchases | Off | Turn on for purchase entry |
| Enable Day Close | On | End-of-day cash |
| Tax | Off | Enable GST if needed |
| Manager PIN | Not set | **Set this first** |

**Invoice Setup:** [03-invoice-setup.md](./03-invoice-setup.md)

**License:** If warning appears, internet → **Validate online**. Renewal via provider.

---

## 13. Menu overview

**Sales** — POS · Sales · Day Close

**Masters** — Products · Stock Adjust · (Customers, Suppliers, Purchases if enabled) · Quotations

**Reports** — Sales · Stock · Purchase · Profit & Loss · Item Profit · Audit Log

**System** — Expenses · Users · Settings · About

---

## 14. Common questions

**Customer asks for generic name, not brand?**  
**Ctrl+G** → search generic/salt name.

**Sell 3 tablets loose?**  
Set unit to **Tab**, quantity 3. Pack size must be set on product.

**Expired medicine blocked?**  
Correct behaviour. Dispose of stock via **Stock Adjust**. Manager PIN only if authorised override.

**No internet — can I sell?**  
Yes, if license active and check-in not due.

**Backup?**  
[../shared/backup-restore.md](../shared/backup-restore.md)

---

*Payilo Pharmacy — User Guide · Print → Save as PDF (A4, narrow margins)*
