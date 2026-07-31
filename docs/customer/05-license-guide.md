# License guide — Payilo POS (desktop)

**Audience:** shop owner / buyer. **Web browser dev** (`npm run dev`) has **no license check** — this guide is for the **installed desktop app** only.

---

## First-time activation

1. Get a **license key** from your seller or developer  
2. Open the app — lock screen or **Settings → License**  
3. Enter device label (optional) + license key → **Activate license**  
4. Internet is required for first activation / validation  
5. After success, offline sales work until the check-in due date

---

## Offline use & check-in

| Term | Meaning |
|------|---------|
| **Active** | License is valid — POS is running |
| **Check-in** | Periodic online verification (app shows “X days to check-in”) |
| **Validation required** | Check-in is overdue — run **Validate online** |

- After activation, sales can continue **with the internet off** until check-in is due  
- A warning appears in the last **7 days** (**Settings → License**)  
- When check-in is overdue, the app **locks** — sales stop until online validation succeeds (if the license is still active on the server)

**Important:** Connecting to the internet does **not** renew an expired plan. Contact the developer for **renewal** — see the **About** page.

---

## If the app is locked

1. Connect to the internet  
2. **Settings → License** or the license page → **Validate online**  
3. If still locked / “Contact developer” — renewal or key issue; contact the developer  
4. If the PC clock is wrong (date changed), set the correct date/time and validate again

---

## New PC / Windows reinstall

| Scenario | Action |
|----------|--------|
| Same PC, full restore (`pos.db` + `license.enc` + `device-id.json`) | Usually **Validate online** is enough |
| New PC | New activation / device slot from developer — activate with a new key |
| Restore `pos.db` only, no license files | Data returns — license must be activated again |

Backup detail: [04-backup-restore.md](./04-backup-restore.md)

---

## Where to find it in the app

| Location | What you get |
|----------|--------------|
| **Settings → License** | Status, check-in date, validate button |
| **Settings → Software info** | App version, DB version, data folder, updates |
| License page (`/license`) | Full activate / re-enter key screen |

---

## Reseller / support notes

- Do not store license keys long-term in customer chat  
- Block / renew happens on the server — online apps re-check about every **15 minutes** (also on focus/resume). For an immediate refresh, have the customer try **Validate online** first  
- The app shows only a **masked** license key. Full keys are not revealed in the UI — issue or re-send keys from your admin portal / chat if the customer needs one  

- Dev builds may use `LICENSE_SKIP` — give customers the packaged **`.exe`**, not the dev folder

Technical (developers): [DESKTOP.md](../../DESKTOP.md)

---

## Customer FAQ (short)

**Q: No internet — can I still sell?**  
A: Yes, as long as check-in is not due and the license is active.

**Q: Warning “1 day left” — what does it mean?**  
A: Check-in is due tomorrow. Go online and run **Validate online** if the license is still active.

**Q: How do I renew?**  
A: Through your developer / seller — the app does not extend plans on its own.

**Q: Same key on a second branch?**  
A: Depends on your plan’s device limit — confirm with your seller.
