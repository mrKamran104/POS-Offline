# Payilo — Promo Video (How to Build)

Automated demo videos: app screens + English/Urdu voice-over.

**Always pick a length** — there is no bare default `docs:video` that silently builds a long tour.

| Edition | Command | Output (default lang folder) |
|---------|---------|------------------------------|
| **Pharmacy short** | `npm run docs:video:short` | `Payilo-Pharmacy-Short.mp4` |
| **Pharmacy long** | `npm run docs:video:long` | `Payilo-Pharmacy-Long.mp4` |
| **Pharmacy how-to** | `npm run docs:video:howto` | `Payilo-Pharmacy-HowTo.mp4` |
| **Retail short** | `npm run docs:video:retail:short` | `Payilo-Retail-Short.mp4` |
| **Retail long** | `npm run docs:video:retail:long` | `Payilo-Retail-Long.mp4` |
| **Retail how-to** | `npm run docs:video:retail:howto` | `Payilo-Retail-HowTo.mp4` |

`npm run docs:video` / `docs:video:retail` only print this help (they do not record).

Final files live under `docs/customer/marketing/{en|ur|ur-roman}/`.

| `--lang` | Output folder |
|----------|---------------|
| (default / `en`) | `docs/customer/marketing/en/` |
| `ur` | `docs/customer/marketing/ur/` |
| `ur-roman` | `docs/customer/marketing/ur-roman/` |

---

## Which video should I build?

| Preset | Length (approx) | Best for |
|--------|-----------------|----------|
| **short** | ~1 min | WhatsApp / ads |
| **long** | ~4–6 min | Full product tour |
| **howto** | ~8–15 min | Training (add item, purchase, adjust, reprint, filters) |

---

## Quick start

```bash
npm run docs:video:short
npm run docs:video:long
npm run docs:video:howto

npm run docs:video:retail:short
npm run docs:video:retail:long
npm run docs:video:retail:howto
```

**Urdu:**

```bash
npm run docs:video:long -- --lang=ur
npm run docs:video:howto -- --lang=ur
npm run docs:video:retail:short -- --lang=ur-roman
```

Wait several minutes (how-to is longest). Edge TTS can pause; the recorder retries. If it stops mid-way: add `--resume` to the same command.

Demo seed (typed on camera):

| Field | Value |
|-------|--------|
| Email | `admin@payilo.local` |
| Password | `Payilo123` |
| User ID | `1` |
| Bill PIN | `1234` |

Capture size: **1920 × 1080**.

---

## Config files

Scenes run **only** from the preset’s `enabledScenes` (or `--only=`). Whatever you write, in that order, is what records.

| Preset | Pharmacy | Retail |
|--------|----------|--------|
| Short | `pharmacy-video-short.config.json` | `retail-video-short.config.json` |
| Long | `pharmacy-video-long.config.json` | `retail-video-long.config.json` |
| How-to | `pharmacy-video-howto.config.json` | `retail-video-howto.config.json` |

```json
{
  "outputFile": "Payilo-Pharmacy-HowTo.mp4",
  "enabledScenes": ["intro", "products-add", "..."]
}
```

### Extra flags

```bash
npm run docs:video:long -- --list
npm run docs:video:retail:long -- --list
npm run docs:video:long -- --skip=customers,suppliers,expenses
npm run docs:video:short -- --only=intro,pos-sale,sales-reprint,about
```

---

## Scene ids (both editions)

| id | Screen / action |
|----|-----------------|
| `intro` | Login |
| `products` | Products catalog overview |
| `products-add` | Fill + save catalog item (**how-to**) |
| `purchases` | Purchases overview |
| `purchases-add` | New Purchase dialog + add line (**how-to**) |
| `stock-adjust` | Stock Adjust (**how-to**) |
| `pos` | POS overview |
| `pos-sale` | Search & add item |
| `pos-save` | F9 + cashier PIN |
| `sales` | Sales list overview |
| `sales-open` | Open bill detail |
| `sales-reprint` | Thermal **Receipt** preview |
| `customers` | Customers |
| `suppliers` | Suppliers |
| `stock-report` | Stock report |
| `stock-report-filter` | Filters (Pharmacy: Short / Expiring; Retail: Short / Out of stock) |
| `sales-report` | Sales report |
| `sales-report-filter` | Period + Item History |
| `invoice-setup` | Optional |
| `settings` | Settings |
| `expenses` | Expenses |
| `about` | Outro |

**Demo search:** Pharmacy POS = **Panadol**; Retail POS = **Rice**.

---

## Change narration or demo data

| What | Pharmacy | Retail |
|------|----------|--------|
| Voice lines + actions | `scripts/docs/pharmacy-promo-scenario.mjs` | `scripts/docs/retail-promo-scenario.mjs` |
| Scene catalog | `scripts/docs/pharmacy-promo-config.mjs` | `scripts/docs/retail-promo-config.mjs` |
| Shared helpers | `scripts/docs/promo-scenario-utils.mjs` | same |
| TTS | `scripts/docs/promo-voices.mjs` | same |
| Demo seed | `scripts/docs/docs-demo-env.mjs` | same |
| Recorder | `scripts/docs/record-promo-video.mjs` | same |

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Help text / no recording | You ran bare `docs:video` — use `:short` / `:long` / `:howto` |
| Missing preset | Pass `--preset=short\|long\|howto` |
| Port in use | Close old backend/vite |
| How-to form fails | Update helpers in `promo-scenario-utils.mjs` |

Temp folders: `en/.video-build-pharmacy/`, `en/.video-build-retail/` (and under `ur/` / `ur-roman/`).

Word guides: [../README.md](../README.md)
