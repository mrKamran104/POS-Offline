# Customer documentation (Payilo)

**Word guides + PDF for customers.** Edit `.docx` files, export PDF, send to customer.

---

## Customer delivery

| Customer | Word guide | PDF (you export) |
|----------|------------|------------------|
| General / retail shop | [payilo-retail/Payilo-Retail-Guide.docx](./payilo-retail/Payilo-Retail-Guide.docx) | Save as PDF → send |
| Medical store | [payilo-pharmacy/Payilo-Pharmacy-Guide.docx](./payilo-pharmacy/Payilo-Pharmacy-Guide.docx) | Save as PDF → send |

**You handle:** install, license, admin login. Guides assume software is ready.

Fill in on cover before sending:
- Prepared for (shop name)
- Support WhatsApp
- Version

---

## Regenerate guides (with fresh app screenshots)

```bash
npm run docs:build          # screenshots + Word files
npm run docs:screenshots    # screenshots only (Playwright)
npm run docs:word           # Word only (uses existing screenshots)

If browser is missing: `npm run playwright:install` (or install Google Chrome — docs/video prefer system Chrome when present).
```

Screenshots: `docs/customer/assets/{retail,pharmacy}/*.png`

**Promo videos:** see [marketing/VIDEO-README.md](./marketing/VIDEO-README.md)

- Pharmacy: `npm run docs:video:short` | `:long` | `:howto`
- Retail: `npm run docs:video:retail:short` | `:long` | `:howto`
- Bare `docs:video` / `docs:video:retail` only show help (no default recording)
- Urdu: `--lang=ur` → `marketing/ur/` · Roman: `--lang=ur-roman` → `marketing/ur-roman/`

---

## Reseller-only

| File | Use |
|------|-----|
| [shared/remote-support.md](./shared/remote-support.md) | AnyDesk workflow |
| [shared/hardware-checklist.md](./shared/hardware-checklist.md) | Printer / scanner / drawer |
| [shared/license-guide.md](./shared/license-guide.md) | Check-in (activation done by you) |
| [shared/backup-restore.md](./shared/backup-restore.md) | Optional extra handout |
| [../MULTI-PC.md](../MULTI-PC.md) | Two+ PCs on shop LAN (you install) |

---

## Before delivery checklist

| Task | Done |
|------|------|
| Installed correct edition (Retail or Pharmacy) | ☐ |
| License activated | ☐ |
| Admin login noted | ☐ |
| Word guide: placeholders filled | ☐ |
| PDF exported and sent | ☐ |
| Receipt test at shop | ☐ |

Developer docs: [docs/README.md](../README.md) · [README-BACKEND.md](../../README-BACKEND.md) (API & route modules) · [DESKTOP.md](../../DESKTOP.md) · [scripts/README.md](../../scripts/README.md)
