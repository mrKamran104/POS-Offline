import { toExpiryKey } from './expiry.js';
import { shopTodayKey, calendarDateKey } from './utils/dateKey.js';
import { getDefaultReorderLevel, resolveReorderLevel, isProductLowStock } from './stockAlerts.js';
import { isBatchInventoryEnabledFromTemplate } from './templateConfig.js';
import { resolveUnitsPerPack, productTabletsAvailable, fromBaseQty } from './looseStock.js';
import { queryRaw } from './utils/rawSql.js';

function expiryKey(raw) {
  return toExpiryKey(raw);
}

function mapInsightRow(base) {
  return {
    productId: base.productId,
    name: base.name,
    sku: base.sku || '',
    stock: Number(base.stock) || 0,
    looseQty: Number(base.looseQty) || 0,
    unitsPerPack: Number(base.unitsPerPack) || undefined,
    batchNo: base.batchNo || '',
    expiryDate: base.expiryDate || null,
    daysUntilExpiry: base.daysUntilExpiry ?? null,
  };
}

export async function computeStockInsights(
  prisma,
  { suggestionLimit = 100, tpl, shopTz } = {}
) {
  const trackExpiry = Boolean(tpl?.showBatchExpiry);
  const expiryWarnDays = Math.max(0, Number(tpl?.expiryWarnDays) || 30);
  const defaultReorder = getDefaultReorderLevel(tpl);
  const batchMode = isBatchInventoryEnabledFromTemplate(tpl);

  const tz = shopTz || 'Asia/Karachi';
  const todayKey = shopTodayKey(tz);
  const today = new Date(`${todayKey}T12:00:00`);
  const weekEnd = new Date(today);
  weekEnd.setDate(weekEnd.getDate() + 7);
  const weekKey = calendarDateKey(weekEnd, tz);
  const warnEnd = new Date(today);
  warnEnd.setDate(warnEnd.getDate() + expiryWarnDays);
  const warnKey = calendarDateKey(warnEnd, tz);

  const counts = {
    low: 0,
    out: 0,
    expired: 0,
    expiring: 0,
    expiringThisWeek: 0,
    missingExpiry: 0,
  };

  const expiredRows = [];
  const expiringRows = [];
  const expiringProductIds = new Set();

  if (trackExpiry && batchMode) {
    const batches = await queryRaw(
      prisma,
      `SELECT b.batch_no, b.expiry_date, b.quantity, b.loose_qty,
              p.id AS product_id, p.name, p.sku, p.stock, p.loose_qty AS product_loose, p.units_per_pack, p.pack_size, p.unit
       FROM product_batches b
       JOIN products p ON p.id = b.product_id
       WHERE b.quantity > 0`
    );

    for (const row of batches) {
      const key = expiryKey(row.expiry_date);
      const pack = resolveUnitsPerPack(row) || 0;
      const pcs = Number(row.quantity) || 0;
      const split = pack > 1 ? fromBaseQty(pcs, pack) : { strips: pcs, loose: 0 };
      if (!key) {
        counts.missingExpiry += 1;
        continue;
      }
      const expiry = new Date(`${key}T00:00:00`);
      const days = Math.round((expiry.getTime() - today.getTime()) / 86400000);
      const base = mapInsightRow({
        productId: row.product_id,
        name: row.name,
        sku: row.sku,
        stock: split.strips,
        looseQty: split.loose,
        unitsPerPack: pack > 1 ? pack : undefined,
        batchNo: row.batch_no,
        expiryDate: key,
        daysUntilExpiry: days,
      });

      if (key < todayKey) {
        counts.expired += 1;
        if (expiredRows.length < 10) expiredRows.push(base);
      } else if (key <= warnKey) {
        counts.expiring += 1;
        expiringProductIds.add(row.product_id);
        if (key <= weekKey) counts.expiringThisWeek += 1;
        if (expiringRows.length < 10) expiringRows.push(base);
      }
    }
  } else if (trackExpiry) {
    const products = await queryRaw(
      prisma,
      `SELECT id, name, sku, stock, loose_qty, batch_no, expiry_date, units_per_pack, pack_size, unit
       FROM products
       WHERE stock > 0`
    );
    for (const p of products) {
      const key = expiryKey(p.expiry_date);
      if (!key) {
        counts.missingExpiry += 1;
        continue;
      }
      const expiry = new Date(`${key}T00:00:00`);
      const days = Math.round((expiry.getTime() - today.getTime()) / 86400000);
      const pack = resolveUnitsPerPack(p) || 0;
      const pcs = Number(p.stock) || 0;
      const split = pack > 1 ? fromBaseQty(pcs, pack) : { strips: pcs, loose: 0 };
      const base = mapInsightRow({
        productId: p.id,
        name: p.name,
        sku: p.sku,
        stock: split.strips,
        looseQty: split.loose,
        unitsPerPack: pack > 1 ? pack : undefined,
        batchNo: p.batch_no,
        expiryDate: key,
        daysUntilExpiry: days,
      });
      if (key < todayKey) {
        counts.expired += 1;
        if (expiredRows.length < 10) expiredRows.push(base);
      } else if (key <= warnKey) {
        counts.expiring += 1;
        expiringProductIds.add(p.id);
        if (key <= weekKey) counts.expiringThisWeek += 1;
        if (expiringRows.length < 10) expiringRows.push(base);
      }
    }
  }

  const products = await queryRaw(
    prisma,
    'SELECT * FROM products ORDER BY LOWER(name)'
  );
  const purchaseSuggestions = [];

  for (const p of products) {
    const pack = resolveUnitsPerPack(p) || 0;
    const tablets = Number(p.stock) || 0;
    const { strips, loose } = pack > 1 ? fromBaseQty(tablets, pack) : { strips: tablets, loose: 0 };
    const stripEquiv = pack > 1 ? tablets / pack : strips;
    const reorder = resolveReorderLevel(p.reorder_level, defaultReorder);

    if (tablets <= 0) {
      counts.out += 1;
    } else if (isProductLowStock(strips, p.reorder_level, defaultReorder, loose, pack)) {
      counts.low += 1;
    }

    const needsRestock = stripEquiv <= reorder;
    if (!needsRestock) continue;

    const target = Math.max(reorder * 2, reorder + 1);
    const suggestQty = Math.max(1, Math.ceil(target - stripEquiv));
    const hasExpiring = expiringProductIds.has(p.id);

    purchaseSuggestions.push({
      productId: p.id,
      name: p.name,
      sku: p.sku || '',
      stock: strips,
      looseQty: loose,
      unitsPerPack: pack > 1 ? pack : undefined,
      reorderLevel: reorder,
      suggestQty,
      reason: tablets <= 0 ? 'out' : hasExpiring ? 'low_expiring' : 'low',
      hasExpiringBatch: hasExpiring,
      expiryDate: p.expiry_date ? String(p.expiry_date).slice(0, 10) : null,
    });
  }

  purchaseSuggestions.sort((a, b) => {
    const rank = (r) => (r === 'out' ? 0 : r === 'low_expiring' ? 1 : 2);
    const dr = rank(a.reason) - rank(b.reason);
    if (dr !== 0) return dr;
    return a.stock - b.stock;
  });

  expiringRows.sort(
    (a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || ''))
  );
  expiredRows.sort(
    (a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || ''))
  );

  return {
    trackExpiry,
    expiryWarnDays,
    lowStockThreshold: defaultReorder,
    counts,
    expiredRows,
    expiringRows,
    purchaseSuggestions: (() => {
      const cap = Number(suggestionLimit);
      if (!Number.isFinite(cap) || cap <= 0) return purchaseSuggestions;
      return purchaseSuggestions.slice(0, cap);
    })(),
    purchaseSuggestionsTotal: purchaseSuggestions.length,
  };
}
