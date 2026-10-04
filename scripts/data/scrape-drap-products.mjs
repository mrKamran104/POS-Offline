/**
 * Scrape DRAP public registry (eapp.dra.gov.pk) into Payilo import CSV.
 *
 * Phases:
 *   1) Collect brand registration IDs via productView.php autocomplete
 *   2) Fetch product HTML details per reg no
 *   3) Write Payilo-format CSV
 *
 * Progress is saved under data/medicine-master/drap/ so runs can resume.
 *
 * Usage:
 *   node scripts/data/scrape-drap-products.mjs
 *   node scripts/data/scrape-drap-products.mjs --phase=ids
 *   node scripts/data/scrape-drap-products.mjs --phase=details
 *   node scripts/data/scrape-drap-products.mjs --phase=csv
 *   node scripts/data/scrape-drap-products.mjs --limit=500
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchDocsBrowser } from '../docs/playwright-browser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = path.join(ROOT, 'data/medicine-master/drap');
const IDS_FILE = path.join(OUT_DIR, 'reg-ids.json');
const DETAILS_FILE = path.join(OUT_DIR, 'details.ndjson');
const CSV_FILE = path.join(ROOT, 'data/medicine-master/payilo-drap-import.csv');
const BASE = 'https://eapp.dra.gov.pk';

const HEADERS = [
  'Name',
  'Generic Name',
  'Manufacturer',
  'Pack Size',
  'Pieces per Pack',
  'Unit',
  'SKU',
  'Barcode',
  'Barcode Alt',
  'Category',
  'Location',
  'Trade Price',
  'Retail / MRP',
  'Wholesale',
  'Reorder Level',
];

function arg(name, fallback = null) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const PHASE = arg('phase', 'all'); // ids | details | csv | all
const LIMIT = Number(arg('limit', '0')) || 0;
const DETAIL_CONCURRENCY = Math.max(1, Number(arg('concurrency', '4')) || 4);
const DETAIL_DELAY_MS = Math.max(0, Number(arg('delay', '80')) || 80);

fs.mkdirSync(OUT_DIR, { recursive: true });

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function escapeCsv(value) {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function unitsPerPack(packSize) {
  const m = String(packSize || '').match(/(\d+)\s*'?s\b/i);
  return m ? Number(m[1]) : '';
}

function unitFor(dosageForm, packSize) {
  const f = String(dosageForm || '').toLowerCase();
  const p = String(packSize || '').toLowerCase();
  if (f.includes('syrup') || f.includes('suspension') || f.includes('drop') || f.includes('liquid'))
    return 'Bottle';
  if (f.includes('cream') || f.includes('ointment') || f.includes('gel')) return 'Tube';
  if (f.includes('injection') || f.includes('infusion') || f.includes('vial')) return 'Vial';
  if (f.includes('inhaler') || f.includes('spray')) return 'Inhaler';
  if (p.includes("'s") || f.includes('tablet') || f.includes('capsule') || f.includes('dragee'))
    return 'Pack';
  return 'Pcs';
}

function parseLabel(html) {
  const fields = {};
  const re =
    /<span class="d-block text-muted small fw-medium">([^<]+)<\/span>\s*<span class="fw-semibold">([\s\S]*?)<\/span>/gi;
  let m;
  while ((m = re.exec(html))) {
    const key = m[1].replace(/\s+/g, ' ').trim();
    let val = m[2]
      .replace(/<br\s*\/?>/gi, ' | ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    fields[key] = val;
  }
  return fields;
}

function compositionToGeneric(composition, labelClaim) {
  const raw = composition || labelClaim || '';
  return raw
    .split('|')
    .map((p) => p.replace(/\.{2,}.*/g, '').replace(/\d+(\.\d+)?\s*mg.*/i, '').trim())
    .filter(Boolean)
    .join(' + ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function packSizesFromField(packField) {
  if (!packField) return [{ pack: "1's", barcode: '' }];
  const parts = packField.split(',').map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const part of parts) {
    const packMatch = part.match(/^([^-(]+)/);
    const gtinMatch = part.match(/GTIN\s*:\s*([0-9]+)/i);
    const pack = (packMatch ? packMatch[1] : part).trim();
    if (!pack) continue;
    out.push({ pack, barcode: gtinMatch ? gtinMatch[1] : '' });
  }
  return out.length ? out : [{ pack: "1's", barcode: '' }];
}

async function collectIds(page) {
  console.log('Phase ids: collecting registration IDs…');
  const existing = fs.existsSync(IDS_FILE)
    ? JSON.parse(fs.readFileSync(IDS_FILE, 'utf8'))
    : { ids: {}, updatedAt: null };
  const map = { ...(existing.ids || {}) };

  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('');
  for (const L of letters) {
    const data = await page.evaluate(async (term) => {
      return await new Promise((resolve, reject) => {
        // eslint-disable-next-line no-undef
        $.ajax({
          url: 'productView.php',
          dataType: 'json',
          data: { search: term, _type: 'brand name' },
          success: resolve,
          error: (_x, s, e) => reject(new Error(`${term}: ${s} ${e}`)),
        });
      });
    }, L);

    let added = 0;
    for (const r of data.results || []) {
      if (!r?.id || !r?.text) continue;
      if (!/^[0-9]{4,8}(-[A-Za-z0-9]+)?$/.test(String(r.id).trim())) continue;
      if (!map[r.id]) {
        map[r.id] = r.text;
        added += 1;
      }
    }
    console.log(`  [${L}] raw=${(data.results || []).length} +${added} total=${Object.keys(map).length}`);
    await sleep(120);
  }

  const payload = { ids: map, updatedAt: new Date().toISOString(), count: Object.keys(map).length };
  fs.writeFileSync(IDS_FILE, JSON.stringify(payload, null, 2));
  console.log(`Saved ${payload.count} IDs → ${IDS_FILE}`);
  return payload;
}

function loadDoneRegs() {
  const done = new Set();
  if (!fs.existsSync(DETAILS_FILE)) return done;
  const lines = fs.readFileSync(DETAILS_FILE, 'utf8').split('\n').filter(Boolean);
  for (const line of lines) {
    try {
      const row = JSON.parse(line);
      if (row?.regNo) done.add(row.regNo);
    } catch {
      /* skip */
    }
  }
  return done;
}

async function fetchDetails(page) {
  if (!fs.existsSync(IDS_FILE)) throw new Error(`Missing ${IDS_FILE} — run --phase=ids first`);
  const { ids } = JSON.parse(fs.readFileSync(IDS_FILE, 'utf8'));
  let regs = Object.keys(ids).sort();
  if (LIMIT > 0) regs = regs.slice(0, LIMIT);

  const done = loadDoneRegs();
  const pending = regs.filter((r) => !done.has(r));
  console.log(`Phase details: ${pending.length} pending / ${regs.length} selected (${done.size} already saved)`);

  const out = fs.createWriteStream(DETAILS_FILE, { flags: 'a' });

  for (let i = 0; i < pending.length; i += DETAIL_CONCURRENCY) {
    const batch = pending.slice(i, i + DETAIL_CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (regNo) => {
        try {
          const html = await page.evaluate(async (webRegNo) => {
            return await new Promise((resolve, reject) => {
              // eslint-disable-next-line no-undef
              $.post('productView.php', { webRegNo }, resolve).fail((_x, s, e) =>
                reject(new Error(`${s} ${e}`))
              );
            });
          }, regNo);
          if (!String(html).includes('Product Name')) {
            return { regNo, ok: false, error: 'No Data Found' };
          }
          const fields = parseLabel(String(html));
          return {
            regNo,
            ok: true,
            brandName: fields['Product Name'] || ids[regNo] || '',
            company: fields['Company Name'] || '',
            dosageForm: fields['Dosage Form'] || '',
            composition: fields['Composition'] || '',
            labelClaim: fields['Label Claim'] || '',
            packSizes: fields['Pack Size(s)'] || '',
            usedFor: fields['Used For'] || '',
            route: fields['Route of Admin'] || '',
            registrationDate: fields['Registration Date'] || '',
            status: fields['Registration Status'] || '',
          };
        } catch (e) {
          return { regNo, ok: false, error: String(e.message || e) };
        }
      })
    );

    for (const row of results) {
      out.write(`${JSON.stringify(row)}\n`);
    }
    const okN = results.filter((r) => r.ok).length;
    console.log(
      `  details ${Math.min(i + DETAIL_CONCURRENCY, pending.length)}/${pending.length} (+${okN} ok)`
    );
    if (DETAIL_DELAY_MS) await sleep(DETAIL_DELAY_MS);
  }

  out.end();
  console.log(`Appended details → ${DETAILS_FILE}`);
}

function buildCsv() {
  if (!fs.existsSync(DETAILS_FILE)) throw new Error(`Missing ${DETAILS_FILE}`);
  console.log('Phase csv: building Payilo import…');
  const lines = fs.readFileSync(DETAILS_FILE, 'utf8').split('\n').filter(Boolean);
  const seenName = new Set();
  const rows = [];
  let seq = 1;

  for (const line of lines) {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (!obj?.ok || !obj.brandName) continue;
    const generic = compositionToGeneric(obj.composition, obj.labelClaim);
    const packs = packSizesFromField(obj.packSizes);
    for (const { pack, barcode } of packs) {
      const name = `${obj.brandName} ${pack}`.replace(/\s+/g, ' ').trim();
      const key = name.toLowerCase();
      if (seenName.has(key)) continue;
      seenName.add(key);
      rows.push({
        name,
        genericName: generic,
        company: obj.company || '',
        packSize: pack,
        unitsPerPack: unitsPerPack(pack),
        unit: unitFor(obj.dosageForm, pack),
        sku: `DRAP${String(seq).padStart(6, '0')}`,
        barcode: barcode || '',
        barcodeAlt: obj.regNo || '',
        category: obj.usedFor || 'Medicines',
        location: '',
        costPrice: '',
        sellingPrice: '',
        wholesalePrice: '',
        reorderLevel: 10,
      });
      seq += 1;
    }
  }

  const csv = [
    HEADERS.map(escapeCsv).join(','),
    ...rows.map((r) =>
      [
        r.name,
        r.genericName,
        r.company,
        r.packSize,
        r.unitsPerPack,
        r.unit,
        r.sku,
        r.barcode,
        r.barcodeAlt,
        r.category,
        r.location,
        r.costPrice,
        r.sellingPrice,
        r.wholesalePrice,
        r.reorderLevel,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ].join('\n');

  fs.writeFileSync(CSV_FILE, `\uFEFF${csv}\n`, 'utf8');
  console.log(`Wrote ${rows.length} unique rows → ${CSV_FILE}`);
}

async function main() {
  if (PHASE === 'csv') {
    buildCsv();
    return;
  }

  const { browser, page } = await launchDocsBrowser({ headless: true });
  page.setDefaultTimeout(120_000);
  await page.goto(`${BASE}/WebProductIndex.php`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.$ === 'function', null, { timeout: 60_000 });

  if (PHASE === 'ids' || PHASE === 'all') {
    await collectIds(page);
  }
  if (PHASE === 'details' || PHASE === 'all') {
    await fetchDetails(page);
  }

  await browser.close();

  if (PHASE === 'all' || PHASE === 'csv') {
    buildCsv();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
