# Payilo POS — Start in 10 minutes

**Print this page. Keep near the counter.**

---

## 1. Install

1. Install **Payilo POS** from the setup file your seller sent.
2. Open the app (desktop icon).
3. On first launch you will see **Initial Setup** (**2 steps**).
4. On the desktop app you must **activate your license** (key from seller) — **Settings → License** or the license screen.

---

## 2. First setup

| Step | What to enter |
|------|----------------|
| 1 | Admin name, email, password |
| 2 | Shop name, phone (optional), **shop type** (General retail or Pharmacy) |

Log in with the admin account you just created.

Add cashiers later under **Users** (max **4 cashiers + 1 admin**).

**Pharmacy shop:** batch/expiry stock is enabled by default; POS uses **Strip / Tab** sale units.

---

## 3. First sale (today)

1. Add items under **Products** (or use the CSV **Import** tab).
2. Open **POS**.
3. Search / scan item → add to cart.
4. Choose payment (Cash / Card / Bank / JazzCash / EasyPaisa / Credit / etc.).
5. For cash, enter amount received → **Save Bill (F9)** → confirm.

**Print:** **Settings → Invoice Setup** (or sidebar link) → set paper to **80mm** or **58mm** to match your printer.

**Shortcuts:** **Reprint** last bill (F10) — stock is not reduced again. **Duplicate** lines (Ctrl+D) copies lines into a new sale.

---

## 4. Backup (important)

Shop data is stored in a local file on the PC. **Close the app** before copying (USB / Drive).

| Where | Path |
|-------|------|
| Windows desktop app | `%APPDATA%\Payilo POS\` |
| Dev / folder install | `backend\data\` |

**Minimum:** `pos.db`  
**Best:** entire `Payilo POS` folder (includes logo and license files)

**Settings → Software info → Data folder** opens this location (desktop).

Details: [04-backup-restore.md](./04-backup-restore.md)

---

## Need help?

WhatsApp / phone: ________________  
Remote: AnyDesk ID ________________ (see [02-remote-support.md](./02-remote-support.md))  
License / renewal: developer contact on the **About** page
