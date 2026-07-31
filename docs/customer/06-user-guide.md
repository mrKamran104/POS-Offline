# Payilo POS — User Guide

**For shop owners, managers & cashiers**

This guide explains how to use Payilo POS in plain language — no technical knowledge needed.  
Keep a printed copy near the counter, or save as PDF (open this file → Print → Save as PDF).

---

## What is Payilo POS?

Payilo POS is shop billing software that runs on your Windows PC. It works **even when the internet is off** — sales, stock, and reports stay on your computer.

**Good for:**

- General retail shops (grocery, clothing, hardware, etc.)
- Pharmacy / medical stores (batch, expiry, Strip/Tab sales)

**Main things you can do:**

- Fast billing at the counter (POS)
- Manage products, stock, purchases & suppliers
- Customer credit (udhaar) tracking
- Daily reports, profit, day close
- Print thermal receipts (80mm / 58mm)

---

## 1. First-time setup

### Install the software

1. Run the setup file your seller sent you (`.exe` installer).
2. Open **Payilo POS** from the desktop icon.
3. On first launch you will see **Initial Setup** — **2 steps**:
   - **Step 1:** Admin name, email, password
   - **Step 2:** Shop name, phone (optional), shop type
4. Log in with the admin account you just created.

**Shop type:**

| Type | Best for |
|------|----------|
| **General retail** | Normal shops — items sold by piece, box, kg, etc. |
| **Pharmacy** | Medical stores — batch/expiry stock, Strip/Tab sale units |

> Shop type is chosen once at setup. Some sellers send a build locked to one type.

### Activate your license

The installed desktop app needs a **license key** from your seller.

1. On first open, or go to **Settings → License**
2. Enter your license key → **Activate license**
3. Internet is needed for first activation
4. After that, you can sell offline until the next **check-in** date

**License tips:**

- A warning appears in the last **7 days** before check-in — connect to internet and tap **Validate online**
- If the app locks, go online and validate again
- **Renewal** is done through your seller — the app does not extend plans by itself

Full license help: see [05-license-guide.md](./05-license-guide.md)

### Add cashiers (optional)

Go to **Users** (admin only):

- **1 admin** + up to **4 cashiers** (5 accounts total)
- Each cashier can get limited page access (e.g. POS only, no reports)
- Cashiers log in with their own email and password

---

## 2. Your first day — quick checklist

| Step | Where | What to do |
|------|-------|------------|
| 1 | **Products** | Add items (or use **Import** tab for CSV bulk upload) |
| 2 | **Settings → Invoice Setup** | Set paper width (80mm or 58mm), shop logo, receipt text |
| 3 | **POS** | Make a test sale → print receipt → check cash drawer |
| 4 | Backup | Copy your data folder to USB (see Section 12) |

One-page version: [01-quickstart-1page.md](./01-quickstart-1page.md)

---

## 3. POS — daily billing (most important)

Open **POS** from the left menu. This is where cashiers spend most of their time.

### Making a sale

1. **Search or scan** an item (barcode scanner types like a keyboard — just scan into the search box)
2. Item appears in the cart — change quantity if needed
3. Add more items the same way
4. Choose **payment method** (Cash, Card, Bank, JazzCash, EasyPaisa, Credit, etc.)
5. For **cash**: enter amount received — change is calculated automatically
6. Press **Save Bill (F9)** → confirm → receipt prints (if printer is set up)

### Payment methods

| Method | When to use |
|--------|-------------|
| **Cash** | Customer pays cash — enter received amount |
| **Card / Bank / Cheque** | Non-cash payments — no change calculation |
| **JazzCash / EasyPaisa** | Mobile wallet payments |
| **Credit** | Customer buys on udhaar — **must select a customer** (not Walk-in) |

> Credit sales need **Customers** enabled in Settings and a registered customer on the bill.

### Customer on the bill

- **F7** — open customer picker (or type name on bill if customers are off)
- **F3** — add a new customer quickly from POS
- Select a customer before saving if using **Credit** payment

### Hold & recall bills

Sometimes a customer steps away mid-sale:

- **F5** — **Hold** the current bill (optional label, e.g. "Ahmed — 3 items")
- **F6** — **Recall** a held bill from the list
- Cart clears after hold — recall brings items back

### After saving

- **F10** — **Reprint** last bill (does **not** reduce stock again)
- **Ctrl+D** — **Duplicate** last bill into a new sale (useful for similar orders)

### Clear the cart

- **F8** — clear current bill and start fresh

### Discount & tax

- Discount can be applied on the bill (amount or %)
- Tax (GST/VAT) can be turned on in **Settings** — rate and label are configurable

### Keyboard shortcuts (daily use)

| Key | Action |
|-----|--------|
| **Enter** | Add selected item / confirm |
| **F2** | Focus item search |
| **F3** | New customer |
| **F5** | Hold bill |
| **F6** | Recall held bill |
| **F7** | Customer picker |
| **F8** | Clear bill |
| **F9** | Save bill |
| **F10** | Reprint last bill |
| **Ctrl+D** | Duplicate last bill |
| **Del** | Remove selected cart line |
| **Esc** | Close popups / customer list |

On POS screen, shortcuts also appear in the bar at the bottom. Tap the **ⓘ** icon for the full list.

---

## 4. Products

Go to **Products** to manage your item list.

### Add a product

Fill in at minimum:

- **Name** — what appears on the receipt
- **Selling price**
- **Stock** (opening quantity)

Optional but useful:

- **Barcode** — for scanner at POS
- **SKU / code**
- **Category**, **location** (shelf)
- **Cost price** — for profit reports
- **Low stock alert** level

### Tabs inside Products

| Tab | Purpose |
|-----|---------|
| **Products** | Add, edit, search items |
| **Import** | Bulk upload from CSV file |
| **Price List** | View/print price list |
| **Labels** | Print barcode labels |

### CSV import

1. Open **Products → Import**
2. Download the sample CSV if needed
3. Fill your items in Excel → save as CSV
4. Upload → review → import

> Tip: Import is fastest when setting up a new shop with many items.

---

## 5. Customers & credit (udhaar)

Go to **Customers** (enable in **Settings** if not visible).

### Add a customer

- Name, phone, address (optional)
- Opening balance if they already owe you

### Credit sales at POS

1. Select the customer on the bill (**F7**)
2. Payment method → **Credit**
3. Save bill — amount is added to their balance

### Track who owes what

- **Customers** list shows balance per customer
- **Credit** tab — ledger of credit sales & payments
- **Aging** tab — overdue balances by age (30/60/90 days)

### Receive payment

From the customer's ledger, record a **payment received** to reduce their balance.

---

## 6. Suppliers & purchases

Enable in **Settings** if your shop buys stock from suppliers.

### Suppliers

Go to **Suppliers** — add supplier name, phone, company.

### Record a purchase

Go to **Purchases**:

1. Select supplier
2. Add items & quantities (updates stock automatically)
3. Save purchase bill

### Pay supplier

Go to **Suppliers → Payments** (or Payables) to record amounts paid to suppliers.

---

## 7. Stock

Stock updates automatically when you:

- **Sell** at POS
- **Purchase** stock
- **Return** a sale (see Sales section)

### Manual stock correction

Go to **Stock Adjust**:

- Increase or decrease quantity
- Add a reason (damage, found stock, correction, etc.)

### Check stock levels

Go to **Stock Report** — see current quantities, low stock, and (for pharmacy) expiry info.

---

## 8. Sales history & returns

Go to **Sales** from the menu.

### Sales register

- View all past bills
- Search by bill number, date, customer
- Reprint any old bill

### Sale return

1. Open **Sales → Returns** tab (or return button on a bill)
2. Select the original bill
3. Choose items & quantities to return
4. Stock is added back automatically

---

## 9. Quotations

Go to **Quotations** (enable in Settings):

- Create a price quote for a customer (no stock change)
- Print or share the quotation
- Convert to a sale when the customer confirms

---

## 10. Reports

All reports are under the **Reports** section in the left menu.

| Report | What it shows |
|--------|---------------|
| **Sales Report** | Sales by date, payment method, cashier |
| **Stock Report** | Current stock, low stock, expiry (pharmacy) |
| **Purchase Report** | Purchases by date & supplier |
| **Profit & Loss** | Income vs expenses overview |
| **Item Profit** | Profit per product |
| **Audit Log** | Who changed what (admin oversight) |

Use date filters at the top of each report. Most reports can be previewed and printed.

---

## 11. Day close

Go to **Day Close** (enable in Settings).

At end of day:

1. Open **Day Close**
2. Enter **cash in drawer** (actual counted cash)
3. System compares with expected cash from today's sales
4. **Close the day** — locks that day's totals
5. Print day-close report for your records

> Only admin/manager should day-close. Reopening a closed day may need admin access.

---

## 12. Expenses

Go to **Expenses** to record shop costs (rent, salary, utilities, etc.).

Expenses appear in **Profit & Loss** report.

---

## 13. Settings

Go to **Settings** (admin).

### Shop options

| Setting | What it does |
|---------|--------------|
| **Enable Customers** | Show Customers menu & credit at POS |
| **Enable Suppliers / Purchases** | Stock-in from suppliers |
| **Enable Quotations** | Quote before sale |
| **Enable Day Close** | End-of-day cash reconciliation |
| **Tax** | Turn GST/VAT on/off, set rate & label |
| **Default discount** | Pre-fill discount on new bills |
| **Low stock threshold** | When to warn "low stock" |
| **Manager PIN** | Required for sensitive actions (e.g. selling expired pharmacy stock) |
| **Batch / expiry** | Show batch & expiry on receipts (pharmacy) |

### Invoice Setup

Click **Invoice Setup** in Settings (or go to **Templates**):

- **Thermal receipt** — paper width (80mm / 58mm), header/footer text, logo
- **A4 invoice** — for full-page bills
- **Report layout** — for printed reports
- **Test print** — always test after changing paper size

### Software info & updates

**Settings → Software info**:

- App version
- **Data folder** — opens where your shop data is stored (for backup)
- Check for updates (desktop app)

### License

**Settings → License** — status, check-in date, validate online.

---

## 14. Pharmacy shops — extra tips

If your shop type is **Pharmacy**, you get extra features:

### Batch & expiry

- Each product can have **batches** with expiry dates
- Stock is tracked per batch
- Expired items are blocked at POS (manager PIN can override if set)

### Strip / Tab sales

On POS, toggle sale unit:

- **Strip** — sell whole strip
- **Tab (Tablet)** — sell individual tablets from a strip

Pack size (tabs per strip) is set on the product.

### Search by generic name

- **Ctrl+G** — search by generic/salt name only (useful when customer asks for "Paracetamol" not brand name)

### Duplicate line

- **Ctrl+Shift+D** — duplicate the selected cart line (same item, another batch if needed)

### Expiry warnings

- Settings → set **expiry warning days** (default 30)
- Stock Report shows items nearing expiry

---

## 15. Users & permissions

**Admin** has full access.

**Cashiers** can be restricted — in **Users**, edit a cashier and tick which pages they can open:

- POS only (typical for counter staff)
- Products (view/edit)
- Reports (manager)
- etc.

Change password: each user can update from **Profile** (click name at bottom of menu).

---

## 16. Backup — protect your data

Your shop data lives on the PC — **not in the cloud**. Back up regularly!

**Simple rule:** Close the app → copy the data folder to USB or Google Drive.

| What | Where (Windows) |
|------|-----------------|
| Data folder | `%APPDATA%\Payilo POS\` |
| Shortcut in app | **Settings → Software info → Data folder** |
| Minimum file | `pos.db` (all shop data) |
| Best | Whole folder (includes logo + license) |

**How often?** Daily or weekly — make it a habit.

Full guide: [04-backup-restore.md](./04-backup-restore.md)

---

## 17. Hardware (printer, scanner, drawer)

| Device | Notes |
|--------|-------|
| **Thermal printer** | USB, 80mm (or 58mm) — set width in Invoice Setup |
| **Barcode scanner** | USB keyboard type — scan into POS search box |
| **Cash drawer** | Connects to printer kick port (not PC USB) |
| **PC** | Windows 10/11, keep on counter with charger/UPS |

Full checklist: [03-hardware-checklist.md](./03-hardware-checklist.md)

---

## 18. Menu overview

Quick map of the left sidebar:

**Sales**

- POS · Sales · Day Close

**Masters**

- Customers · Suppliers · Purchases · Stock Adjust · Products · Quotations

**Reports**

- Sales Report · Stock Report · Purchase Report · Profit & Loss · Item Profit · Audit Log

**System**

- Expenses · Users · Settings · About

> Some menus hide if turned off in Settings or if the cashier lacks permission.

---

## 19. Common questions

**Internet off — can I still sell?**  
Yes, as long as your license is active and check-in is not overdue.

**Wrong item scanned — how to remove?**  
Select the line in cart → press **Del**, or click remove.

**Customer wants duplicate receipt?**  
**F10** reprints the last bill. For older bills, go to **Sales** → find bill → reprint.

**Stock shows wrong quantity?**  
Use **Stock Adjust** to fix, or check if a return/purchase was missed.

**Forgot admin password?**  
Contact your seller/support — they can help reset via backup or remote support.

**New PC / Windows reinstall?**  
Reinstall app → restore backup folder → validate license online.

**App update available?**  
**Settings → Software info → Check for updates** (desktop app).

---

## 20. Need help?

| Contact | Details |
|---------|---------|
| WhatsApp / Phone | ________________ *(fill before giving to customer)* |
| Remote support | AnyDesk — see [02-remote-support.md](./02-remote-support.md) |
| License / renewal | Developer contact on **About** page in the app |

**Before calling support, have ready:**

- Screenshot of the problem
- App version (**Settings → Software info**)
- Backup copy of data folder (if asked)

---

*Payilo POS — User Guide · For shop owners & cashiers · Print to PDF for handout*
