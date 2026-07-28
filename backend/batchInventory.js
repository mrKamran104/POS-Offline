import { v4 as uuidv4 } from 'uuid';
import { sanitizeTemplateConfig } from './printLimits.js';
import { isExpiredProduct, isMissingExpiry } from './expiry.js';
import { readShopTimezone } from './dateKey.js';
import {
  resolveUnitsPerPack,
  restoreTabletsToBatch,
  restoreTabletsToProduct,
  syncProductLooseFromBatches,
  saleQtyToTablets,
  deductTabletsFromBatch,
  deductTabletsFefo,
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

/** Prefer nearest sellable (non-expired, dated) in-stock batch for product.expiry_date sync. */
export function getSellableHeadBatch(db, productId) {
  const tz = readShopTimezone(db);
  const inStock = getProductBatches(db, productId, { inStockOnly: true });
  return (
    inStock.find(
      (b) => !isMissingExpiry(b.expiryDate) && !isExpiredProduct(b.expiryDate, new Date(), tz)
    ) || null
  );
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

/** Remove zero-qty batch shells so item master is not stuck locked. */
export function pruneEmptyBatches(db, productId) {
  db.prepare(
    `DELETE FROM product_batches
     WHERE product_id = ? AND quantity <= 0 AND COALESCE(loose_qty, 0) <= 0`
  ).run(productId);
}

export function hasInStockBatches(db, productId) {
  if (!isBatchInventoryEnabled(db)) return false;
  return getProductBatches(db, productId, { inStockOnly: true }).length > 0;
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
  // Prefer sellable head so POS product.expiryDate does not block good stock
  // behind an expired FEFO calendar head.
  const sellable = getSellableHeadBatch(db, productId);
  const head = sellable
    ? { batch_no: sellable.batchNo, expiry_date: sellable.expiryDate }
    : getFefoHeadBatch(db, productId);
  db.prepare(
    `UPDATE products SET batch_no = ?, expiry_date = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(head?.batch_no || '', head?.expiry_date || null, productId);
  const row = db.prepare('SELECT stock, loose_qty FROM products WHERE id = ?').get(productId);
  pruneEmptyBatches(db, productId);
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
    // Weighted average cost (by tablet-equivalent units), not last-write-wins —
    // otherwise a small top-up receipt at a different trade price would silently
    // re-price the entire remaining batch (and its COGS) at the new cost.
    const pack0 = resolveUnitsPerPack(db.prepare('SELECT * FROM products WHERE id = ?').get(productId)) || 1;
    const existingUnits = (Number(existing.quantity) || 0) * pack0 + (Number(existing.loose_qty) || 0);
    const addedUnits = qty * pack0 + loose;
    const existingCost = Number(existing.cost_price) || 0;
    // Treat explicit 0 as a real cost (free stock), not "missing".
    const newCost = costPrice != null && costPrice !== '' ? Number(costPrice) || 0 : existingCost;
    const blendedCost =
      existingUnits + addedUnits > 0
        ? Math.round(
            (((existingUnits * existingCost + addedUnits * newCost) / (existingUnits + addedUnits)) || newCost) * 10000
          ) / 10000
        : newCost;
    db.prepare(
      `UPDATE product_batches SET quantity = quantity + ?, loose_qty = COALESCE(loose_qty, 0) + ?, cost_price = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(qty, loose, blendedCost, existing.id);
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

/**
 * FEFO order with a twist: already-expired batches are pushed to the back of the
 * queue. Selling should always prefer good, non-expired stock first — an expired
 * batch sitting at the front of the calendar-expiry order must not block (or
 * consume ahead of) stock that's still sellable. Expired batches are only used
 * as a last resort when no good stock remains (e.g. after a manager override).
 */
function orderFefoForSale(batches, timeZone) {
  const nonExpired = [];
  const expired = [];
  for (const batch of batches) {
    if (isExpiredProduct(batch.expiry_date, new Date(), timeZone)) {
      expired.push(batch);
    } else {
      nonExpired.push(batch);
    }
  }
  return [...nonExpired, ...expired];
}

export function deductFefo(db, productId, quantityNeeded) {
  const need = Math.max(0, Number(quantityNeeded) || 0);
  if (need <= 0) return [];

  ensureBatchesFromProduct(db, productId);

  const rawBatches = db
    .prepare(
      `SELECT * FROM product_batches
       WHERE product_id = ? AND (quantity > 0 OR loose_qty > 0)
       ORDER BY
         CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END,
         expiry_date ASC,
         created_at ASC`
    )
    .all(productId);
  const batches = orderFefoForSale(rawBatches, readShopTimezone(db));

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
    if (isExpiredProduct(batch.expiry_date, new Date(), readShopTimezone(db))) {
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
export function restoreBatchAllocations(db, allocations, fallbackProductId = null) {
  const touched = new Set();
  for (const alloc of allocations || []) {
    const qty = Number(alloc.qty) || 0;
    if (qty <= 0 || !alloc.batchId) continue;
    const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(alloc.batchId);
    if (!batch) {
      // The batch this sale came from no longer exists (deleted/merged since).
      // Land it in a synthetic "RTN" batch — product.stock is derived from batch
      // rows in batch mode, so writing to the product directly would just be
      // overwritten by the syncProductFromBatches() call below.
      const pid = alloc.productId || fallbackProductId;
      if (pid) {
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(pid);
        const pack = resolveUnitsPerPack(product) || Number(alloc.unitsPerPack) || 0;
        const saleUnit = alloc.saleUnit || (pack > 1 ? 'loose' : 'strip');
        const tablets = pack > 1 ? saleQtyToTablets(qty, saleUnit, pack) : qty;
        const stripsBack = pack > 1 ? Math.floor(tablets / pack) : qty;
        const looseBack = pack > 1 ? tablets % pack : 0;
        addBatchStock(db, {
          productId: pid,
          batchNo: 'RTN',
          expiryDate: product?.expiry_date || null,
          quantity: stripsBack,
          looseQty: looseBack,
          costPrice: Number(alloc.costPrice) || product?.cost_price || 0,
        });
        touched.add(pid);
      }
      continue;
    }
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
  const inStock = getProductBatches(db, productId, { inStockOnly: true });
  if (inStock.length === 0) {
    return { ok: false, error: `${productName} has no batch stock.` };
  }

  const tz = readShopTimezone(db);
  // Don't just look at the FEFO head — an expired batch sitting earliest in the
  // expiry queue must not block a sale when a later, still-good batch has stock.
  const sellable = inStock.find(
    (b) => !isMissingExpiry(b.expiryDate) && !isExpiredProduct(b.expiryDate, new Date(), tz)
  );
  if (sellable) {
    return { ok: true, head: { id: sellable.id, batch_no: sellable.batchNo, expiry_date: sellable.expiryDate } };
  }

  // Every batch with stock is either expired or missing expiry — report the
  // earliest (FEFO head) as the reason, same message as before.
  const head = inStock[0];
  if (isMissingExpiry(head.expiryDate)) {
    return { ok: false, error: `${productName} has no expiry date. Add it in Products or Purchases.` };
  }
  const key = String(head.expiryDate).slice(0, 10);
  return {
    ok: false,
    error: `${productName} is expired (${key}). Remove from shelf — sale blocked.`,
  };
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
    if (qty <= 0 && loose <= 0) {
      db.prepare('DELETE FROM product_batches WHERE id = ?').run(only.id);
      syncProductFromBatches(db, productId);
      return null;
    }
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

/**
 * Slice sale batch allocations for a partial return, skipping qty already restored
 * by prior returns against the same sold line. Allocation.qty units match how the
 * sale stored them (tablets when pack>1 / deductTabletsFefo; else sale units).
 */
export function sliceSaleAllocationsForReturn(soldItem, skipSaleQty, takeSaleQty) {
  const allocations = Array.isArray(soldItem?.batchAllocations) ? soldItem.batchAllocations : [];
  const takeSale = Math.max(0, Number(takeSaleQty) || 0);
  if (!allocations.length || takeSale <= 0) return [];

  const pack = Number(soldItem.unitsPerPack) || 0;
  const saleUnit = soldItem.saleUnit || (pack > 1 ? 'loose' : 'strip');
  const toAllocUnits = (saleQty) => {
    const q = Math.max(0, Number(saleQty) || 0);
    if (pack > 1) return saleQtyToTablets(q, saleUnit, pack);
    return q;
  };

  let skip = toAllocUnits(skipSaleQty);
  let take = toAllocUnits(takeSale);
  const out = [];
  for (const alloc of allocations) {
    if (take <= 0) break;
    let avail = Number(alloc.qty) || 0;
    if (avail <= 0) continue;
    if (skip > 0) {
      const skipped = Math.min(skip, avail);
      skip -= skipped;
      avail -= skipped;
    }
    if (avail <= 0) continue;
    const got = Math.min(take, avail);
    out.push({ ...alloc, qty: got });
    take -= got;
  }
  return out;
}

/**
 * Restore a sold line for `returnQty`, skipping `alreadyReturnedQty` of the original
 * allocations so partial returns do not re-credit early batches.
 * Returns the exact allocation slices restored (store on the return row for delete).
 */
export function restoreSaleReturn(db, soldItem, returnQty, alreadyReturnedQty = 0) {
  const qty = Math.max(0, Number(returnQty) || 0);
  if (qty <= 0 || !soldItem?.productId) return [];

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(soldItem.productId);
  const pack = resolveUnitsPerPack(product) || Number(soldItem.unitsPerPack) || 0;
  const saleUnit = soldItem.saleUnit || (pack > 1 ? 'loose' : 'strip');
  const tablets = saleQtyToTablets(qty, saleUnit, pack > 0 ? pack : 1);

  const allocations = Array.isArray(soldItem.batchAllocations) ? soldItem.batchAllocations : [];
  if (allocations.length === 0) {
    if (pack > 1) {
      restoreTabletsToProduct(db, soldItem.productId, tablets, pack);
    } else {
      db.prepare(
        `UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?`
      ).run(qty, soldItem.productId);
    }
    return [];
  }

  const sliced = sliceSaleAllocationsForReturn(soldItem, alreadyReturnedQty, qty);
  restoreBatchAllocations(db, sliced, soldItem.productId);

  // If allocations were shorter than the return (corrupt / partial history), land
  // the remainder on an RTN batch so stock is not silently dropped.
  const needUnits = pack > 1 ? tablets : qty;
  const gotUnits = sliced.reduce((s, a) => s + (Number(a.qty) || 0), 0);
  const short = needUnits - gotUnits;
  if (short > 0) {
    const fresh = db.prepare('SELECT * FROM products WHERE id = ?').get(soldItem.productId);
    const stripsBack = pack > 1 ? Math.floor(short / pack) : short;
    const looseBack = pack > 1 ? short % pack : 0;
    if (stripsBack > 0 || looseBack > 0) {
      const rtnId = addBatchStock(db, {
        productId: soldItem.productId,
        batchNo: 'RTN',
        expiryDate: fresh?.expiry_date || null,
        quantity: stripsBack,
        looseQty: looseBack,
        costPrice: Number(soldItem.costPrice) || fresh?.cost_price || 0,
      });
      sliced.push({
        batchId: rtnId,
        batchNo: 'RTN',
        expiryDate: fresh?.expiry_date || null,
        qty: short,
        costPrice: Number(soldItem.costPrice) || fresh?.cost_price || 0,
        saleUnit: pack > 1 ? 'loose' : undefined,
      });
    }
  }
  return sliced;
}

/**
 * Reverse a prior restore using the exact slices stored on the return item
 * (avoids FEFO re-pick on delete-return).
 */
export function deductStoredAllocations(db, allocations, fallbackProductId = null) {
  const list = Array.isArray(allocations) ? allocations : [];
  if (list.length === 0) return;

  const touched = new Set();
  for (const alloc of list) {
    const qty = Number(alloc.qty) || 0;
    if (qty <= 0) continue;
    const batchId = alloc.batchId;
    const batch = batchId
      ? db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batchId)
      : null;
    const productId = batch?.product_id || alloc.productId || fallbackProductId;
    if (!productId) {
      throw new Error('Cannot reverse return: missing product for batch allocation');
    }
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    const pack = resolveUnitsPerPack(product) || Number(alloc.unitsPerPack) || 0;
    const saleUnit = alloc.saleUnit || (pack > 1 ? 'loose' : 'strip');

    if (!batch) {
      // Batch deleted since restore — fall back to FEFO / product stock.
      if (pack > 1) {
        const tabs =
          saleUnit === 'loose' ? qty : saleQtyToTablets(qty, saleUnit, pack > 0 ? pack : 1);
        deductTabletsFefo(db, productId, tabs, pack);
      } else {
        deductFefo(db, productId, qty);
      }
      touched.add(productId);
      continue;
    }

    if (pack > 1 && saleUnit === 'loose') {
      deductTabletsFromBatch(db, batch.id, qty, pack);
    } else {
      const available = Number(batch.quantity) || 0;
      if (available < qty) {
        throw new Error(
          `Insufficient stock to reverse return for batch ${batch.batch_no || batch.id}`
        );
      }
      db.prepare(
        `UPDATE product_batches SET quantity = quantity - ?, updated_at = datetime('now') WHERE id = ?`
      ).run(qty, batch.id);
    }
    touched.add(batch.product_id);
  }
  for (const productId of touched) {
    syncProductFromBatches(db, productId);
  }
}

export function applyStockDeltaBatchMode(db, productId, delta, { costPrice, batchNo, expiryDate, preferExpiredFirst = false } = {}) {
  const change = Number(delta) || 0;
  if (!change) return;
  if (change > 0) {
    const tz = readShopTimezone(db);
    // Prefer landing surplus stock on a non-expired batch — piling it onto an
    // already-expired FEFO head would keep good stock "behind" expired stock.
    const inStock = getProductBatches(db, productId, { inStockOnly: true });
    const sellableHead = inStock.find(
      (b) => !isMissingExpiry(b.expiryDate) && !isExpiredProduct(b.expiryDate, new Date(), tz)
    );
    const head = sellableHead
      ? { id: sellableHead.id, batch_no: sellableHead.batchNo, expiry_date: sellableHead.expiryDate }
      : getFefoHeadBatch(db, productId);
    if (head?.id) {
      db.prepare(
        `UPDATE product_batches SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`
      ).run(change, head.id);
      syncProductFromBatches(db, productId);
      return;
    }
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    const explicitExp =
      typeof expiryDate === 'string' && expiryDate.trim() ? expiryDate.trim() : '';
    const exp = explicitExp || product?.expiry_date || null;
    if (isMissingExpiry(exp) || (!explicitExp && isExpiredProduct(exp, new Date(), tz))) {
      throw new Error(
        `Expiry date required to add stock for ${product?.name || 'item'}`
      );
    }
    const bn = String(batchNo || '').trim();
    const synthetic = !bn || /^(ADJ|EXP-DIS|RTN)$/i.test(bn);
    addBatchStock(db, {
      productId,
      batchNo: synthetic ? product?.batch_no || '' : bn,
      expiryDate: exp,
      quantity: change,
      costPrice: costPrice || product?.cost_price || 0,
    });
    return;
  }
  if (preferExpiredFirst) {
    deductFefoExpiredFirst(db, productId, Math.abs(change));
  } else {
    deductFefo(db, productId, Math.abs(change));
  }
}

/** For physical count shortages — burn expired/missing-expiry before good stock. */
export function deductFefoExpiredFirst(db, productId, quantityNeeded) {
  const need = Math.max(0, Number(quantityNeeded) || 0);
  if (need <= 0) return [];

  ensureBatchesFromProduct(db, productId);

  const rawBatches = db
    .prepare(
      `SELECT * FROM product_batches
       WHERE product_id = ? AND (quantity > 0 OR loose_qty > 0)
       ORDER BY
         CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END,
         expiry_date ASC,
         created_at ASC`
    )
    .all(productId);
  const tz = readShopTimezone(db);
  const expired = [];
  const good = [];
  for (const batch of rawBatches) {
    if (isMissingExpiry(batch.expiry_date) || isExpiredProduct(batch.expiry_date, new Date(), tz)) {
      expired.push(batch);
    } else {
      good.push(batch);
    }
  }
  const batches = [...expired, ...good];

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
        const pack =
          resolveUnitsPerPack(db.prepare('SELECT * FROM products WHERE id = ?').get(pid)) || 1;
        const targetUnits =
          (Number(target.quantity) || 0) * pack + (Number(target.loose_qty) || 0);
        const srcUnits = qty * pack + loose;
        const targetCost = Number(target.cost_price) || 0;
        const srcCost = Number(s.cost_price) || 0;
        const blended =
          targetUnits + srcUnits > 0
            ? Math.round(
                ((targetUnits * targetCost + srcUnits * srcCost) / (targetUnits + srcUnits)) * 10000
              ) / 10000
            : srcCost || targetCost;
        db.prepare(
          `UPDATE product_batches SET
             quantity = quantity + ?,
             loose_qty = COALESCE(loose_qty, 0) + ?,
             cost_price = ?,
             updated_at = datetime('now')
           WHERE id = ?`
        ).run(qty, loose, blended, target.id);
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
