import { v4 as uuidv4 } from 'uuid';
import { sanitizeTemplateConfig } from './printLimits.js';
import { isExpiredProduct, isMissingExpiry } from './expiry.js';
import {
  resolveUnitsPerPack,
  restoreTabletsToBatch,
  restoreTabletsToProduct,
  syncProductLooseFromBatches,
  saleQtyToTablets,
} from './looseStock.js';

export function readTemplateConfig(db) {
  const settings = db.prepare('SELECT template_config FROM invoice_settings LIMIT 1').get();
  let raw = {};
  if (settings?.template_config) {
    try {
      raw = JSON.parse(settings.template_config);
    } catch {
      raw = {};
    }
  }
  return sanitizeTemplateConfig(raw) || {};
}

export function isBatchInventoryEnabled(db) {
  return Boolean(readTemplateConfig(db).showBatchExpiry);
}

export function normalizeBatchKey(batchNo, expiryDate) {
  const bn = String(batchNo ?? '').trim();
  const expRaw = expiryDate != null && String(expiryDate).trim() !== '' ? String(expiryDate).slice(0, 10) : null;
  return { batchNo: bn, expiryDate: expRaw };
}

export function mapBatchRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    productId: row.product_id,
    batchNo: row.batch_no || '',
    expiryDate: row.expiry_date || null,
    quantity: Number(row.quantity) || 0,
    looseQty: Number(row.loose_qty) || 0,
    costPrice: Number(row.cost_price) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getFefoHeadBatch(db, productId) {
  return db
    .prepare(
      `SELECT * FROM product_batches
       WHERE product_id = ? AND (quantity > 0 OR loose_qty > 0)
       ORDER BY
         CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END,
         expiry_date ASC,
         created_at ASC
       LIMIT 1`
    )
    .get(productId);
}

export function getProductBatches(db, productId, { inStockOnly = false } = {}) {
  const sql = inStockOnly
    ? `SELECT * FROM product_batches WHERE product_id = ? AND (quantity > 0 OR loose_qty > 0)
       ORDER BY
         CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END,
         expiry_date ASC,
         created_at ASC`
    : `SELECT * FROM product_batches WHERE product_id = ?
       ORDER BY
         CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END,
         expiry_date ASC,
         created_at ASC`;
  return db.prepare(sql).all(productId).map(mapBatchRow);
}

function findMatchingBatch(db, productId, batchNo, expiryDate) {
  const { batchNo: bn, expiryDate: exp } = normalizeBatchKey(batchNo, expiryDate);
  if (exp) {
    return db
      .prepare(
        `SELECT * FROM product_batches
         WHERE product_id = ? AND batch_no = ? AND expiry_date = ?`
      )
      .get(productId, bn, exp);
  }
  return db
    .prepare(
      `SELECT * FROM product_batches
       WHERE product_id = ? AND batch_no = ? AND (expiry_date IS NULL OR expiry_date = '')`
    )
    .get(productId, bn);
}

export function syncProductFromBatches(db, productId) {
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  const pack = resolveUnitsPerPack(product) || 1;
  syncProductLooseFromBatches(db, productId, pack);
  const head = getFefoHeadBatch(db, productId);
  db.prepare(
    `UPDATE products SET batch_no = ?, expiry_date = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(head?.batch_no || '', head?.expiry_date || null, productId);
  const row = db.prepare('SELECT stock, loose_qty FROM products WHERE id = ?').get(productId);
  return (Number(row?.stock) || 0) * pack + (Number(row?.loose_qty) || 0);
}

export function ensureBatchesFromProduct(db, productId) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM product_batches WHERE product_id = ?').get(productId);
  if ((count?.c || 0) > 0) return;
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) return;
  const stock = Number(product.stock) || 0;
  const loose = Number(product.loose_qty) || 0;
  if (stock <= 0 && loose <= 0) return;
  const id = uuidv4();
  db.prepare(
    `INSERT INTO product_batches (id, product_id, batch_no, expiry_date, quantity, loose_qty, cost_price)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    productId,
    product.batch_no || '',
    product.expiry_date || null,
    stock,
    loose,
    product.cost_price || 0
  );
}

/** Add stock to a batch (merge same batch_no + expiry). Returns batch id. */
export function addBatchStock(db, { productId, batchNo, expiryDate, quantity, looseQty = 0, costPrice }) {
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  const loose = Math.max(0, Number(looseQty) || 0);
  if (qty <= 0 && loose <= 0) return null;
  const { batchNo: bn, expiryDate: exp } = normalizeBatchKey(batchNo, expiryDate);
  const cost = Number(costPrice) || 0;
  const existing = findMatchingBatch(db, productId, bn, exp);
  if (existing) {
    db.prepare(
      `UPDATE product_batches SET quantity = quantity + ?, loose_qty = COALESCE(loose_qty, 0) + ?, cost_price = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(qty, loose, cost || existing.cost_price, existing.id);
    if (loose > 0) {
      const pack = resolveUnitsPerPack(db.prepare('SELECT * FROM products WHERE id = ?').get(productId)) || 0;
      if (pack > 1) {
        const fresh = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(existing.id);
        let strips = Number(fresh.quantity) || 0;
        let lo = Number(fresh.loose_qty) || 0;
        while (pack > 1 && lo >= pack) {
          lo -= pack;
          strips += 1;
        }
        db.prepare(
          `UPDATE product_batches SET quantity = ?, loose_qty = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(strips, lo, existing.id);
      }
    }
    syncProductFromBatches(db, productId);
    return existing.id;
  }
  const id = uuidv4();
  let strips = qty;
  let lo = loose;
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  const pack = resolveUnitsPerPack(product) || 0;
  if (pack > 1) {
    while (lo >= pack) {
      lo -= pack;
      strips += 1;
    }
  }
  db.prepare(
    `INSERT INTO product_batches (id, product_id, batch_no, expiry_date, quantity, loose_qty, cost_price)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, productId, bn, exp, strips, lo, cost);
  syncProductFromBatches(db, productId);
  return id;
}

export function reduceBatchStock(db, batchId, quantity, { exact = false } = {}) {
  const qty = Math.max(0, Number(quantity) || 0);
  if (qty <= 0 || !batchId) return 0;
  const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batchId);
  if (!batch) {
    if (exact) throw new Error('Batch not found for stock reverse');
    return 0;
  }
  const available = Number(batch.quantity) || 0;
  if (exact && available + 0.001 < qty) {
    throw new Error(
      `Cannot reverse purchase: batch has ${available}, need ${qty}`
    );
  }
  const take = Math.min(qty, available);
  if (take <= 0) return 0;
  db.prepare(
    `UPDATE product_batches SET quantity = quantity - ?, updated_at = datetime('now') WHERE id = ?`
  ).run(take, batchId);
  syncProductFromBatches(db, batch.product_id);
  return take;
}

export function deductFefo(db, productId, quantityNeeded) {
  const need = Math.max(0, Number(quantityNeeded) || 0);
  if (need <= 0) return [];

  ensureBatchesFromProduct(db, productId);

  const batches = db
    .prepare(
      `SELECT * FROM product_batches
       WHERE product_id = ? AND (quantity > 0 OR loose_qty > 0)
       ORDER BY
         CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END,
         expiry_date ASC,
         created_at ASC`
    )
    .all(productId);

  let remaining = need;
  const allocations = [];
  for (const batch of batches) {
    if (remaining <= 0) break;
    const available = Number(batch.quantity) || 0;
    if (available <= 0) continue;
    const take = Math.min(remaining, available);
    db.prepare(
      `UPDATE product_batches SET quantity = quantity - ?, updated_at = datetime('now') WHERE id = ?`
    ).run(take, batch.id);
    allocations.push({
      batchId: batch.id,
      batchNo: batch.batch_no || '',
      expiryDate: batch.expiry_date || null,
      qty: take,
      costPrice: Number(batch.cost_price) || 0,
    });
    remaining -= take;
  }

  if (remaining > 0) {
    throw new Error('Insufficient batch stock for sale');
  }

  syncProductFromBatches(db, productId);
  return allocations;
}

export function deductFromBatch(db, batchId, quantityNeeded) {
  const need = Math.max(0, Number(quantityNeeded) || 0);
  if (need <= 0) return [];
  const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batchId);
  if (!batch) throw new Error('Batch not found');
  const available = Number(batch.quantity) || 0;
  if (available < need) throw new Error('Insufficient batch stock for selected batch');
  db.prepare(
    `UPDATE product_batches SET quantity = quantity - ?, updated_at = datetime('now') WHERE id = ?`
  ).run(need, batchId);
  syncProductFromBatches(db, batch.product_id);
  return [
    {
      batchId: batch.id,
      batchNo: batch.batch_no || '',
      expiryDate: batch.expiry_date || null,
      qty: need,
      costPrice: Number(batch.cost_price) || 0,
    },
  ];
}

export function validateBatchSaleItem(db, batchId, productName, { allowExpired = false } = {}) {
  const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batchId);
  const strips = Number(batch?.quantity) || 0;
  const loose = Number(batch?.loose_qty) || 0;
  if (!batch || (strips <= 0 && loose <= 0)) {
    return { ok: false, error: `${productName} batch has no stock.` };
  }
  if (!allowExpired) {
    if (isMissingExpiry(batch.expiry_date)) {
      return { ok: false, error: `${productName} has no expiry date. Add it in Products or Purchases.` };
    }
    if (isExpiredProduct(batch.expiry_date)) {
      const key = String(batch.expiry_date).slice(0, 10);
      return {
        ok: false,
        error: `${productName} is expired (${key}). Remove from shelf — sale blocked.`,
      };
    }
  }
  return { ok: true, batch };
}

/**
 * Restore sale allocations to batches.
 * For pack>1 loose sales, allocation.qty is tablets (saleUnit: 'loose').
 */
export function restoreBatchAllocations(db, allocations) {
  const touched = new Set();
  for (const alloc of allocations || []) {
    const qty = Number(alloc.qty) || 0;
    if (qty <= 0 || !alloc.batchId) continue;
    const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(alloc.batchId);
    if (!batch) continue;
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(batch.product_id);
    const pack = resolveUnitsPerPack(product) || Number(alloc.unitsPerPack) || 0;
    const saleUnit = alloc.saleUnit || (pack > 1 ? 'loose' : 'strip');
    if (pack > 1 && saleUnit === 'loose') {
      restoreTabletsToBatch(db, alloc.batchId, qty, pack);
    } else {
      db.prepare(
        `UPDATE product_batches SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`
      ).run(qty, alloc.batchId);
    }
    touched.add(batch.product_id);
  }
  for (const productId of touched) {
    syncProductFromBatches(db, productId);
  }
}

export function validateFefoSaleItem(db, productId, productName) {
  ensureBatchesFromProduct(db, productId);
  const head = getFefoHeadBatch(db, productId);
  if (!head) {
    return { ok: false, error: `${productName} has no batch stock.` };
  }
  if (isMissingExpiry(head.expiry_date)) {
    return { ok: false, error: `${productName} has no expiry date. Add it in Products or Purchases.` };
  }
  if (isExpiredProduct(head.expiry_date)) {
    const key = String(head.expiry_date).slice(0, 10);
    return {
      ok: false,
      error: `${productName} is expired (${key}). Remove from shelf — sale blocked.`,
    };
  }
  return { ok: true, head };
}

export function upsertProductOpeningBatch(db, productId, { batchNo, expiryDate, quantity, looseQty = 0, costPrice }) {
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  const loose = Math.max(0, Number(looseQty) || 0);
  const batches = getProductBatches(db, productId);
  if (batches.length === 0) {
    if (qty <= 0 && loose <= 0) return null;
    return addBatchStock(db, { productId, batchNo, expiryDate, quantity: qty, looseQty: loose, costPrice });
  }
  if (batches.length === 1) {
    const only = batches[0];
    const { batchNo: bn, expiryDate: exp } = normalizeBatchKey(batchNo, expiryDate);
    db.prepare(
      `UPDATE product_batches SET batch_no = ?, expiry_date = ?, quantity = ?, loose_qty = ?, cost_price = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(bn, exp, qty, loose, Number(costPrice) || only.costPrice, only.id);
    syncProductFromBatches(db, productId);
    return only.id;
  }
  syncProductFromBatches(db, productId);
  return null;
}

export function restoreSaleReturn(db, soldItem, returnQty) {
  const qty = Math.max(0, Number(returnQty) || 0);
  if (qty <= 0 || !soldItem?.productId) return;

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(soldItem.productId);
  const pack = resolveUnitsPerPack(product) || Number(soldItem.unitsPerPack) || 0;
  const saleUnit = soldItem.saleUnit || (pack > 1 ? 'loose' : 'strip');
  const tablets = saleQtyToTablets(qty, saleUnit, pack > 0 ? pack : 1);

  const allocations = Array.isArray(soldItem.batchAllocations) ? soldItem.batchAllocations : [];
  if (allocations.length === 0) {
    if (pack > 1 && saleUnit === 'loose') {
      restoreTabletsToProduct(db, soldItem.productId, tablets, pack);
    } else {
      db.prepare(
        `UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?`
      ).run(qty, soldItem.productId);
    }
    return;
  }

  let remaining = tablets > 0 && pack > 1 ? tablets : qty;
  for (const alloc of allocations) {
    if (remaining <= 0) break;
    const allocQty = Number(alloc.qty) || 0;
    const take = Math.min(remaining, allocQty);
    if (take <= 0) continue;
    if (pack > 1) {
      restoreTabletsToBatch(db, alloc.batchId, take, pack);
    } else {
      db.prepare(
        `UPDATE product_batches SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`
      ).run(take, alloc.batchId);
    }
    remaining -= take;
  }
  if (remaining > 0 && allocations[0]?.batchId && pack <= 1) {
    db.prepare(
      `UPDATE product_batches SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`
    ).run(remaining, allocations[0].batchId);
  }
  syncProductFromBatches(db, soldItem.productId);
}

export function applyStockDeltaBatchMode(db, productId, delta, { costPrice, batchNo, expiryDate } = {}) {
  const change = Number(delta) || 0;
  if (!change) return;
  if (change > 0) {
    const head = getFefoHeadBatch(db, productId);
    if (head?.id) {
      db.prepare(
        `UPDATE product_batches SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`
      ).run(change, head.id);
      syncProductFromBatches(db, productId);
      return;
    }
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    const bn = String(batchNo || '').trim();
    const synthetic = !bn || /^(ADJ|EXP-DIS|RTN)$/i.test(bn);
    addBatchStock(db, {
      productId,
      batchNo: synthetic ? product?.batch_no || '' : bn,
      expiryDate: expiryDate || product?.expiry_date || null,
      quantity: change,
      costPrice: costPrice || product?.cost_price || 0,
    });
    return;
  }
  deductFefo(db, productId, Math.abs(change));
}

const SYNTHETIC_BATCH_NOS = new Set(['ADJ', 'EXP-DIS', 'RTN']);

function isSyntheticBatchNo(batchNo) {
  const bn = String(batchNo || '').trim().toUpperCase();
  return !bn || SYNTHETIC_BATCH_NOS.has(bn);
}

/**
 * Merge ADJ / EXP-DIS / RTN batches into a real named batch (same expiry preferred).
 * Cleans leftover stock-adjust artifacts from Item Master.
 */
export function consolidateSyntheticBatches(db, productId = null) {
  const productIds = productId
    ? [productId]
    : db.prepare('SELECT DISTINCT product_id AS id FROM product_batches').all().map((r) => r.id);

  for (const pid of productIds) {
    const batches = db
      .prepare('SELECT * FROM product_batches WHERE product_id = ? ORDER BY created_at ASC')
      .all(pid);
    if (!batches.length) continue;

    const synth = batches.filter((b) => isSyntheticBatchNo(b.batch_no));
    const real = batches.filter((b) => !isSyntheticBatchNo(b.batch_no));

    for (const s of synth) {
      const qty = Number(s.quantity) || 0;
      const loose = Number(s.loose_qty) || 0;
      if (qty <= 0 && loose <= 0) {
        db.prepare('DELETE FROM product_batches WHERE id = ?').run(s.id);
        continue;
      }

      const exp = s.expiry_date ? String(s.expiry_date).slice(0, 10) : null;
      let target =
        real.find((r) => {
          const re = r.expiry_date ? String(r.expiry_date).slice(0, 10) : null;
          return re === exp;
        }) || null;

      if (!target && real.length) {
        target = [...real].sort((a, b) => {
          const ea = a.expiry_date ? String(a.expiry_date).slice(0, 10) : '9999-12-31';
          const eb = b.expiry_date ? String(b.expiry_date).slice(0, 10) : '9999-12-31';
          return ea.localeCompare(eb) || String(a.created_at).localeCompare(String(b.created_at));
        })[0];
      }

      if (target && target.id !== s.id) {
        db.prepare(
          `UPDATE product_batches SET
             quantity = quantity + ?,
             loose_qty = COALESCE(loose_qty, 0) + ?,
             cost_price = CASE WHEN cost_price IS NULL OR cost_price = 0 THEN ? ELSE cost_price END,
             updated_at = datetime('now')
           WHERE id = ?`
        ).run(qty, loose, Number(s.cost_price) || 0, target.id);
        db.prepare('DELETE FROM product_batches WHERE id = ?').run(s.id);
      } else {
        const product = db.prepare('SELECT batch_no FROM products WHERE id = ?').get(pid);
        const rename =
          product?.batch_no && !isSyntheticBatchNo(product.batch_no) ? product.batch_no : '';
        db.prepare(
          `UPDATE product_batches SET batch_no = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(rename, s.id);
        if (rename) {
          real.push({ ...s, batch_no: rename });
        }
      }
    }

    // Merge duplicate same batch_no + expiry after rename
    const left = db.prepare('SELECT * FROM product_batches WHERE product_id = ?').all(pid);
    const seen = new Map();
    for (const b of left) {
      const key = `${String(b.batch_no || '').trim()}|${b.expiry_date ? String(b.expiry_date).slice(0, 10) : ''}`;
      const prev = seen.get(key);
      if (!prev) {
        seen.set(key, b);
        continue;
      }
      db.prepare(
        `UPDATE product_batches SET
           quantity = quantity + ?,
           loose_qty = COALESCE(loose_qty, 0) + ?,
           updated_at = datetime('now')
         WHERE id = ?`
      ).run(Number(b.quantity) || 0, Number(b.loose_qty) || 0, prev.id);
      db.prepare('DELETE FROM product_batches WHERE id = ?').run(b.id);
    }

    syncProductFromBatches(db, pid);
  }
}
