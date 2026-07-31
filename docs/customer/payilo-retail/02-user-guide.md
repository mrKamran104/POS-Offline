# Payilo Retail — User Guide

**Complete Usage Manual · Version ______ · For shop owners, managers & cashiers**

| | |
|---|---|
| **Product** | Payilo Retail |
| **Prepared for** | ________________ |
| **Support** | WhatsApp: ________________ |

---

## Contents

1. [About Payilo Retail](#1-about-payilo-retail)
2. [POS — daily billing](#2-pos--daily-billing)
3. [Products](#3-products)
4. [Customers & credit](#4-customers--credit)
5. [Suppliers & purchases](#5-suppliers--purchases)
6. [Stock](#6-stock)
7. [Sales & returns](#7-sales--returns)
8. [Quotations](#8-quotations)
9. [Reports](#9-reports)
10. [Day close](#10-day-close)
11. [Expenses](#11-expenses)
12. [Users & permissions](#12-users--permissions)
13. [Settings](#13-settings)
14. [Menu overview](#14-menu-overview)
15. [Common questions](#15-common-questions)

---

## 1. About Payilo Retail

Payilo Retail is billing and shop management software for your Windows PC. It works **even when the internet is off** — all sales, stock, and reports stay on your computer.

**What you can do:**

- Fast counter billing (POS) with barcode scanner
- Manage products, stock, purchases & suppliers
- Track customer credit (udhaar)
- Daily sales reports, profit, and day close
- Print thermal receipts (80mm / 58mm) and A4 invoices

Your software has been installed and activated by your provider. Open the desktop icon and log in with the credentials they gave you.

**Add cashiers:** Go to **Users** (admin) — up to **4 cashiers + 1 admin** (5 accounts total).

---

## 2. POS — daily billing

Open **POS** from the left menu. This is where cashiers work all day.

### Making a sale

1. **Search or scan** an item (barcode scanner types like a keyboard)
2. Item appears in the cart — change quantity if needed
3. Add more items
4. Choose **payment method**
5. For **cash**: enter amount received → change is calculated
6. Press **Save Bill (F9)** → confirm → receipt prints

### Payment methods

| Method | When to use |
|--------|-------------|
| **Cash** | Customer pays cash — enter received amount |
| **Card / Bank / Cheque** | Non-cash — no change calculation |
| **JazzCash / EasyPaisa** | Mobile wallet |
| **Credit** | Udhaar — **must select a customer** (not Walk-in) |

### Customer on the bill

- **F7** — customer picker
- **F3** — add new customer from POS
- Select customer before **Credit** payment

### Hold & recall

- **F5** — hold current bill (optional label)
- **F6** — recall a held bill

### After saving

- **F10** — reprint last bill (stock **not** reduced again)
- **Ctrl+D** — duplicate last bill into new sale

### Clear cart

- **F8** — clear bill, start fresh

### Discount & tax

- Apply discount on bill (amount or %)
- Turn on tax (GST/VAT) in **Settings** — set rate and label

### Keyboard shortcuts

| Key | Action |
|-----|--------|
| **Enter** | Add item / confirm |
| **F2** | Focus search |
| **F3** | New customer |
| **F5** | Hold bill |
| **F6** | Recall held bill |
| **F7** | Customer picker |
| **F8** | Clear bill |
| **F9** | Save bill |
| **F10** | Reprint last bill |
| **Ctrl+D** | Duplicate last bill |
| **Del** | Remove selected line |
| **Esc** | Close popups |

Shortcuts appear in the bar at the bottom of POS. Tap **ⓘ** for the full list.

---

## 3. Products

Go to **Products** to manage your item list.

### Add a product

Minimum fields:

- **Name** — appears on receipt
- **Selling price**
- **Stock** (opening quantity)

Recommended:

- **Barcode** — for scanner at POS
- **SKU / code**
- **Category**, **location** (shelf)
- **Cost price** — for profit reports
- **Trade / Retail / Wholesale** prices — if you sell at different rates

### Tabs

| Tab | Purpose |
|-----|---------|
| **Products** | Add, edit, search items |
| **Import** | Bulk upload from CSV |
| **Price List** | View / print price list |
| **Labels** | Print barcode labels |

### CSV import

1. **Products → Import**
2. Download sample CSV
3. Fill in Excel → save as CSV
4. Upload → review → import

---

## 4. Customers & credit

Go to **Customers** (enabled by default in Payilo Retail).

### Add a customer

Name, phone, address (optional). Enter opening balance if they already owe you.

### Credit sales at POS

1. Select customer (**F7**)
2. Payment → **Credit**
3. Save — amount added to their balance

### Track balances

- **Customers** list — balance per customer
- **Credit** tab — ledger of sales & payments
- **Aging** tab — overdue by 30 / 60 / 90 days

### Receive payment

From customer ledger → record **payment received**.

---

## 5. Suppliers & purchases

Enabled by default. Track stock coming in from suppliers.

### Suppliers

**Suppliers** → add name, phone, company.

### Record a purchase

**Purchases**:

1. Select supplier
2. Add items & quantities (stock updates automatically)
3. Save purchase bill

### Pay supplier

**Suppliers → Payments** — record amounts paid.

---

## 6. Stock

Stock updates when you sell, purchase, or return.

### Manual correction

**Stock Adjust** — increase or decrease with a reason (damage, found stock, etc.).

### Check levels

**Stock Report** — current quantities and low-stock alerts.

### Optional: batch & expiry

In **Settings**, you can enable batch/expiry tracking for items that need it (e.g. packaged food). Off by default for general retail.

---

## 7. Sales & returns

Go to **Sales**.

### Sales register

View all bills, search by number/date/customer, reprint any bill.

### Sale return

1. **Sales → Returns**
2. Select original bill
3. Choose items & quantities
4. Stock added back automatically

---

## 8. Quotations

**Quotations** — create a price quote (no stock change). Print or convert to sale when customer confirms.

---

## 9. Reports

| Report | Shows |
|--------|-------|
| **Sales Report** | Sales by date, payment, cashier |
| **Stock Report** | Current stock, low stock |
| **Purchase Report** | Purchases by date & supplier |
| **Profit & Loss** | Income vs expenses |
| **Item Profit** | Profit per product |
| **Audit Log** | Who changed what — select a row for **Details**, field **Changes** (from → to), and line **Items** when available. Times include **seconds**. Day close shows cash/sales snapshot. |

Use date filters. Preview and print from each report.

---

## 10. Day close

**Day Close** — end-of-day cash reconciliation:

1. Enter **actual cash in drawer**
2. System compares with expected cash from today's sales
3. **Close the day** — locks totals
4. Print day-close report

Admin/manager should day-close daily. Close and reopen actions appear in **Audit Log** with the day’s cash and sales figures.

---

## 11. Expenses

**Expenses** — record rent, salary, utilities, etc. Appears in Profit & Loss.

---

## 12. Users & permissions

**Admin** — full access.

**Cashiers** — restrict pages in **Users** (e.g. POS only, no reports).

Change password: **Profile** (click name at bottom of menu). Password and PIN fields have an **eye icon** to show or hide the value while typing.

---

## 13. Settings

**Settings** (admin):

| Setting | Purpose |
|---------|---------|
| Enable Customers | Customers menu & credit at POS |
| Enable Suppliers / Purchases | Stock-in from suppliers |
| Enable Quotations | Quotes before sale |
| Enable Day Close | End-of-day reconciliation |
| Tax | GST/VAT on/off, rate, label |
| Default discount | Pre-fill on new bills |
| Low stock threshold | Low-stock warning level |
| Batch / expiry | Optional batch tracking |
| Manager PIN | Override sensitive actions |

**Invoice Setup** — receipt, logo, printer: see [03-invoice-setup.md](./03-invoice-setup.md)

**Software info** — version, data folder, updates.

**License** — status, check-in. If app shows a warning, connect internet → **Validate online**. Renewal through your provider.

---

## 14. Menu overview

**Sales** — POS · Sales · Day Close

**Masters** — Customers · Suppliers · Purchases · Stock Adjust · Products · Quotations

**Reports** — Sales · Stock · Purchase · Profit & Loss · Item Profit · Audit Log

**System** — Expenses · Users · Settings · About

> Menus may hide if turned off in Settings or cashier lacks permission.

---

## 15. Common questions

**No internet — can I sell?**  
Yes, if license is active and check-in is not overdue.

**Wrong item in cart?**  
Select line → **Del**.

**Duplicate receipt?**  
**F10** for last bill. Older bills: **Sales** → reprint.

**Stock wrong?**  
**Stock Adjust**, or check missed purchase/return.

**Forgot password?**  
Contact your provider.

**Backup?**  
See [../shared/backup-restore.md](../shared/backup-restore.md)

---

*Payilo Retail — User Guide · Print → Save as PDF (A4, narrow margins)*
