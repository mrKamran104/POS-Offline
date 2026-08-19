/**
 * Bulk product import from CSV rows (Item Master).
 *
 * Parsing (pure, no DB) stays synchronous. The actual row-by-row upsert
 * (`importProductsFromRows`) is async and runs entirely through a
 * `stockService` `ops` object bound to a single Prisma interactive
 * transaction — Prisma only in this file.
 */
import { resolveUnitsPerPack, toBaseQty, fromBaseQty } from '../looseStock.js';
import { queryRaw, executeRaw } from '../utils/rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

async function insertOpeningAdjustment(ops, { uuidv4, productId, productName, qtyDelta, looseDelta, notes, reason }) {
  const strips = Number(qtyDelta) || 0;
  const loose = Number(looseDelta) || 0;
  if (!strips && !loose) return;
  const adjId = uuidv4();
  const adjNo = await ops.nextAdjustmentNumber();
  const adjReason = reason === 'adjustment' ? 'adjustment' : 'opening';
  await ops.client.stock_adjustments.create({
    data: {
      id: adjId,
      adjustment_number: adjNo,
      product_id: productId,
      product_name: productName,
      quantity_delta: strips,
      loose_qty_delta: loose,
      reason: adjReason,
      notes: notes || 'Opening stock from import',
    },
  });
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
};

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
 * Upsert every parsed CSV row through `ops` (a stockService ops object bound
 * to a single Prisma interactive transaction). Per-row failures are caught
 * and pushed to `result.errors` — they do not abort the batch, matching the
 * legacy behavior where only a truly-unexpected error would roll back the
 * whole `prisma.$transaction(...)`.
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
      if (!sku) sku = await nextImportSku(client, row.rowNum);
      else sku = sku.toUpperCase();

      const existing = await client.products.findUnique({ where: { sku } });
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

        const batchCount = await client.product_batches.count({ where: { product_id: existing.id } });
        const hasBatches = batchMode && batchCount > 0;
        const pack =
          unitsPerPack > 1
            ? unitsPerPack
            : Number(existing.units_per_pack) || resolveUnitsPerPack(existing) || 0;
        const prevPcs = Number(existing.stock) || 0;
        const prevSplit = pack > 1 ? fromBaseQty(prevPcs, pack) : { strips: prevPcs, loose: 0 };

        if (hasBatches && row.unit && String(unit) !== String(existing.unit)) {
          result.errors.push({
            rowNum: row.rowNum,
            message: 'Cannot change unit while batch stock exists — clear stock via Stock Adjust first',
          });
          continue;
        }

        const newStock = row.stock != null ? Math.max(0, Math.floor(row.stock)) : prevSplit.strips;
        if (row.stock != null && prevSplit.strips > 0 && newStock === 0) {
          result.errors.push({
            rowNum: row.rowNum,
            message:
              'Stock would be set to 0 — omit the Stock column to leave stock unchanged, or use Stock Adjust',
          });
          continue;
        }
        const newLoose = row.looseQty != null ? Math.max(0, row.looseQty) : prevSplit.loose;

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

        if (hasBatches && row.looseQty != null && Math.abs(newLoose - prevSplit.loose) > 1e-9) {
          result.errors.push({
            rowNum: row.rowNum,
            message: 'Cannot set loose qty via import while batches exist — use Stock Adjust',
          });
          continue;
        }

        if (hasBatches && row.stock != null && newStock < prevSplit.strips) {
          result.errors.push({
            rowNum: row.rowNum,
            message: `Cannot reduce stock via import while batches exist (${prevSplit.strips} → ${newStock}) — use Stock Adjust`,
          });
          continue;
        }

        const stockDelta = hasBatches ? Math.max(0, newStock - prevSplit.strips) : 0;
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

        await assertBarcodeUnique(
          client,
          row.barcode ? row.barcode : existing.barcode,
          existing.id
        );
        await assertBarcodeUnique(
          client,
          row.barcodeAlt ? row.barcodeAlt : existing.barcode_alt,
          existing.id
        );

        const stockToStore = hasBatches
          ? prevPcs
          : pack > 1
            ? toBaseQty(newStock, newLoose, pack)
            : newStock;
        const looseToStore = 0;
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

        await client.products.update({
          where: { id: existing.id },
          data: {
            name: row.name,
            barcode: mergeText(row.barcode, existing.barcode),
            barcode_alt: mergeText(row.barcodeAlt, existing.barcode_alt),
            unit,
            company: mergeText(row.company, existing.company),
            generic_name: mergeText(row.genericName, existing.generic_name),
            pack_size: mergeText(row.packSize, existing.pack_size),
            units_per_pack: packToStore > 1 ? packToStore : 0,
            loose_qty: looseToStore,
            cost_price: costToStore,
            selling_price: row.sellingPrice != null ? row.sellingPrice : existing.selling_price,
            wholesale_price: wholesaleToStore,
            stock: stockToStore,
            reorder_level: reorderLevel,
            category: mergeText(row.category, existing.category),
            location: mergeText(row.location, existing.location),
            batch_no: mergeText(row.batchNo, existing.batch_no),
            expiry_date: row.expiryProvided ? row.expiryDate : existing.expiry_date ?? null,
            updated_at: nowSqlText(),
          },
        });

        if (hasBatches && stockDelta > 0) {
          await ops.addBatchStock({
            productId: existing.id,
            batchNo: row.batchNo || existing.batch_no || '',
            expiryDate: row.expiryDate || existing.expiry_date || null,
            quantity: stockDelta,
            looseQty: 0,
            costPrice: costToStore,
          });
          await insertOpeningAdjustment(ops, {
            uuidv4,
            productId: existing.id,
            productName: row.name,
            qtyDelta: stockDelta,
            looseDelta: 0,
            notes: 'Stock added via import',
            reason: 'adjustment',
          });
        } else if (!hasBatches && batchMode && (newStock > 0 || newLoose > 0)) {
          await ops.addBatchStock({
            productId: existing.id,
            batchNo: row.batchNo || '',
            expiryDate: row.expiryDate || null,
            quantity: newStock,
            looseQty: newLoose,
            costPrice: costToStore,
          });
          const stripDelta = newStock - prevSplit.strips;
          const looseDelta = newLoose - prevSplit.loose;
          if (stripDelta || looseDelta) {
            await insertOpeningAdjustment(ops, {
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
          const stripDelta = newStock - prevSplit.strips;
          const looseDelta = newLoose - prevSplit.loose;
          if (stripDelta || looseDelta) {
            await insertOpeningAdjustment(ops, {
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
      if (batchMode && (stock > 0 || looseQty > 0) && !row.expiryDate) {
        result.errors.push({
          rowNum: row.rowNum,
          message: 'Expiry date required when opening stock is entered (batch mode)',
        });
        continue;
      }

      await assertBarcodeUnique(client, row.barcode);
      await assertBarcodeUnique(client, row.barcodeAlt);

      let packSize = row.packSize || '';
      if (unitsPerPack > 1 && !packSize) packSize = `${unitsPerPack}'s`;

      const createCost = allowCost ? row.costPrice ?? 0 : 0;
      const createWholesale = allowCost ? row.wholesalePrice ?? 0 : 0;
      const stockVal = stock;
      const looseVal = looseQty;
      const packVal = unitsPerPack > 1 ? unitsPerPack : 0;

      await client.products.create({
        data: {
          id,
          name: row.name,
          sku,
          barcode: row.barcode || '',
          barcode_alt: row.barcodeAlt || '',
          unit: unit || 'Pcs',
          company: row.company || '',
          generic_name: row.genericName || '',
          pack_size: packSize,
          units_per_pack: packVal,
          loose_qty: 0,
          cost_price: createCost,
          selling_price: row.sellingPrice ?? 0,
          wholesale_price: createWholesale,
          stock: packVal > 1 ? toBaseQty(stockVal, looseVal, packVal) : stockVal,
          reorder_level: reorderLevel,
          max_stock: 0,
          category: row.category || '',
          location: row.location || '',
          description: null,
          batch_no: row.batchNo || '',
          expiry_date: row.expiryDate || null,
        },
      });

      if (batchMode && (stockVal > 0 || looseVal > 0)) {
        await ops.addBatchStock({
          productId: id,
          batchNo: row.batchNo || '',
          expiryDate: row.expiryDate || null,
          quantity: stockVal,
          looseQty: looseVal,
          costPrice: createCost,
        });
      }
      if (stockVal > 0 || looseVal > 0) {
        await insertOpeningAdjustment(ops, {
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
      try {
        await executeRaw(client, 'ROLLBACK TO SAVEPOINT import_row');
      } catch {
        // ignore if savepoint already gone
      }
      result.errors.push({ rowNum: row.rowNum, message: err.message || 'Import failed' });
    } finally {
      // Always release: after success commits the row; after rollback clears the savepoint.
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
  const defaultReorder = opts.defaultReorder ?? 10;
  // Scale the transaction timeout with row count — a large CSV does several
  // sequential awaited queries per row, which can exceed Prisma's 30s default.
  const timeout = Math.min(300000, Math.max(30000, rows.length * 200));
  return stockService.transaction(
    (ops) => importProductsFromRows(ops, rows, { ...opts, defaultReorder }),
    { timeout }
  );
}
