/**
 * Loose tablet sales — strips + open tablets (Pakistan pharmacy counter).
 */
import { isExpiredProduct } from './expiry.js';
import { readShopTimezone } from './dateKey.js';

export function resolveUnitsPerPack(product) {
  const explicit = Number(product?.units_per_pack ?? product?.unitsPerPack) || 0;
  if (explicit > 1) return Math.floor(explicit);
  const unit = String(product?.unit || '').toLowerCase();
  if (unit !== 'strip' && unit !== 'tablet' && unit !== 'loose') return 0;
  const s = String((product?.pack_size ?? product?.packSize) || '').trim();
  const m = s.match(/^(\d+)\s*'?s?\s*$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 1 ? Math.floor(n) : 0;
}

export function isLooseCapableProduct(product) {
  return resolveUnitsPerPack(product) > 1;
}

export function saleQtyToTablets(qty, saleUnit, pack) {
  const q = Number(qty) || 0;
  if (q <= 0 || pack <= 0) return q;
  return saleUnit === 'strip' ? q * pack : q;
}

export function formatLooseStockDisplay(strips, looseQty, pack, unit = 'Strip') {
  const s = Math.max(0, Math.floor(Number(strips) || 0));
  const lo = Math.max(0, Math.round((Number(looseQty) || 0) * 100) / 100);
  if (pack <= 1) return `${s} ${unit}`;
  if (s > 0 && lo > 0) return `${s} Str + ${lo} Tab`;
  if (s > 0) return `${s} Str`;
  if (lo > 0) return `${lo} Tab`;
  return '0';
}

export function batchTabletsAvailable(batch, pack) {
  const strips = Number(batch.quantity) || 0;
  const loose = Number(batch.loose_qty ?? batch.looseQty) || 0;
  return strips * pack + loose;
}

export function productTabletsAvailable(product, pack) {
  const strips = Number(product.stock) || 0;
  const loose = Number(product.loose_qty ?? product.looseQty) || 0;
  return strips * pack + loose;
}

/** Deduct tablets from one batch row (opens strips when needed). Returns tablets taken. */
export function deductTabletsFromBatchRow(db, batch, pack, tabletsNeeded) {
  let need = Math.max(0, Number(tabletsNeeded) || 0);
  if (need <= 0) return 0;

  let loose = Number(batch.loose_qty) || 0;
  let strips = Number(batch.quantity) || 0;
  let taken = 0;

  while (need > 0) {
    if (loose > 0) {
      const use = Math.min(need, loose);
      loose -= use;
      need -= use;
      taken += use;
      continue;
    }
    if (strips > 0 && pack > 0) {
      strips -= 1;
      loose += pack;
      continue;
    }
    break;
  }

  if (taken <= 0) return 0;

  db.prepare(
    `UPDATE product_batches SET quantity = ?, loose_qty = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(strips, loose, batch.id);

  return taken;
}

export function deductTabletsFromBatch(db, batchId, tabletsNeeded, pack) {
  const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batchId);
  if (!batch) throw new Error('Batch not found');
  const avail = batchTabletsAvailable(batch, pack);
  const need = Math.max(0, Number(tabletsNeeded) || 0);
  if (avail < need) throw new Error('Insufficient batch stock for selected batch');
  const taken = deductTabletsFromBatchRow(db, batch, pack, need);
  if (taken < need) throw new Error('Insufficient batch stock for selected batch');
  return [
    {
      batchId: batch.id,
      batchNo: batch.batch_no || '',
      expiryDate: batch.expiry_date || null,
      qty: taken,
      costPrice: Number(batch.cost_price) || 0,
      saleUnit: 'loose',
    },
  ];
}

export function deductTabletsFefo(db, productId, tabletsNeeded, pack) {
  const need = Math.max(0, Number(tabletsNeeded) || 0);
  if (need <= 0) return [];

  const rawBatches = db
    .prepare(
      `SELECT * FROM product_batches
       WHERE product_id = ?
         AND (quantity > 0 OR loose_qty > 0)
       ORDER BY
         CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END,
         expiry_date ASC,
         created_at ASC`
    )
    .all(productId);

  // Same rule as deductFefo: consume good (non-expired) stock before ever
  // touching an expired batch, even if the expired one is earliest by expiry.
  const tz = readShopTimezone(db);
  const nonExpired = [];
  const expired = [];
  for (const b of rawBatches) {
    (isExpiredProduct(b.expiry_date, new Date(), tz) ? expired : nonExpired).push(b);
  }
  const batches = [...nonExpired, ...expired];

  let remaining = need;
  const allocations = [];

  for (const batch of batches) {
    if (remaining <= 0) break;
    const fresh = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batch.id);
    if (!fresh) continue;
    const avail = batchTabletsAvailable(fresh, pack);
    if (avail <= 0) continue;
    const take = Math.min(remaining, avail);
    const got = deductTabletsFromBatchRow(db, fresh, pack, take);
    if (got <= 0) continue;
    allocations.push({
      batchId: fresh.id,
      batchNo: fresh.batch_no || '',
      expiryDate: fresh.expiry_date || null,
      qty: got,
      costPrice: Number(fresh.cost_price) || 0,
      saleUnit: 'loose',
    });
    remaining -= got;
  }

  if (remaining > 0) {
    throw new Error('Insufficient batch stock for sale');
  }

  return allocations;
}

/**
 * Deduct tablet-equivalent qty from product-level strip+loose stock.
 * Concurrent-safe: re-reads DB, then CAS-updates with expected stock/loose;
 * retries if another sale won the race (same class of bug as pack≤1
 * `UPDATE … AND stock >= ?` + changes check).
 */
export function deductTabletsFromProduct(db, product, tabletsNeeded, pack) {
  const need = Math.max(0, Number(tabletsNeeded) || 0);
  if (need <= 0) return;

  const productId = product?.id;
  if (!productId) throw new Error('Product required for stock deduction');

  const packN = Math.max(0, Math.floor(Number(pack) || 0));
  if (packN <= 1) {
    throw new Error('deductTabletsFromProduct requires unitsPerPack > 1');
  }

  const maxAttempts = 8;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const fresh = db
      .prepare('SELECT id, stock, loose_qty FROM products WHERE id = ?')
      .get(productId);
    if (!fresh) throw new Error('Product not found');

    const strips = Number(fresh.stock) || 0;
    const loose = Number(fresh.loose_qty) || 0;
    if (strips * packN + loose < need) {
      throw new Error('Insufficient stock for sale');
    }

    let remaining = need;
    let newStrips = strips;
    let newLoose = loose;
    while (remaining > 0) {
      if (newLoose > 0) {
        const use = Math.min(remaining, newLoose);
        newLoose -= use;
        remaining -= use;
        continue;
      }
      if (newStrips > 0) {
        newStrips -= 1;
        newLoose += packN;
        continue;
      }
      throw new Error('Insufficient stock for sale');
    }

    const result = db
      .prepare(
        `UPDATE products SET stock = ?, loose_qty = ?, updated_at = datetime('now')
         WHERE id = ? AND stock = ? AND COALESCE(loose_qty, 0) = ?`
      )
      .run(newStrips, newLoose, productId, strips, loose);

    if (result.changes) return;
    // Another writer changed stock/loose between read and write — retry.
  }

  throw new Error('Insufficient stock for sale');
}

export function restoreTabletsToBatch(db, batchId, tablets, pack) {
  const qty = Math.max(0, Number(tablets) || 0);
  if (qty <= 0 || !batchId) return;
  const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batchId);
  if (!batch) return;

  let loose = (Number(batch.loose_qty) || 0) + qty;
  let strips = Number(batch.quantity) || 0;

  if (pack > 1) {
    while (loose >= pack) {
      loose -= pack;
      strips += 1;
    }
  }

  db.prepare(
    `UPDATE product_batches SET quantity = ?, loose_qty = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(strips, loose, batchId);
}

export function restoreTabletsToProduct(db, productId, tablets, pack) {
  const qty = Math.max(0, Number(tablets) || 0);
  if (qty <= 0) return;
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) return;

  let loose = (Number(product.loose_qty) || 0) + qty;
  let strips = Number(product.stock) || 0;

  if (pack > 1) {
    while (loose >= pack) {
      loose -= pack;
      strips += 1;
    }
  }

  db.prepare(
    `UPDATE products SET stock = ?, loose_qty = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(strips, loose, productId);
}

/** Sync product.stock (strips) + loose_qty from batches. */
export function syncProductLooseFromBatches(db, productId, pack) {
  const rows = db
    .prepare(`SELECT quantity, loose_qty FROM product_batches WHERE product_id = ?`)
    .all(productId);
  let strips = 0;
  let loose = 0;
  for (const r of rows) {
    strips += Number(r.quantity) || 0;
    loose += Number(r.loose_qty) || 0;
  }
  if (pack > 1 && loose >= pack) {
    strips += Math.floor(loose / pack);
    loose = loose % pack;
  }
  db.prepare(
    `UPDATE products SET stock = ?, loose_qty = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(Math.max(0, strips), Math.max(0, loose), productId);
  return { strips, loose };
}

export function pickSaleUnit(item, product) {
  if (item?.saleUnit === 'strip' || item?.saleUnit === 'loose') return item.saleUnit;
  // Default strip when unset — safer for quoted catalog (strip) prices
  return 'strip';
}
