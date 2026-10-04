# Payilo — Medicine master (DRAP) guide

Reseller / installer notes for pharmacy medicine catalogs.  
**Do not ship these CSV files inside the desktop or web build.** Import them yourself at install time, then remove the USB/copy from the shop PC.

Source registry: [DRAP Registered Product Data](https://eapp.dra.gov.pk/WebProductIndex.php)  
Scraper: `scripts/data/scrape-drap-products.mjs`

---

## Files

| File | Use when | Approx size |
|------|----------|-------------|
| `payilo-drap-human.csv` | Medical store / human medicines only | ~155k rows |
| `payilo-drap-veterinary.csv` | Veterinary only | ~39k rows |
| `payilo-drap-import.csv` | Shop deals in **both** human + vet | ~194k rows |

Working scrape data (large, resumable, gitignored):

- `drap/reg-ids.json` — registration IDs  
- `drap/details.ndjson` — product details  

---

## Which CSV to import

| Customer says | Import this file |
|---------------|------------------|
| Only human / medical store | `payilo-drap-human.csv` |
| Only veterinary | `payilo-drap-veterinary.csv` |
| Both human and vet | `payilo-drap-import.csv` |

**Rule:** import **one** of these into a shop (human **or** vet **or** full — not multiple overlapping DRAP files into the same DB).

---

## Install at a shop

1. Install Payilo Pharmacy edition and activate license.  
2. Sign in as admin.  
3. **Products → Import**.  
4. Choose the correct CSV (human / vet / all).  
5. Prefer import mode **Upsert** (updates by SKU, adds new SKUs).  
6. After import succeeds, **delete/remove the CSV** from the shop PC (keep masters only on your machine).  
7. Stock still comes from **Purchases** / Stock Adjust (batch + expiry) — catalog import does not add stock.

### Privacy

- Do **not** email or WhatsApp the CSV to the customer.  
- Do **not** leave the CSV on their desktop.  
- Offline DB can still be read by someone with PC access — goal is “not easy to copy,” not cryptographic lock.

Desktop builds already exclude `data/` from the installer (`!data/**` in electron-builder).

---

## Keep Mac awake (macOS) while scraping

In Terminal, either:

```bash
cd ~/Desktop/Projects/POS-Offline
caffeinate -dims node scripts/data/scrape-drap-products.mjs --phase=details
```

Or run `caffeinate -dims` in one window and the scrape in another.  
Use power adapter when possible.

---

## Refresh when DRAP adds new medicines

Run **one phase at a time**. Wait until each finishes before the next.

```bash
cd ~/Desktop/Projects/POS-Offline

# 1) Refresh registration IDs (adds new brands)
node scripts/data/scrape-drap-products.mjs --phase=ids

# 2) Download details only for missing IDs (resumes if interrupted)
node scripts/data/scrape-drap-products.mjs --phase=details

# 3) Rebuild full Payilo CSV
node scripts/data/scrape-drap-products.mjs --phase=csv
```

Then rebuild human / veterinary splits (see below).

### Time

- Full first-time **details** run: roughly **4–12 hours** (network dependent).  
- Later refreshes: much shorter (only new/missing IDs).  
- **csv** phase: a few minutes.

### Laptop sleep / close

- Sleep or power-off **stops** the running command.  
- Re-run the **same** `--phase=details` command — it **resumes** from `drap/details.ndjson` (already-saved regs are skipped).  
- You do **not** start from zero if progress files are intact.

### Duplicates inside CSV phase?

`--phase=csv` rebuilds `payilo-drap-import.csv` from scratch and skips duplicate **names** within that file. Safe to run many times.

Why more CSV rows than registration IDs?  
Each pack size (e.g. 10's, 30's) becomes its own import row.

---

## Split human vs veterinary after a refresh

After `--phase=csv`, Category column is `Human` or `Veterinary`.

**Option A — Excel:** open `payilo-drap-import.csv` → filter Category → save as human / veterinary files.

**Option B — Terminal (Node one-liner from project root):**

```bash
node --input-type=module <<'EOF'
import fs from 'node:fs';

const SRC = 'data/medicine-master/payilo-drap-import.csv';

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (q) {
      if (ch === '"' && next === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || (ch === '\r' && next === '\n')) {
      if (ch === '\r') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else if (ch === '\r') {
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => String(c).trim())) rows.push(row);
  return rows;
}

function esc(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function write(path, header, body) {
  const lines = [header.map(esc).join(',')];
  for (const r of body) lines.push(r.map(esc).join(','));
  fs.writeFileSync(path, '\uFEFF' + lines.join('\n') + '\n');
}

const grid = parseCsv(fs.readFileSync(SRC, 'utf8').replace(/^\uFEFF/, ''));
const header = grid[0];
const catIdx = header.findIndex((h) => String(h).trim().toLowerCase() === 'category');
const human = [], vet = [];
for (let i = 1; i < grid.length; i++) {
  const cat = String(grid[i][catIdx] ?? '').trim().toLowerCase();
  if (cat === 'human') human.push(grid[i]);
  else if (cat === 'veterinary') vet.push(grid[i]);
}
write('data/medicine-master/payilo-drap-human.csv', header, human);
write('data/medicine-master/payilo-drap-veterinary.csv', header, vet);
console.log({ human: human.length, veterinary: vet.length });
EOF
```

---

## Shop update after you refresh masters

1. Take the new human / vet / all CSV to the shop (on your USB).  
2. Products → Import → **Upsert**.  
3. Remove the CSV from the shop PC again.

Blank price cells on import generally leave existing prices alone (see import behaviour in app); still spot-check a few items after update.

---

## Optional scrape flags

```bash
node scripts/data/scrape-drap-products.mjs --phase=details --limit=500
node scripts/data/scrape-drap-products.mjs --phase=details --concurrency=4 --delay=80
```

---

## Disclaimer

DRAP public data is for reference; their site carries its own disclaimer.  
Pack sizes / names follow registry text; trade/MRP in these CSVs are often blank — shops set prices via purchase or product edit.  
This is not an official DRAP bulk download API; the scraper uses their public search endpoints and may break if DRAP changes the site.
