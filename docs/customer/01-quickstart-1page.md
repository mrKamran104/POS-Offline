# Payilo POS — Start in 10 minutes

**Print this page. Keep near the counter.**

---

## 1. Install

1. Install **Payilo POS** from the setup file your seller sent.
2. Open the app (desktop icon).
3. First launch pe **Initial Setup** aayega (3 steps).

---

## 2. Activate / first setup

| Step | What to enter |
|------|----------------|
| 1 | Admin name, email, password |
| 2 | Shop name, currency, timezone |
| 3 | Optional: load **demo items** (practice), or skip |

Login with the admin account you just created.  
Add cashiers later under **Shop Accounts** (max 4 cashiers + 1 admin).

---

## 3. First sale (today)

1. Open **POS**.
2. Search / scan item → add to cart.
3. Choose payment (Cash / Card / Bank / etc.).
4. Enter amount received (cash) → **Save / Pay**.
5. Print thermal receipt if printer is connected.

**Tip:** Settings → print template → paper **80mm** (or 58mm) match your printer.  
**Reprint:** POS pe last bill ke baad **Reprint** (F10) — stock dubara kam nahi hota. **Duplicate** (Ctrl+D) nayi sale ke liye lines copy karta hai.

---

## 4. Data folder (support)

Shop data lives in a local SQLite file. App band karke copy karo (USB / Drive).

| Where | Path |
|-------|------|
| Windows desktop app | `%APPDATA%\Payilo POS\` → `pos.db` |
| Dev / folder install | `backend\data\pos.db` |

**Settings** → Software info → **Data folder** opens this location (desktop).

**If support asks:** send a copy of `pos.db` + screenshot of the error (app closed when copying).

---

## Need help?

WhatsApp / phone: ________________  
Remote: AnyDesk ID ________________ (see remote-support sheet)
