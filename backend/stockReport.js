import { toExpiryKey, isMissingExpiry } from './expiry.js';
import { shopTodayKey, calendarDateKey, toDateKeyInTz } from './utils/dateKey.js';
import { getDefaultReorderLevel, isProductLowStock, resolveReorderLevel } from './stockAlerts.js';
import { isBatchInventoryEnabledFromTemplate } from './templateConfig.js';
import { resolveUnitsPerPack, productTabletsAvailable } from './looseStock.js';
import { queryRaw } from './utils/rawSql.js';

function daysBetweenKeys(fromKey, toKey) {
  const parse = (k) => {
    const m = String(k || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const a = parse(fromKey);
  const b = parse(toKey);
  if (a == null || b == null) return null;
  return Math.max(0, Math.round((b - a) / 86400000));
}

function parseDocItems(raw) {
  try {
    const items = JSON.parse(raw || '[]');
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

async function loadLastSaleByProduct(prisma, tz) {
  const invoices = await queryRaw(prisma, 'SELECT items, created_at FROM invoices');
  const lastSaleByProduct = new Map();
  for (const inv of invoices) {
    const at = inv.created_at;
    const key = toDateKeyInTz(at, tz);
    if (!key) continue;
    for (const item of parseDocItems(inv.items)) {
      const pid = item.productId;
      if (!pid) continue;
      const prev = lastSaleByProduct.get(pid);
      if (!prev || key > prev.key || (key === prev.key && String(at) > String(prev.at))) {
        lastSaleByProduct.set(pid, { at, key });
      }
    }
  }
  return lastSaleByProduct;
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

function withTradeFields(row, { lastSaleByProduct, lastSupplierByProduct, todayKey, filter, sinceKey }) {
  const pid = row.productId || row.id;
  const sale = lastSaleByProduct.get(pid);
  const sup = lastSupplierByProduct.get(pid);
  const lastSaleDate = sale?.key || null;
  const soldRecently = Boolean(lastSaleDate && lastSaleDate >= sinceKey);
  const onHand = !row.out;
  return {
    ...row,
    supplierName: sup?.name || '',
    supplierId: sup?.id || '',
    lastSaleAt: sale?.at || null,
    lastSaleDate,
    idleDays: daysBetweenKeys(lastSaleDate, todayKey),
    dead: filter === 'dead' ? onHand && !soldRecently : row.dead,
  };
}

function mapProductRow(p, { defaultReorder, todayKey, soonKey }) {
  const strips = Number(p.stock) || 0;
  const loose = Number(p.loose_qty) || 0;
  const pack = resolveUnitsPerPack(p) || 0;
  const tablets = pack > 1 ? productTabletsAvailable(p, pack) : strips;
  const cost = Number(p.cost_price) || 0;
  const sell = Number(p.selling_price) || 0;
  const expiryRaw = toExpiryKey(p.expiry_date);
  const expired = Boolean(expiryRaw && expiryRaw < todayKey);
  const onHand = tablets > 0;
  const expiring = Boolean(expiryRaw) && !expired && expiryRaw <= soonKey && onHand;
  const missingExpiry = onHand && isMissingExpiry(p.expiry_date);
  const stripEquiv = pack > 1 ? tablets / pack : strips;
  return {
    id: p.id,
    productId: p.id,
    name: p.name,
    sku: p.sku || '',
    barcode: p.barcode || '',
    category: p.category || '',
    company: p.company || '',
    unit: p.unit || '',
    location: p.location || '',
    stock: strips,
    looseQty: loose,
    unitsPerPack: pack > 1 ? pack : 0,
    costPrice: cost,
    sellingPrice: sell,
    stockValue: stripEquiv * cost,
    retailValue: stripEquiv * sell,
    reorderLevel: resolveReorderLevel(p.reorder_level, defaultReorder),
    low: isProductLowStock(strips, p.reorder_level, defaultReorder, loose, pack),
    out: tablets <= 0,
    dead: false,
    expiryDate: expiryRaw,
    expired,
    expiring,
    missingExpiry,
    batchNo: p.batch_no || '',
  };
}

function mapBatchRow(r, { defaultReorder, todayKey, soonKey }) {
  const strips = Number(r.quantity) || 0;
  const loose = Number(r.loose_qty) || 0;
  const pack = resolveUnitsPerPack(r) || 0;
  const productStrips = Number(r.product_stock) || 0;
  const productLoose = Number(r.product_loose) || 0;
  const productTablets =
    pack > 1 ? productStrips * pack + productLoose : productStrips;
  const batchTablets = pack > 1 ? strips * pack + loose : strips;
  const cost = Number(r.cost_price) || 0;
  const sell = Number(r.selling_price) || 0;
  const expiryRaw = toExpiryKey(r.expiry_date);
  const expired = Boolean(expiryRaw && expiryRaw < todayKey);
  const onHand = batchTablets > 0;
  const expiring = Boolean(expiryRaw) && !expired && expiryRaw <= soonKey && onHand;
  const missingExpiry = onHand && isMissingExpiry(r.expiry_date);
  const stripEquiv = pack > 1 ? batchTablets / pack : strips;
  return {
    id: r.batch_id,
    productId: r.id,
    name: r.name,
    sku: r.sku || '',
    barcode: r.barcode || '',
    category: r.category || '',
    company: r.company || '',
    unit: r.unit || '',
    location: r.location || '',
    stock: strips,
    looseQty: loose,
    unitsPerPack: pack > 1 ? pack : 0,
    costPrice: cost,
    sellingPrice: sell,
    stockValue: stripEquiv * cost,
    retailValue: stripEquiv * sell,
    reorderLevel: resolveReorderLevel(r.reorder_level, defaultReorder),
    low: isProductLowStock(productStrips, r.reorder_level, defaultReorder, productLoose, pack),
    out: productTablets <= 0,
    dead: false,
    expiryDate: expiryRaw,
    expired,
    expiring,
    missingExpiry,
    batchNo: r.batch_no || '',
  };
}

const BATCH_LEVEL_FILTERS = new Set(['expired', 'expiring', 'missingExpiry']);

export async function buildStockReport(
  prisma,
  { filter = 'all', deadDays = 90, expiryDays = 30, canViewCost = true, tpl, shopTz } = {}
) {
  const defaultReorder = getDefaultReorderLevel(tpl);
  const batchMode = isBatchInventoryEnabledFromTemplate(tpl);
  const tz = shopTz || 'Asia/Karachi';
  const todayKey = shopTodayKey(tz);
  const today = new Date(`${todayKey}T12:00:00`);
  const soonLimit = new Date(today);
  soonLimit.setDate(soonLimit.getDate() + expiryDays);
  const soonKey = calendarDateKey(soonLimit, tz);
  const since = new Date(today);
  since.setDate(since.getDate() - deadDays);
  const sinceKey = calendarDateKey(since, tz);

  const [lastSaleByProduct, lastSupplierByProduct] = await Promise.all([
    loadLastSaleByProduct(prisma, tz),
    loadLastSupplierByProduct(prisma),
  ]);

  const ctx = { defaultReorder, todayKey, soonKey };
  const trade = { lastSaleByProduct, lastSupplierByProduct, todayKey, filter, sinceKey };
  let rows;

  if (batchMode && BATCH_LEVEL_FILTERS.has(filter)) {
    const batchRows = await queryRaw(
      prisma,
      `SELECT b.id AS batch_id, b.batch_no, b.expiry_date, b.quantity, b.loose_qty, b.cost_price,
              p.id, p.name, p.sku, p.barcode, p.category, p.company, p.unit, p.location, p.selling_price, p.reorder_level,
              p.stock AS product_stock, p.loose_qty AS product_loose, p.units_per_pack, p.pack_size
       FROM product_batches b
       JOIN products p ON p.id = b.product_id
       WHERE b.quantity > 0 OR COALESCE(b.loose_qty, 0) > 0
       ORDER BY LOWER(p.name), b.expiry_date ASC, b.created_at ASC`
    );
    rows = batchRows.map((r) => withTradeFields(mapBatchRow(r, ctx), trade));
  } else {
    const products = await queryRaw(prisma, 'SELECT * FROM products ORDER BY LOWER(name)');
    rows = products.map((p) => withTradeFields(mapProductRow(p, ctx), trade));
  }

  if (filter === 'low') rows = rows.filter((r) => r.low && !r.out);
  if (filter === 'out') rows = rows.filter((r) => r.out);
  if (filter === 'in') rows = rows.filter((r) => !r.out);
  if (filter === 'dead') rows = rows.filter((r) => r.dead);
  if (filter === 'expired') {
    rows = rows.filter((r) => r.expired && ((Number(r.stock) || 0) > 0 || (Number(r.looseQty) || 0) > 0));
  }
  if (filter === 'missingExpiry') rows = rows.filter((r) => r.missingExpiry);
  if (filter === 'expiring') {
    rows = rows.filter((r) => r.expiring);
    rows.sort((a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || '')));
  }

  const totals = rows.reduce(
    (acc, r) => {
      const pack = Number(r.unitsPerPack) || 0;
      const tabs =
        pack > 1
          ? (Number(r.stock) || 0) * pack + (Number(r.looseQty) || 0)
          : Number(r.stock) || 0;
      acc.qty += pack > 1 ? tabs / pack : Number(r.stock) || 0;
      acc.stockValue += r.stockValue;
      acc.retailValue += r.retailValue;
      return acc;
    },
    { qty: 0, stockValue: 0, retailValue: 0 }
  );

  if (!canViewCost) {
    for (const r of rows) {
      delete r.costPrice;
      delete r.stockValue;
    }
    totals.stockValue = undefined;
  }

  return { filter, deadDays, expiryDays, rows, totals, count: rows.length };
}
