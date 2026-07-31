# Remote Support — Reseller Guide

**Internal · Not for customer pack**

---

## What to tell the customer (30 sec)

> Payilo runs on your shop PC — sales work even when the internet is down.  
> If there is a problem, we fix it remotely via **AnyDesk**; if needed you send a backup of your data folder.  
> Fast fix, minimal downtime.

---

## Support flow

1. Customer: problem + screenshot
2. Customer: install **AnyDesk** / share ID
3. If needed: customer closes app, sends data folder copy
4. Fix remotely
5. Close ticket + note what changed

**Rules**

- Confirm backup before destructive changes
- Handle passwords in front of customer; do not store secrets in chat
- For “who changed prices / settings / day close?” → **Audit Log** (detail panel: Details, Changes, Items; times include seconds)
- Disconnect AnyDesk after session

---

## Backup folder (app closed)

```
%APPDATA%\Payilo Pharmacy\
  or
%APPDATA%\Payilo Retail\
```

| File | Needed? |
|------|---------|
| `pos.db` | Yes |
| `logos\` | If logo on receipts |
| `license.enc`, `device-id.json` | License issues |

Customer opens folder: **Settings → Software info → Data folder**

Full guide: [backup-restore.md](./backup-restore.md)

---

## WhatsApp blurbs

**Payilo Retail:**

```
Payilo Retail — offline billing for your shop.
Already installed on your PC — log in and start selling.
Support: AnyDesk remote fix.
Backup: copy data folder weekly (app closed).
Docs: Getting Started + Counter Card PDFs included.
```

**Payilo Pharmacy:**

```
Payilo Pharmacy — medical store billing with batch & expiry.
Already installed on your PC — log in and start selling.
Support: AnyDesk remote fix.
Backup: copy data folder weekly (app closed).
Docs: Getting Started + Counter Card PDFs included.
```

---

*Payilo · Remote Support · Reseller only*
