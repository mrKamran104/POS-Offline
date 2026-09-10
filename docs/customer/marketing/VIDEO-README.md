# Payilo — Promo Video (How to Build)

Automated demo videos: app screens + English/Urdu voice-over.

| Edition | Command | Output folder |
|---------|---------|---------------|
| **Pharmacy** | `npm run docs:video` | `marketing/en/` (default) |
| **Retail** | `npm run docs:video:retail` | `marketing/en/` (default) |

Final files: `Payilo-Pharmacy-Demo.mp4` and `Payilo-Retail-Demo.mp4` inside the language folder.

| `--lang` | Output folder |
|----------|---------------|
| (default / `en`) | `docs/customer/marketing/en/` |
| `ur` | `docs/customer/marketing/ur/` |
| `ur-roman` | `docs/customer/marketing/ur-roman/` |

Shared config + this guide stay in `docs/customer/marketing/`.

---

## Quick start

**Pharmacy:**

```bash
npm run docs:video
```

**Retail:**

```bash
npm run docs:video:retail
```

**Urdu voice (either edition):**

| Flag | Narration | Voice |
|------|-----------|-------|
| (default) | English | Jenny (`en-US-JennyNeural`) |
| `--lang=ur` | Urdu script (اردو) — **recommended** | Asad (`ur-PK-AsadNeural`) |
| `--lang=ur-roman` | Roman Urdu | Asad |

```bash
npm run docs:video -- --lang=ur
npm run docs:video -- --lang=ur-roman
npm run docs:video:retail -- --lang=ur
```

Wait ~3–6 minutes (depends on enabled scenes). Microsoft Edge TTS can pause; the recorder retries (40s timeout). If it stops mid-way: `npm run docs:video -- --resume`.

Demo seed (typed on camera):

| Field | Value |
|-------|--------|
| Email | `admin@payilo.local` |
| Password | `Payilo123` |
| User ID | `1` |
| Bill PIN | `1234` |

Capture size (video + Word screenshots): **1920 × 1080**.

Each scene navigates **before** recording, then voice starts ~0.55s after the new screen is already visible.

---

## Choose which screens to include

### Config files

| Edition | Edit this file |
|---------|----------------|
| Pharmacy | `pharmacy-video.config.json` |
| Retail | `retail-video.config.json` |

Remove any scene `id` from `enabledScenes` → save → run the command again.

### Command line

List scene ids:

```bash
npm run docs:video -- --list
npm run docs:video:retail -- --list
```

Skip scenes:

```bash
npm run docs:video -- --skip=customers,suppliers,expenses
npm run docs:video:retail -- --skip=customers,suppliers
```

Only these scenes:

```bash
npm run docs:video -- --only=intro,products,pos-sale,stock-report,about
```

---

## Scene ids (same for both editions)

| id | Screen |
|----|--------|
| `intro` | Login |
| `products` | Products |
| `pos` | POS overview |
| `pos-sale` | POS — search & add item |
| `pos-save` | POS — save bill (F9) |
| `sales` | Sales history |
| `purchases` | Purchases |
| `customers` | Customers |
| `suppliers` | Suppliers |
| `stock-report` | Stock report |
| `sales-report` | Sales report |
| `invoice-setup` | Invoice Setup — Receipt + A4 Invoice |
| `settings` | Settings |
| `expenses` | Expenses |
| `about` | About / outro |

**Note:** Keep `pos-sale` before `pos-save` when both are enabled.

---

## Change narration or demo data

| What | Pharmacy | Retail |
|------|----------|--------|
| TTS voice (EN/UR) + speed | `scripts/docs/promo-voices.mjs` (shared) | same |
| Urdu script vs Roman text | `T_UR_SCRIPT` / `T_UR_ROMAN` in `*-promo-scenario.mjs` | same |
| Voice lines + screen actions | `scripts/docs/pharmacy-promo-scenario.mjs` | `scripts/docs/retail-promo-scenario.mjs` |
| Lang picker (`en` / `ur` / `ur-roman`) | `scripts/docs/promo-narration.mjs` | same |
| Live capture + cursor | `scripts/docs/promo-recorder.mjs` | same |
| Scene list | `scripts/docs/pharmacy-promo-config.mjs` | `scripts/docs/retail-promo-config.mjs` |
| Demo products & stock | `scripts/docs/docs-demo-env.mjs` (shared) | same file |
| Video engine | `scripts/docs/record-promo-video.mjs` (both) | same |

After UI changes: update scenario text if needed → re-run the video command.

Script index: [scripts/README.md](../../../scripts/README.md)

---

## Demo data notes

Uses an **isolated temp database** (not your real shop).

**Pharmacy:** ~20 medicines (pieces-per-pack + batch & expiry via purchase seed). Panadol kept for POS demo, Augmentin +5 from purchase, Disprin −1 sample sale. Mix includes low stock and one near-expiry item. POS qty is in **pieces**.

**Retail:** ~20 shop items. Basmati Rice kept for POS demo, Cooking Oil +10 from purchase, Milk −1 sample sale. Catalog in Products; stock from Purchases.

Seed is validated against the API before recording starts.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `Could not find Chrome` / browser missing | `npm run playwright:install` (or install Google Chrome) |
| Port in use | Close old backend/vite; run again |
| Wrong edition video | Use `docs:video` vs `docs:video:retail` |
| No scenes selected | Check config JSON or use `--only=...` |

Temp build folders (safe to delete, inside each language folder):

- `en/.video-build-pharmacy/`, `en/.video-build-retail/`
- `ur/.video-build-pharmacy/`, … same for `ur-roman/`

---

## Related

| Command | Purpose |
|---------|---------|
| `npm run docs:screenshots` | PNGs for Word guides (Playwright) |
| `npm run docs:word` | Rebuild `.docx` guides |
| `npm run playwright:install` | Install Chromium if Google Chrome is not available |

Word guides: [../README.md](../README.md)
