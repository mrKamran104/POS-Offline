/**
 * IMEI / serial handset units for mobile shop edition.
 */

import { randomUUID } from 'crypto';

export function normalizeImei(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function normalizeModelKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_.]/g, '')
    .slice(0, 80);
}

export function parseCompatibleModels(raw) {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((v) => normalizeModelKey(v)).filter(Boolean))];
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return [...new Set(parsed.map((v) => normalizeModelKey(v)).filter(Boolean))];
      }
    } catch {
      // comma-separated fallback
      return [
        ...new Set(
          raw
            .split(/[,;|]/)
            .map((v) => normalizeModelKey(v))
            .filter(Boolean)
        ),
      ];
    }
  }
  return [];
}

export function stringifyCompatibleModels(list) {
  return JSON.stringify(parseCompatibleModels(list));
}

export function mapProductUnit(row) {
  if (!row) return null;
  return {
    id: row.id,
    productId: row.product_id,
    imei: row.imei,
    serial: row.serial || '',
    status: row.status || 'in_stock',
    costPrice: Number(row.cost_price) || 0,
    purchaseId: row.purchase_id || undefined,
    invoiceId: row.invoice_id || undefined,
    soldAt: row.sold_at || undefined,
    createdAt: row.created_at,
    productName: row.product_name || undefined,
    productSku: row.product_sku || undefined,
  };
}

export function countInStockUnits(db, productId) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS c FROM product_units WHERE product_id = ? AND status = 'in_stock'`
    )
    .get(productId);
  return Number(row?.c) || 0;
}

/** Keep products.stock in sync with in-stock IMEI units when track_imei is on. */
export function syncProductStockFromUnits(db, productId) {
  const product = db.prepare('SELECT id, track_imei FROM products WHERE id = ?').get(productId);
  if (!product || !Number(product.track_imei)) return;
  const stock = countInStockUnits(db, productId);
  db.prepare(
    `UPDATE products SET stock = ?, loose_qty = 0, updated_at = datetime('now') WHERE id = ?`
  ).run(stock, productId);
}

export function listProductUnits(db, productId, { status } = {}) {
  if (status) {
    return db
      .prepare(
        `SELECT * FROM product_units WHERE product_id = ? AND status = ? ORDER BY created_at DESC`
      )
      .all(productId, status)
      .map(mapProductUnit);
  }
  return db
    .prepare(`SELECT * FROM product_units WHERE product_id = ? ORDER BY created_at DESC`)
    .all(productId)
    .map(mapProductUnit);
}

export function findUnitByImei(db, imei) {
  const key = normalizeImei(imei);
  if (!key) return null;
  const row = db
    .prepare(
      `SELECT u.*, p.name AS product_name, p.sku AS product_sku, p.track_imei
       FROM product_units u
       JOIN products p ON p.id = u.product_id
       WHERE u.imei = ?`
    )
    .get(key);
  return row ? mapProductUnit(row) : null;
}

export function addProductUnit(db, { productId, imei, serial, costPrice }) {
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) throw new Error('Item not found');
  if (!Number(product.track_imei)) {
    throw new Error('This item does not track IMEI — turn on Track IMEI first');
  }
  const imeiKey = normalizeImei(imei);
  if (imeiKey.length < 8) {
    throw new Error('Enter a valid IMEI (at least 8 characters)');
  }
  const clash = db.prepare('SELECT id, product_id FROM product_units WHERE imei = ?').get(imeiKey);
  if (clash) {
    throw new Error(`IMEI ${imeiKey} already exists in stock`);
  }
  const id = randomUUID();
  const cost =
    costPrice != null && Number.isFinite(Number(costPrice))
      ? Number(costPrice)
      : Number(product.cost_price) || 0;
  db.prepare(
    `INSERT INTO product_units (id, product_id, imei, serial, status, cost_price)
     VALUES (?, ?, ?, ?, 'in_stock', ?)`
  ).run(id, productId, imeiKey, String(serial || '').trim(), cost);
  syncProductStockFromUnits(db, productId);
  return mapProductUnit(db.prepare('SELECT * FROM product_units WHERE id = ?').get(id));
}

export function deleteProductUnit(db, unitId) {
  const row = db.prepare('SELECT * FROM product_units WHERE id = ?').get(unitId);
  if (!row) throw new Error('IMEI unit not found');
  if (row.status !== 'in_stock') {
    throw new Error('Only in-stock IMEI units can be removed');
  }
  db.prepare('DELETE FROM product_units WHERE id = ?').run(unitId);
  syncProductStockFromUnits(db, row.product_id);
  return true;
}

/**
 * Sell one IMEI unit for a track_imei product. Qty on the line must be 1.
 * Returns { unitId, imei, costPrice } for the invoice line.
 */
export function sellProductUnit(db, { productId, unitId, imei, invoiceId }) {
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) throw new Error('Item not found');
  if (!Number(product.track_imei)) {
    throw new Error(`${product.name} is not an IMEI-tracked phone`);
  }

  let unit = null;
  if (unitId) {
    unit = db.prepare('SELECT * FROM product_units WHERE id = ?').get(unitId);
  } else if (imei) {
    unit = db
      .prepare('SELECT * FROM product_units WHERE imei = ? AND product_id = ?')
      .get(normalizeImei(imei), productId);
  }
  if (!unit) {
    throw new Error(`Select / scan IMEI for ${product.name}`);
  }
  if (unit.product_id !== productId) {
    throw new Error('IMEI does not belong to this product');
  }
  if (unit.status !== 'in_stock') {
    throw new Error(`IMEI ${unit.imei} is not available (status: ${unit.status})`);
  }

  db.prepare(
    `UPDATE product_units SET status = 'sold', invoice_id = ?, sold_at = datetime('now') WHERE id = ?`
  ).run(invoiceId || null, unit.id);
  syncProductStockFromUnits(db, productId);

  return {
    unitId: unit.id,
    imei: unit.imei,
    costPrice: Number(unit.cost_price) || Number(product.cost_price) || 0,
  };
}

/** Restore IMEI to stock (sale reverse / return). */
export function restoreProductUnit(db, unitId) {
  const unit = db.prepare('SELECT * FROM product_units WHERE id = ?').get(unitId);
  if (!unit) return false;
  if (unit.status !== 'sold') return false;
  db.prepare(
    `UPDATE product_units SET status = 'in_stock', invoice_id = NULL, sold_at = NULL WHERE id = ?`
  ).run(unitId);
  syncProductStockFromUnits(db, unit.product_id);
  return true;
}

export function listDistinctModelKeys(db) {
  const rows = db
    .prepare(
      `SELECT DISTINCT model_key AS model_key FROM products
       WHERE model_key IS NOT NULL AND TRIM(model_key) != ''
       ORDER BY model_key COLLATE NOCASE`
    )
    .all();
  return rows.map((r) => r.model_key).filter(Boolean);
}
