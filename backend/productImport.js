/**
 * Bulk product import from CSV rows (Item Master).
 */
import { addBatchStock, isBatchInventoryEnabled } from './batchInventory.js';
import { getDefaultReorderLevel } from './stockAlerts.js';
import { writeAudit } from './audit.js';
import { resolveUnitsPerPack } from './looseStock.js';
import { nextPrefixedNumber } from './phoneNormalize.js';
import { normalizeModelKey, stringifyCompatibleModels } from './productUnits.js';

function insertOpeningAdjustment(db, { uuidv4, productId, productName, qtyDelta, looseDelta, notes, reason }) {
  const strips = Number(qtyDelta) || 0;
  const loose = Number(looseDelta) || 0;
  if (!strips && !loose) return;
  const adjId = uuidv4();
  const adjNo = nextPrefixedNumber(db, 'stock_adjustments', 'adjustment_number', 'ADJ');
  const adjReason = reason === 'adjustment' ? 'adjustment' : 'opening';
  db.prepare(
    `INSERT INTO stock_adjustments (
      id, adjustment_number, product_id, product_name, quantity_delta, loose_qty_delta, reason, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(adjId, adjNo, productId, productName, strips, loose, adjReason, notes || 'Opening stock from import');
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
  stock: ['stock', 'qty', 'quantity', 'opening stock'],
  batchNo: ['batch', 'batch no', 'batchno', 'batch number'],
  expiryDate: [
    'expiry',
    'expiry date',
    'exp',
    'exp date',
    'expiry (yyyy-mm-dd)',
    'expiry (yyyy mm dd)',
  ],
  unitsPerPack: [
    'units per pack',
    'unitsperpack',
    'tabs per strip',
    'tablets per strip',
    'tablets per strip *',
    'pack qty',
  ],
  looseQty: ['loose', 'loose qty', 'looseqty', 'open tabs', 'open tablets'],
  reorderLevel: ['reorder', 'reorder level'],
  trackImei: ['track imei', 'track imei (yes/no)', 'imei', 'imei track'],
  modelKey: ['model key', 'model', 'modelkey'],
  compatibleModels: ['supported models', 'compatible models', 'fits', 'compatible'],
};

/** Parse yes/no cell — null means column blank (leave unchanged on upsert). */
function parseOptionalYesNo(raw) {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!s) return null;
  if (['yes', 'y', 'true', '1', 'on'].includes(s)) return true;
  if (['no', 'n', 'false', '0', 'off'].includes(s)) return false;
  return null;
}

function normalizeHeader(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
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

function normalizeExpiry(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  // Ambiguous D/M/Y — prefer ISO in template; accept only when day > 12 (clearly D/M/Y).
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    let y = Number(dmy[3]);
    if (y < 100) y += 2000;
    if (a > 12) {
      return `${y}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`;
    }
    if (b > 12) {
      return `${y}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`;
    }
    // Both parts ≤12 — ambiguous D/M vs M/D; require ISO YYYY-MM-DD instead.
    return null;
  }
  return null;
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
    const stockRaw = pickCell(cells, colMap.stock);
    const costRaw = pickCell(cells, colMap.costPrice);
    const sellRaw = pickCell(cells, colMap.sellingPrice);
    const wholeRaw = pickCell(cells, colMap.wholesalePrice);
    const looseRaw = pickCell(cells, colMap.looseQty);
    const packRaw = pickCell(cells, colMap.unitsPerPack);
    const expiryRaw = pickCell(cells, colMap.expiryDate);
    const trackImeiRaw = pickCell(cells, colMap.trackImei);
    const modelKeyRaw = pickCell(cells, colMap.modelKey);
    const compatibleRaw = pickCell(cells, colMap.compatibleModels);
    rows.push({
      rowNum: r + 1,
      name: pickCell(cells, colMap.name),
      sku: pickCell(cells, colMap.sku),
      barcode: pickCell(cells, colMap.barcode),
      barcodeAlt: pickCell(cells, colMap.barcodeAlt),
      genericName: pickCell(cells, colMap.genericName),
      company: pickCell(cells, colMap.company),
      packSize: pickCell(cells, colMap.packSize),
      // Raw cell value only (blank stays blank) — callers decide the 'Pcs' default
      // at point of use so a blank cell on an upsert can be told apart from "Pcs".
      unit: pickCell(cells, colMap.unit),
      category: pickCell(cells, colMap.category),
      location: pickCell(cells, colMap.location),
      costPrice: has('costPrice') ? parseOptionalNumber(costRaw) : null,
      sellingPrice: has('sellingPrice') ? parseOptionalNumber(sellRaw) : null,
      wholesalePrice: has('wholesalePrice') ? parseOptionalNumber(wholeRaw) : null,
      // blank cell → null (leave unchanged on upsert); explicit 0 stays 0
      stock: has('stock') ? parseOptionalNumber(stockRaw) : null,
      unitsPerPack: has('unitsPerPack') ? parseOptionalNumber(packRaw) : null,
      looseQty: has('looseQty') ? parseOptionalNumber(looseRaw) : null,
      batchNo: pickCell(cells, colMap.batchNo),
      expiryDate: expiryRaw ? normalizeExpiry(expiryRaw) : null,
      expiryProvided: has('expiryDate') && Boolean(expiryRaw),
      expiryInvalid: Boolean(expiryRaw) && !normalizeExpiry(expiryRaw),
      reorderLevel: has('reorderLevel') ? parseOptionalNumber(pickCell(cells, colMap.reorderLevel)) : null,
      trackImei: has('trackImei') ? parseOptionalYesNo(trackImeiRaw) : null,
      // Raw cell blankness (not just column presence) decides "leave unchanged on
      // upsert" — modelKeyRaw/compatibleRaw normalize a blank cell to '' / '[]',
      // which would otherwise look like an explicit "clear this field" value.
      modelKey: has('modelKey') ? normalizeModelKey(modelKeyRaw) : null,
      modelKeyProvided: has('modelKey') && Boolean(modelKeyRaw),
      compatibleModels: has('compatibleModels')
        ? stringifyCompatibleModels(compatibleRaw)
        : null,
      compatibleModelsProvided: has('compatibleModels') && Boolean(compatibleRaw),
    });
  }
  return { headers, rows };
}

function nextImportSku(db, rowNum) {
  const base = `MED-${String(rowNum).padStart(4, '0')}`;
  let sku = base;
  let n = 1;
  while (db.prepare('SELECT id FROM products WHERE sku = ?').get(sku)) {
    sku = `${base}-${n}`;
    n++;
  }
  return sku;
}

function assertBarcodeUnique(db, barcode, excludeId) {
  const code = String(barcode || '').trim();
  if (!code) return;
  const row = excludeId
    ? db.prepare('SELECT id, sku FROM products WHERE (barcode = ? OR barcode_alt = ?) AND id != ?').get(code, code, excludeId)
    : db.prepare('SELECT id, sku FROM products WHERE barcode = ? OR barcode_alt = ?').get(code, code);
  if (row) {
    throw new Error(`Barcode "${code}" already used by ${row.sku}`);
  }
}

export function importProductsFromRows(db, parsedRows, { mode = 'upsert', uuidv4, defaultReorder, canViewCost = true }) {
  const batchMode = isBatchInventoryEnabled(db);
  const result = { created: 0, updated: 0, skipped: 0, errors: [] };
  const allowCost = canViewCost !== false;

  const insertStmt = db.prepare(
    `INSERT INTO products (
      id, name, sku, barcode, barcode_alt, unit, company, generic_name, pack_size,
      units_per_pack, loose_qty,
      cost_price, selling_price, wholesale_price, stock, reorder_level, max_stock,
      category, location, description, batch_no, expiry_date,
      track_imei, model_key, compatible_models
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const updateStmt = db.prepare(
    `UPDATE products SET
      name = ?, barcode = ?, barcode_alt = ?, unit = ?, company = ?, generic_name = ?, pack_size = ?,
      units_per_pack = ?, loose_qty = ?,
      cost_price = ?, selling_price = ?, wholesale_price = ?, stock = ?, reorder_level = ?,
      category = ?, location = ?, batch_no = ?, expiry_date = ?,
      track_imei = ?, model_key = ?, compatible_models = ?,
      updated_at = datetime('now')
     WHERE id = ?`
  );

  const run = db.transaction((rows) => {
    for (const row of rows) {
      try {
        if (!row.name) {
          result.errors.push({ rowNum: row.rowNum, message: 'Name is required' });
          continue;
        }
        if (row.expiryInvalid) {
          result.errors.push({
            rowNum: row.rowNum,
            message: 'Invalid expiry — use YYYY-MM-DD',
          });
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
        if (row.stock != null && row.stock < 0) {
          result.errors.push({
            rowNum: row.rowNum,
            message: 'Stock (qty on hand) cannot be negative',
          });
          continue;
        }

        let sku = String(row.sku || '').trim().toUpperCase();
        if (!sku) sku = nextImportSku(db, row.rowNum);
        else sku = sku.toUpperCase();

        const existing = db.prepare('SELECT * FROM products WHERE sku = ?').get(sku);
        // Blank cell on an upsert row leaves the existing reorder level alone; the
        // shop default only applies when creating a brand-new product.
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

          // Blank cell (not just a missing column) leaves the existing value alone —
          // matches the "blank cell → unchanged" convention used for numeric fields.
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

          const batchCount =
            db.prepare('SELECT COUNT(*) AS c FROM product_batches WHERE product_id = ?').get(existing.id)
              ?.c || 0;
          const hasBatches = batchMode && batchCount > 0;
          const prevStock = Number(existing.stock) || 0;
          const prevLoose = Number(existing.loose_qty) || 0;

          if (hasBatches && row.unit && String(unit) !== String(existing.unit)) {
            result.errors.push({
              rowNum: row.rowNum,
              message: 'Cannot change unit while batch stock exists — clear stock via Stock Adjust first',
            });
            continue;
          }

          const newStock = row.stock != null ? Math.max(0, Math.floor(row.stock)) : prevStock;
          const newLoose = row.looseQty != null ? Math.max(0, row.looseQty) : prevLoose;
          const pack =
            unitsPerPack > 1
              ? unitsPerPack
              : Number(existing.units_per_pack) || resolveUnitsPerPack(existing) || 0;

          if (pack > 1 && newLoose >= pack) {
            result.errors.push({
              rowNum: row.rowNum,
              message: `Loose tablets must be less than ${pack}`,
            });
            continue;
          }

          if (hasBatches && row.unitsPerPack != null && row.unitsPerPack > 1) {
            const prevPack = Number(existing.units_per_pack) || 0;
            if (prevPack > 1 && Math.floor(row.unitsPerPack) !== prevPack) {
              result.errors.push({
                rowNum: row.rowNum,
                message: 'Cannot change tablets/strip while batch stock exists',
              });
              continue;
            }
          }

          if (hasBatches && row.looseQty != null && Math.abs(newLoose - prevLoose) > 1e-9) {
            result.errors.push({
              rowNum: row.rowNum,
              message: 'Cannot set loose qty via import while batches exist — use Stock Adjust',
            });
            continue;
          }

          if (hasBatches && row.stock != null && newStock < prevStock) {
            result.errors.push({
              rowNum: row.rowNum,
              message: `Cannot reduce stock via import while batches exist (${prevStock} → ${newStock}) — use Stock Adjust`,
            });
            continue;
          }

          const stockDelta = hasBatches ? Math.max(0, newStock - prevStock) : 0;
          const needsExpiry =
            (hasBatches && stockDelta > 0) ||
            (!hasBatches && batchMode && (newStock > 0 || newLoose > 0) && batchCount === 0);
          if (needsExpiry && !(row.expiryDate || existing.expiry_date)) {
            result.errors.push({
              rowNum: row.rowNum,
              message: 'Expiry date required when adding stock (batch mode)',
            });
            continue;
          }

          assertBarcodeUnique(
            db,
            row.barcode ? row.barcode : existing.barcode,
            existing.id
          );
          assertBarcodeUnique(
            db,
            row.barcodeAlt ? row.barcodeAlt : existing.barcode_alt,
            existing.id
          );

          const stockToStore = hasBatches ? prevStock : newStock;
          const looseToStore = hasBatches ? prevLoose : newLoose;
          const packToStore = hasBatches
            ? Number(existing.units_per_pack) || pack || 0
            : pack > 1
              ? pack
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

          const trackImeiOn =
            row.trackImei != null ? row.trackImei : Boolean(Number(existing.track_imei));
          const modelKeyToStore = row.modelKeyProvided
            ? row.modelKey || ''
            : existing.model_key || '';
          const compatibleToStore = row.compatibleModelsProvided
            ? row.compatibleModels || '[]'
            : existing.compatible_models || '[]';
          const stockFinal = trackImeiOn ? prevStock : stockToStore;
          const looseFinal = trackImeiOn ? 0 : looseToStore;
          const packFinal = trackImeiOn ? 0 : packToStore > 1 ? packToStore : 0;

          updateStmt.run(
            row.name,
            mergeText(row.barcode, existing.barcode),
            mergeText(row.barcodeAlt, existing.barcode_alt),
            unit,
            mergeText(row.company, existing.company),
            mergeText(row.genericName, existing.generic_name),
            mergeText(row.packSize, existing.pack_size),
            packFinal,
            looseFinal,
            costToStore,
            row.sellingPrice != null ? row.sellingPrice : existing.selling_price,
            wholesaleToStore,
            stockFinal,
            reorderLevel,
            mergeText(row.category, existing.category),
            mergeText(row.location, existing.location),
            mergeText(row.batchNo, existing.batch_no),
            row.expiryProvided ? row.expiryDate : existing.expiry_date ?? null,
            trackImeiOn ? 1 : 0,
            modelKeyToStore,
            compatibleToStore,
            existing.id
          );

          if (hasBatches && stockDelta > 0) {
            addBatchStock(db, {
              productId: existing.id,
              batchNo: row.batchNo || existing.batch_no || '',
              expiryDate: row.expiryDate || existing.expiry_date || null,
              quantity: stockDelta,
              looseQty: 0,
              costPrice: costToStore,
            });
            insertOpeningAdjustment(db, {
              uuidv4,
              productId: existing.id,
              productName: row.name,
              qtyDelta: stockDelta,
              looseDelta: 0,
              notes: 'Stock added via import',
              reason: 'adjustment',
            });
          } else if (!hasBatches && batchMode && (newStock > 0 || newLoose > 0)) {
            addBatchStock(db, {
              productId: existing.id,
              batchNo: row.batchNo || '',
              expiryDate: row.expiryDate || null,
              quantity: newStock,
              looseQty: newLoose,
              costPrice: costToStore,
            });
            const stripDelta = newStock - prevStock;
            const looseDelta = newLoose - prevLoose;
            if (stripDelta || looseDelta) {
              insertOpeningAdjustment(db, {
                uuidv4,
                productId: existing.id,
                productName: row.name,
                qtyDelta: stripDelta,
                looseDelta: pack > 1 ? looseDelta : 0,
                notes: 'Stock added via import',
                reason: 'adjustment',
              });
            }
          } else if (!hasBatches) {
            const stripDelta = newStock - prevStock;
            const looseDelta = newLoose - prevLoose;
            if (stripDelta || looseDelta) {
              insertOpeningAdjustment(db, {
                uuidv4,
                productId: existing.id,
                productName: row.name,
                qtyDelta: stripDelta,
                looseDelta: pack > 1 ? looseDelta : 0,
                notes: 'Stock updated via import',
                reason: 'adjustment',
              });
            }
          }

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
        const stock = row.stock != null ? Math.max(0, Math.floor(row.stock)) : 0;
        const looseQty = row.looseQty != null ? Math.max(0, row.looseQty) : 0;
        if (unitsPerPack > 1 && looseQty >= unitsPerPack) {
          result.errors.push({
            rowNum: row.rowNum,
            message: `Loose tablets must be less than ${unitsPerPack}`,
          });
          continue;
        }
        const trackImeiOn = row.trackImei === true;
        if (!trackImeiOn && batchMode && (stock > 0 || looseQty > 0) && !row.expiryDate) {
          result.errors.push({
            rowNum: row.rowNum,
            message: 'Expiry date required when opening stock is entered (batch mode)',
          });
          continue;
        }

        assertBarcodeUnique(db, row.barcode);
        assertBarcodeUnique(db, row.barcodeAlt);

        let packSize = row.packSize || '';
        if (unitsPerPack > 1 && !packSize) packSize = `${unitsPerPack}'s`;

        const createCost = allowCost ? row.costPrice ?? 0 : 0;
        const createWholesale = allowCost ? row.wholesalePrice ?? 0 : 0;
        const modelKeyVal = row.modelKey || '';
        const compatibleVal = row.compatibleModels || '[]';
        const stockVal = trackImeiOn ? 0 : stock;
        const looseVal = trackImeiOn ? 0 : looseQty;
        const packVal = trackImeiOn ? 0 : unitsPerPack > 1 ? unitsPerPack : 0;

        insertStmt.run(
          id,
          row.name,
          sku,
          row.barcode || '',
          row.barcodeAlt || '',
          unit || 'Pcs',
          row.company || '',
          row.genericName || '',
          packSize,
          packVal,
          looseVal,
          createCost,
          row.sellingPrice ?? 0,
          createWholesale,
          stockVal,
          reorderLevel,
          0,
          row.category || '',
          row.location || '',
          null,
          row.batchNo || '',
          row.expiryDate || null,
          trackImeiOn ? 1 : 0,
          modelKeyVal,
          compatibleVal
        );

        if (!trackImeiOn && batchMode && (stockVal > 0 || looseVal > 0)) {
          addBatchStock(db, {
            productId: id,
            batchNo: row.batchNo || '',
            expiryDate: row.expiryDate || null,
            quantity: stockVal,
            looseQty: looseVal,
            costPrice: createCost,
          });
        }
        if (!trackImeiOn && (stockVal > 0 || looseVal > 0)) {
          insertOpeningAdjustment(db, {
            uuidv4,
            productId: id,
            productName: row.name,
            qtyDelta: stockVal,
            looseDelta: packVal > 1 ? looseVal : 0,
            notes: 'Opening stock from import',
            reason: 'opening',
          });
        }
        result.created++;
      } catch (err) {
        result.errors.push({ rowNum: row.rowNum, message: err.message || 'Import failed' });
      }
    }
  });

  run(parsedRows);
  return result;
}

export function importProductsCsv(db, csvText, opts) {
  const { rows } = rowsFromCsvText(csvText);
  if (!rows.length) {
    return { created: 0, updated: 0, skipped: 0, errors: [{ rowNum: 0, message: 'No data rows found' }] };
  }
  const defaultReorder = opts.defaultReorder ?? getDefaultReorderLevel(db);
  const result = importProductsFromRows(db, rows, { ...opts, defaultReorder });
  if (result.created + result.updated > 0) {
    writeAudit(db, opts.req, {
      action: 'import',
      entity: 'product',
      entityId: null,
      summary: `Imported products: ${result.created} created, ${result.updated} updated`,
      meta: { created: result.created, updated: result.updated, skipped: result.skipped },
    });
  }
  return result;
}
