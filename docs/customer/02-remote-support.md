# Remote support story — Payilo POS

**Audience:** sales pitch + your support process. Send the customer a short version on WhatsApp.

---

## What to tell the customer (30 sec)

> Payilo runs on the shop PC — sales work even when the internet is down.  
> If there is a problem, no need to visit the shop: we view the screen via **AnyDesk**; if needed you send a backup copy of the data folder.  
> Fast fix, minimal downtime.

---

## Support flow (your team)

1. Customer: problem + screenshot  
2. Customer: install **AnyDesk** / share ID  
3. If needed: customer closes the app and sends a copy of the data folder (see below)  
4. You: fix remotely  
5. Close ticket + short note “what we changed”

**Rules**

- Confirm the customer has a backup before any destructive change  
- Handle password / license key in front of the customer; do not store secrets in chat  
- Disconnect AnyDesk after the session

---

## What to copy when sending a backup

The app must be **closed**. Folder:

```
%APPDATA%\Payilo POS\
```

| File | Needed? |
|------|---------|
| `pos.db` | Yes — all shop data |
| `logos\` | If the shop logo appears on receipts |
| `license.enc`, `device-id.json` | If debugging a license issue |
| `pos.db.backup-pre-v*` | If there is a DB problem after an update |

To open the folder for the customer: **Settings → Software info → Data folder** (desktop app).

Full guide: [04-backup-restore.md](./04-backup-restore.md)

---

## Why this helps sales

| Benefit | Meaning |
|---------|---------|
| Support cost ↓ | Fewer on-site visits |
| Close rate ↑ | Buyer feels they will not get stuck |
| Trust | Offline + remote support = serious product |

---

## Short WhatsApp blurb (copy-paste)

```
Payilo POS — offline shop software (retail + pharmacy).
Install → setup → first sale the same day.
Support: AnyDesk — remote fix, shop visits are rare.
Backup: copy pos.db (with the app closed).
Hardware: USB 80mm thermal, barcode scanner, cash drawer.
We can send quick start + backup PDFs.
```
