/**
 * Bulk product import from CSV rows (Item Master — catalog only).
 * Stock / batch / expiry are not set here — use Purchases or Stock Adjust.
 *
 * Parsing (pure, no DB) stays synchronous. The actual row-by-row upsert
 * (`importProductsFromRows`) is async and runs entirely through a
 * `stockService` `ops` object bound to a single Prisma interactive
 * transaction — Prisma only in this file.
 */
import { resolveUnitsPerPack } from '../looseStock.js';
import { queryRaw, executeRaw } from '../utils/rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

const HEADER_ALIASES = {
  name: ['name', 'item name', 'product name', 'medicine'],
  sku: ['sku', 'item code', 'code', 'itemcode'],
  barcode: ['barcode', 'bar code'],
  barcodeAlt: ['barcode alt', 'barcodealt', 'alt barcode'],
  genericName: ['generic', 'generic name', 'genericname', 'salt'],
  company: ['company', 'manufacturer', 'mfg', 'brand company', 'brand'],
  packSize: ['pack', 'pack size', 'packsize', 'packing'],
  unit: ['unit', 'uom'],
  category: ['category', 'cat'],
  location: ['location', 'shelf', 'rack', 'bin', 'shelf location', 'rack location'],
  costPrice: ['cost', 'cost price', 'trade', 'trade price', 'purchase price'],
  sellingPrice: [
    'price',
    'retail',
    'mrp',
    'selling',
    'selling price',
    'retail price',
    'retail / mrp',
    'retail/mrp',
  ],
  wholesalePrice: ['wholesale', 'wholesale price', 'ws'],
  unitsPerPack: [
    'units per pack',
    'unitsperpack',
    'tabs per strip',
    'tablets per strip',
    'tablets per strip *',
    'pack qty',
    'pieces per pack',
  ],
  reorderLevel: ['reorder', 'reorder level'],
};

function normalizeHeader(h) {
  return String(h || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/** Decode common HTML entities from scraped catalogs (e.g. DRAP). */
function decodeHtmlEntities(value) {
  return String(value || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    });
}

/** Drop junk barcodes that collide across thousands of rows (0, 00, …). */
function sanitizeBarcode(raw) {
  const code = String(raw || '').trim();
  if (!code) return '';
  if (/^0+$/.test(code)) return '';
  return code;
}

async function takeUniqueBarcode(client, barcode, excludeId) {
  const code = sanitizeBarcode(barcode);
  if (!code) return '';
  try {
    await assertBarcodeUnique(client, code, excludeId);
    return code;
  } catch {
    return '';
  }
}

function mapHeaders(headers) {
  const map = {};
  for (let i = 0; i < headers.length; i++) {
    const norm = normalizeHeader(headers[i]);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(norm)) {
        if (map[field] == null) map[field] = i;
        break;
      }
    }
  }
  return map;
}

/** Minimal RFC4180-style CSV parser. */
export function parseCsvText(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => String(c).trim() !== '')) rows.push(row);
  return rows;
}

function pickCell(cells, idx) {
  if (idx == null || idx < 0) return '';
  return String(cells[idx] ?? '').trim();
}

/** null = column missing or blank (leave unchanged on upsert). */
function parseOptionalNumber(raw) {
  const s = String(raw ?? '')
    .trim()
    .replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function isStripLikeUnit(unit) {
  const u = String(unit || '').toLowerCase();
  return u === 'strip' || u === 'tablet' || u === 'loose';
}

/** Parse tablet pack labels only (10's / 10s / 10) — never 100ml. */
function parseTabletPackLabel(packSize) {
  const s = String(packSize || '').trim();
  const m = s.match(/^(\d+)\s*'?s?\s*$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 1 ? Math.floor(n) : 0;
}

function resolveImportPack(row) {
  if (row.unitsPerPack != null && row.unitsPerPack > 1) {
    return Math.floor(row.unitsPerPack);
  }
  if (isStripLikeUnit(row.unit)) {
    return parseTabletPackLabel(row.packSize);
  }
  return 0;
}

export function rowsFromCsvText(text) {
  const grid = parseCsvText(text.replace(/^\uFEFF/, ''));
  if (!grid.length) return { headers: [], rows: [] };
  const headers = grid[0];
  const colMap = mapHeaders(headers);
  const has = (field) => colMap[field] != null;
  const rows = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r];
    if (!cells.some((c) => String(c).trim())) continue;
    const costRaw = pickCell(cells, colMap.costPrice);
    const sellRaw = pickCell(cells, colMap.sellingPrice);
    const wholeRaw = pickCell(cells, colMap.wholesalePrice);
    const packRaw = pickCell(cells, colMap.unitsPerPack);
    rows.push({
      rowNum: r + 1,
      name: decodeHtmlEntities(pickCell(cells, colMap.name)),
      sku: pickCell(cells, colMap.sku),
      barcode: sanitizeBarcode(pickCell(cells, colMap.barcode)),
      barcodeAlt: sanitizeBarcode(pickCell(cells, colMap.barcodeAlt)),
      genericName: decodeHtmlEntities(pickCell(cells, colMap.genericName)),
      company: decodeHtmlEntities(pickCell(cells, colMap.company)),
      packSize: decodeHtmlEntities(pickCell(cells, colMap.packSize)),
      // Raw cell value only (blank stays blank) — callers decide the 'Pcs' default
      // at point of use so a blank cell on an upsert can be told apart from "Pcs".
      unit: pickCell(cells, colMap.unit),
      category: decodeHtmlEntities(pickCell(cells, colMap.category)),
      location: pickCell(cells, colMap.location),
      costPrice: has('costPrice') ? parseOptionalNumber(costRaw) : null,
      sellingPrice: has('sellingPrice') ? parseOptionalNumber(sellRaw) : null,
      wholesalePrice: has('wholesalePrice') ? parseOptionalNumber(wholeRaw) : null,
      unitsPerPack: has('unitsPerPack') ? parseOptionalNumber(packRaw) : null,
      reorderLevel: has('reorderLevel') ? parseOptionalNumber(pickCell(cells, colMap.reorderLevel)) : null,
    });
  }
  return { headers, rows };
}

async function nextImportSku(client, rowNum) {
  const base = `MED-${String(rowNum).padStart(4, '0')}`;
  let sku = base;
  let n = 1;
  while (await client.products.findUnique({ where: { sku }, select: { id: true } })) {
    sku = `${base}-${n}`;
    n++;
  }
  return sku;
}

async function assertBarcodeUnique(client, barcode, excludeId) {
  const code = String(barcode || '').trim();
  if (!code) return;
  const rows = excludeId
    ? await queryRaw(
        client,
        `SELECT id, sku FROM products WHERE (barcode = ? OR barcode_alt = ?) AND id != ? LIMIT 1`,
        code,
        code,
        excludeId
      )
    : await queryRaw(
        client,
        `SELECT id, sku FROM products WHERE barcode = ? OR barcode_alt = ? LIMIT 1`,
        code,
        code
      );
  const row = rows?.[0];
  if (row) {
    throw new Error(`Barcode "${code}" already used by ${row.sku}`);
  }
}

/**
 * Upsert every parsed CSV row through `ops` (catalog fields only).
 * Per-row failures are caught and pushed to `result.errors`.
 */
export async function importProductsFromRows(ops, parsedRows, { mode = 'upsert', uuidv4, defaultReorder, canViewCost = true }) {
  const client = ops.client;
  const batchMode = await ops.isBatchInventoryEnabled();
  const result = { created: 0, updated: 0, skipped: 0, errors: [] };
  const allowCost = canViewCost !== false;

  for (const row of parsedRows) {
    await executeRaw(client, 'SAVEPOINT import_row');
    try {
      if (!row.name) {
        result.errors.push({ rowNum: row.rowNum, message: 'Name is required' });
        continue;
      }
      if (
        (allowCost && row.costPrice != null && row.costPrice < 0) ||
        (row.sellingPrice != null && row.sellingPrice < 0) ||
        (allowCost && row.wholesalePrice != null && row.wholesalePrice < 0)
      ) {
        result.errors.push({
          rowNum: row.rowNum,
          message: 'Cost / selling / wholesale price cannot be negative',
        });
        continue;
      }

      let sku = String(row.sku || '').trim().toUpperCase();
      if (!sku) sku = await nextImportSku(client, row.rowNum);
      else sku = sku.toUpperCase();

      const existing = await client.products.findUnique({ where: { sku } });
      const reorderLevel =
        row.reorderLevel != null
          ? Math.max(0, Math.floor(row.reorderLevel))
          : existing
            ? Number(existing.reorder_level) || 0
            : defaultReorder;

      if (existing) {
        if (mode === 'create') {
          result.skipped++;
          continue;
        }

        const mergeText = (next, prev) => {
          const trimmed = String(next ?? '').trim();
          return trimmed || prev || '';
        };
        const unit = mergeText(row.unit, existing.unit) || 'Pcs';
        let unitsPerPack = resolveImportPack({ ...row, unit });
        if (!row.unit && row.unitsPerPack == null) {
          unitsPerPack = Number(existing.units_per_pack) || resolveUnitsPerPack(existing) || 0;
        }
        if (isStripLikeUnit(unit) && unitsPerPack < 2) {
          result.errors.push({
            rowNum: row.rowNum,
            message: 'Tablets per strip required for Strip/Tablet (e.g. 10)',
          });
          continue;
        }
        if (!isStripLikeUnit(unit)) unitsPerPack = 0;

        const batchCount = await client.product_batches.count({ where: { product_id: existing.id } });
        const hasBatches = batchMode && batchCount > 0;
        const onHand = (Number(existing.stock) || 0) > 0;

        if ((hasBatches || onHand) && row.unit && String(unit) !== String(existing.unit)) {
          result.errors.push({
            rowNum: row.rowNum,
            message: 'Cannot change unit while stock exists — clear via Stock Adjust first',
          });
          continue;
        }

        if (hasBatches || onHand) {
          const prevPack = Number(existing.units_per_pack) || 0;
          if (row.unitsPerPack != null && row.unitsPerPack > 1 && prevPack > 1 && Math.floor(row.unitsPerPack) !== prevPack) {
            result.errors.push({
              rowNum: row.rowNum,
              message: 'Cannot change tablets/strip while stock exists',
            });
            continue;
          }
        }

        const nextBarcode = row.barcode
          ? (await takeUniqueBarcode(client, row.barcode, existing.id)) || existing.barcode || ''
          : existing.barcode || '';
        // Prefer keeping existing alt when the CSV alt collides (shared DRAP reg #s across packs).
        let nextBarcodeAlt = existing.barcode_alt || '';
        if (row.barcodeAlt) {
          const uniqueAlt = await takeUniqueBarcode(client, row.barcodeAlt, existing.id);
          if (uniqueAlt) nextBarcodeAlt = uniqueAlt;
        }

        const packToStore =
          hasBatches || onHand
            ? Number(existing.units_per_pack) || unitsPerPack || 0
            : unitsPerPack > 1
              ? unitsPerPack
              : 0;

        const costToStore = allowCost
          ? row.costPrice != null
            ? row.costPrice
            : existing.cost_price
          : existing.cost_price;
        const wholesaleToStore = allowCost
          ? row.wholesalePrice != null
            ? row.wholesalePrice
            : existing.wholesale_price ?? 0
          : existing.wholesale_price ?? 0;

        await client.products.update({
          where: { id: existing.id },
          data: {
            name: row.name,
            barcode: nextBarcode || '',
            barcode_alt: nextBarcodeAlt || '',
            unit: hasBatches || onHand ? existing.unit : unit,
            company: mergeText(row.company, existing.company),
            generic_name: mergeText(row.genericName, existing.generic_name),
            pack_size: mergeText(row.packSize, existing.pack_size),
            units_per_pack: packToStore > 1 ? packToStore : 0,
            cost_price: costToStore,
            selling_price: row.sellingPrice != null ? row.sellingPrice : existing.selling_price,
            wholesale_price: wholesaleToStore,
            // Keep on-hand stock untouched — Purchases / Stock Adjust only.
            stock: existing.stock,
            loose_qty: 0,
            reorder_level: reorderLevel,
            category: mergeText(row.category, existing.category),
            location: mergeText(row.location, existing.location),
            batch_no: existing.batch_no,
            expiry_date: existing.expiry_date ?? null,
            updated_at: nowSqlText(),
          },
        });

        result.updated++;
        continue;
      }

      const unit = row.unit || 'Pcs';
      let unitsPerPack = resolveImportPack(row);
      if (isStripLikeUnit(unit) && unitsPerPack < 2) {
        result.errors.push({
          rowNum: row.rowNum,
          message: 'Tablets per strip required for Strip/Tablet (e.g. 10)',
        });
        continue;
      }
      if (!isStripLikeUnit(unit)) unitsPerPack = 0;

      const id = uuidv4();
      const barcode = await takeUniqueBarcode(client, row.barcode);
      const barcodeAlt = await takeUniqueBarcode(client, row.barcodeAlt);

      let packSize = row.packSize || '';
      if (unitsPerPack > 1 && !packSize) packSize = `${unitsPerPack}'s`;

      const createCost = allowCost ? row.costPrice ?? 0 : 0;
      const createWholesale = allowCost ? row.wholesalePrice ?? 0 : 0;
      const packVal = unitsPerPack > 1 ? unitsPerPack : 0;

      await client.products.create({
        data: {
          id,
          name: row.name,
          sku,
          barcode: barcode || '',
          barcode_alt: barcodeAlt || '',
          unit: unit || 'Pcs',
          company: row.company || '',
          generic_name: row.genericName || '',
          pack_size: packSize,
          units_per_pack: packVal,
          loose_qty: 0,
          cost_price: createCost,
          selling_price: row.sellingPrice ?? 0,
          wholesale_price: createWholesale,
          stock: 0,
          reorder_level: reorderLevel,
          max_stock: 0,
          category: row.category || '',
          location: row.location || '',
          description: null,
          batch_no: '',
          expiry_date: null,
        },
      });

      result.created++;
    } catch (err) {
      try {
        await executeRaw(client, 'ROLLBACK TO SAVEPOINT import_row');
      } catch {
        // ignore if savepoint already gone
      }
      result.errors.push({ rowNum: row.rowNum, message: err.message || 'Import failed' });
    } finally {
      try {
        await executeRaw(client, 'RELEASE SAVEPOINT import_row');
      } catch {
        // ignore
      }
    }
  }

  return result;
}

/**
 * Parse + import a CSV in one Prisma interactive transaction bound via
 * `stockService`. Caller (route) is responsible for pre-transaction reads
 * (e.g. the shop's default reorder level) and for writing the audit log
 * entry after this resolves.
 */
export async function importProductsCsv(stockService, csvText, opts) {
  const { rows } = rowsFromCsvText(csvText);
  if (!rows.length) {
    return { created: 0, updated: 0, skipped: 0, errors: [{ rowNum: 0, message: 'No data rows found' }] };
  }
  // Client chunked import sends header+slice; offset restores absolute CSV row numbers.
  const rowNumOffset = Math.max(0, Number(opts?.rowNumOffset) || 0);
  if (rowNumOffset > 0) {
    for (const row of rows) {
      row.rowNum += rowNumOffset;
    }
  }
  const defaultReorder = opts.defaultReorder ?? 10;
  // Per-chunk TX (typical 2.5k rows) stays short; full-file import still gets a long window.
  const timeout = Math.min(1_800_000, Math.max(60_000, rows.length * 50));
  return stockService.transaction(
    (ops) => importProductsFromRows(ops, rows, { ...opts, defaultReorder }),
    { timeout }
  );
}
