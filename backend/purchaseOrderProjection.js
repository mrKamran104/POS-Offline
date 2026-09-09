/**
 * Sales-velocity PO projection — suggest order qty from recent sales minus stock and open POs.
 * Internal math uses base pieces; suggestQty is packs when pack size > 1 (purchase unit).
 */

import { resolveUnitsPerPack, saleQtyToTablets, pickSaleUnit } from './looseStock.js';
import { parsePoItems, remainingPoQty } from './purchaseOrderHelpers.js';
import { shopTodayKey, addCalendarDays, shopRangeWhereSql } from './utils/dateKey.js';
import { queryRaw } from './utils/rawSql.js';

function parseDocItems(raw) {
  try {
    const items = JSON.parse(raw || '[]');
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

function saleLineBaseQty(item, product) {
  const qty = Number(item.quantity) || 0;
  if (qty <= 0) return 0;
  const pack = resolveUnitsPerPack(product) || Number(item.unitsPerPack) || 0;
  if (pack <= 1) return qty;
  return saleQtyToTablets(qty, pickSaleUnit(item, product), pack);
}

async function loadProductPackMap(prisma) {
  const products = await queryRaw(
    prisma,
    'SELECT id, units_per_pack, pack_size, unit FROM products'
  );
  return new Map(products.map((p) => [p.id, p]));
}

async function loadSalesByProduct(prisma, fromKey, toKey, timeZone) {
  const sold = new Map();
  const productById = await loadProductPackMap(prisma);
  const { clauses, params } = shopRangeWhereSql(fromKey, toKey, timeZone, 'created_at');
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const invoices = await queryRaw(
    prisma,
    `SELECT items FROM invoices ${whereSql}`,
    ...params
  );
  for (const inv of invoices) {
    for (const item of parseDocItems(inv.items)) {
      const pid = item.productId;
      if (!pid) continue;
      const qty = saleLineBaseQty(item, productById.get(pid) || item);
      if (qty <= 0) continue;
      sold.set(pid, (sold.get(pid) || 0) + qty);
    }
  }

  const returns = await queryRaw(
    prisma,
    `SELECT items FROM returns ${whereSql}`,
    ...params
  );
  for (const row of returns) {
    for (const item of parseDocItems(row.items)) {
      const pid = item.productId;
      if (!pid) continue;
      const qty = saleLineBaseQty(item, productById.get(pid) || item);
      if (qty <= 0) continue;
      sold.set(pid, Math.max(0, (sold.get(pid) || 0) - qty));
    }
  }

  return sold;
}

async function loadOnOrderByProduct(prisma) {
  /** Remaining open-PO qty in packs (purchase unit). */
  const onOrderPacks = new Map();
  const pos = await queryRaw(
    prisma,
    `SELECT items FROM purchase_orders WHERE status IN ('open', 'partial')`
  );
  for (const po of pos) {
    for (const line of parsePoItems(po.items)) {
      const pid = line.productId;
      if (!pid) continue;
      const rem = remainingPoQty(line);
      if (rem <= 0) continue;
      onOrderPacks.set(pid, (onOrderPacks.get(pid) || 0) + rem);
    }
  }
  return onOrderPacks;
}

async function loadLastSupplierByProduct(prisma) {
  const purchases = await queryRaw(
    prisma,
    'SELECT items, created_at, supplier_id, supplier_name FROM purchases'
  );
  const lastSupplierByProduct = new Map();
  for (const p of purchases) {
    const at = p.created_at;
    const name = String(p.supplier_name || '').trim();
    const id = String(p.supplier_id || '').trim();
    if (!name && !id) continue;
    for (const item of parseDocItems(p.items)) {
      const pid = item.productId;
      if (!pid) continue;
      const prev = lastSupplierByProduct.get(pid);
      if (!prev || String(at) > String(prev.at)) {
        lastSupplierByProduct.set(pid, { at, name, id });
      }
    }
  }
  return lastSupplierByProduct;
}

function onHandBaseQty(product) {
  return Number(product.stock) || 0;
}

/**
 * @param {object} prisma
 * @param {{ lookbackDays?: number, coverDays?: number, timeZone?: string, onlyWithSales?: boolean }} opts
 */
export async function buildPurchaseOrderProjection(
  prisma,
  { lookbackDays = 15, coverDays = 15, timeZone = 'Asia/Karachi', onlyWithSales = true } = {}
) {
  const lookback = Math.max(1, Math.min(365, Math.floor(Number(lookbackDays) || 15)));
  const cover = Math.max(1, Math.min(365, Math.floor(Number(coverDays) || 15)));
  const todayKey = shopTodayKey(timeZone);
  const fromKey = addCalendarDays(todayKey, -(lookback - 1));

  const [products, soldByProduct, onOrderPacksByProduct, lastSupplierByProduct] = await Promise.all([
    queryRaw(prisma, 'SELECT * FROM products ORDER BY LOWER(name)'),
    loadSalesByProduct(prisma, fromKey, todayKey, timeZone),
    loadOnOrderByProduct(prisma),
    loadLastSupplierByProduct(prisma),
  ]);

  const rows = [];
  for (const p of products) {
    const soldPcs = soldByProduct.get(p.id) || 0;
    if (onlyWithSales && soldPcs <= 0) continue;

    const pack = resolveUnitsPerPack(p) || 0;
    const onHandPcs = onHandBaseQty(p);
    const onOrderPacks = onOrderPacksByProduct.get(p.id) || 0;
    const onOrderPcs = pack > 1 ? onOrderPacks * pack : onOrderPacks;
    const avgDailyPcs = soldPcs / lookback;
    const targetPcs = avgDailyPcs * cover;
    const needPcs = Math.max(0, targetPcs - onHandPcs - onOrderPcs);
    // Suggest in purchase units (packs when pack size set).
    const suggestQty =
      pack > 1 ? Math.ceil(needPcs / pack) : Math.ceil(needPcs);
    if (suggestQty <= 0) continue;

    const sup = lastSupplierByProduct.get(p.id);
    rows.push({
      productId: p.id,
      productName: p.name,
      sku: p.sku || '',
      stock: Math.round(onHandPcs * 100) / 100,
      soldInPeriod: Math.round(soldPcs * 100) / 100,
      avgDaily: Math.round(avgDailyPcs * 1000) / 1000,
      onOrder: Math.round(onOrderPacks * 100) / 100,
      coverDays: cover,
      suggestQty,
      tradePrice: Number(p.cost_price) || 0,
      unitsPerPack: pack > 1 ? pack : undefined,
      supplierId: sup?.id || '',
      supplierName: sup?.name || '',
    });
  }

  rows.sort((a, b) => b.soldInPeriod - a.soldInPeriod);

  const bySupplier = new Map();
  for (const row of rows) {
    const key = row.supplierId || '__none__';
    if (!bySupplier.has(key)) {
      bySupplier.set(key, {
        supplierId: row.supplierId || null,
        supplierName: row.supplierName || 'No supplier history',
        items: [],
        subtotal: 0,
      });
    }
    const g = bySupplier.get(key);
    g.items.push(row);
    g.subtotal += row.suggestQty * row.tradePrice;
  }

  const groups = [...bySupplier.values()]
    .map((g) => ({
      ...g,
      subtotal: Math.round(g.subtotal * 100) / 100,
      itemCount: g.items.length,
    }))
    .sort((a, b) => b.itemCount - a.itemCount);

  return {
    from: fromKey,
    to: todayKey,
    lookbackDays: lookback,
    coverDays: cover,
    onlyWithSales: Boolean(onlyWithSales),
    rows,
    rowCount: rows.length,
    groups,
    groupCount: groups.length,
  };
}
