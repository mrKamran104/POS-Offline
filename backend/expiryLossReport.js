/** Expiry loss + supplier return-by-batch report (Phase 9A). */

import { toExpiryKey } from './expiry.js';
import { resolveUnitsPerPack, fromBaseQty } from './looseStock.js';
import { isBatchInventoryEnabledFromTemplate } from './templateConfig.js';
import { shopRangeWhereSql, shopTodayKey } from './utils/dateKey.js';
import { queryRaw } from './utils/rawSql.js';

const BATCH_NOTE = /\[batch:([^\]]+)\]/;

function parseBatchIdFromNotes(notes, rowBatchId) {
  if (rowBatchId) return rowBatchId;
  const m = String(notes || '').match(BATCH_NOTE);
  return m ? m[1] : null;
}

function locOf(product) {
  const loc = String(product?.location || '').trim();
  return loc || undefined;
}

async function productLocationMap(prisma, productIds) {
  const ids = [...new Set((productIds || []).filter(Boolean))];
  const map = new Map();
  if (!ids.length) return map;
  const ph = ids.map(() => '?').join(',');
  const rows = await queryRaw(
    prisma,
    `SELECT id, location FROM products WHERE id IN (${ph})`,
    ...ids
  );
  for (const r of rows) {
    const loc = String(r.location || '').trim();
    if (loc) map.set(r.id, loc);
  }
  return map;
}

function onShelfRow({
  id,
  productId,
  productName,
  batchId,
  batchNo,
  expiryDate,
  stripQty,
  looseQty,
  unitCost,
  pack,
  location,
}) {
  const tabCost = pack > 1 ? unitCost / pack : unitCost;
  const qty = pack > 1 ? stripQty * pack + looseQty : stripQty || looseQty;
  const value = Math.round((stripQty * unitCost + looseQty * tabCost) * 100) / 100;
  return {
    id,
    source: 'on_shelf',
    date: expiryDate,
    ref: '—',
    productId,
    productName,
    batchId: batchId || undefined,
    batchNo: batchNo || undefined,
    expiryDate: expiryDate || null,
    qty,
    stripQty: stripQty || undefined,
    looseQty: looseQty || undefined,
    unitCost,
    value,
    location,
    notes: 'Still on shelf — dispose to write off',
  };
}

async function loadOnShelfExpired(prisma, { productId, timeZone, tpl }) {
  const todayKey = shopTodayKey(timeZone);
  const batchMode = isBatchInventoryEnabledFromTemplate(tpl);
  const rows = [];

  if (batchMode) {
    const batchRows = await queryRaw(
      prisma,
      `SELECT b.id AS batch_id, b.batch_no, b.expiry_date, b.quantity, b.loose_qty, b.cost_price,
              p.id AS product_id, p.name, p.location, p.cost_price AS product_cost, p.units_per_pack, p.pack_size, p.unit
       FROM product_batches b
       JOIN products p ON p.id = b.product_id
       WHERE b.quantity > 0
       ORDER BY LOWER(p.name), b.expiry_date ASC, b.created_at ASC`
    );
    for (const r of batchRows) {
      if (productId && r.product_id !== productId) continue;
      const expiryDate = toExpiryKey(r.expiry_date);
      if (!expiryDate || expiryDate >= todayKey) continue;
      const pack = resolveUnitsPerPack(r) || 0;
      const pcs = Number(r.quantity) || 0;
      if (pcs <= 0) continue;
      const split = pack > 1 ? fromBaseQty(pcs, pack) : { strips: pcs, loose: 0 };
      const unitCost = Number(r.cost_price) || Number(r.product_cost) || 0;
      rows.push(
        onShelfRow({
          id: `on_shelf:${r.batch_id}`,
          productId: r.product_id,
          productName: r.name,
          batchId: r.batch_id,
          batchNo: r.batch_no || undefined,
          expiryDate,
          stripQty: split.strips,
          looseQty: split.loose,
          unitCost,
          pack,
          location: locOf(r),
        })
      );
    }
    return rows;
  }

  const products = await queryRaw(
    prisma,
    `SELECT * FROM products
     WHERE stock > 0
     ORDER BY LOWER(name)`
  );
  for (const p of products) {
    if (productId && p.id !== productId) continue;
    const expiryDate = toExpiryKey(p.expiry_date);
    if (!expiryDate || expiryDate >= todayKey) continue;
    const pack = resolveUnitsPerPack(p) || 0;
    const pcs = Number(p.stock) || 0;
    if (pcs <= 0) continue;
    const split = pack > 1 ? fromBaseQty(pcs, pack) : { strips: pcs, loose: 0 };
    rows.push(
      onShelfRow({
        id: `on_shelf:${p.id}`,
        productId: p.id,
        productName: p.name,
        batchNo: p.batch_no || undefined,
        expiryDate,
        stripQty: split.strips,
        looseQty: split.loose,
        unitCost: Number(p.cost_price) || 0,
        pack,
        location: locOf(p),
      })
    );
  }
  return rows;
}

export async function buildExpiryLossReport(
  prisma,
  {
    from = null,
    to = null,
    productId = null,
    source = null,
    timeZone = 'Asia/Karachi',
    tpl = null,
  } = {}
) {
  const rows = [];
  const { clauses, params } = shopRangeWhereSql(from, to, timeZone, 'created_at');
  const whereSql = clauses.length ? `AND ${clauses.join(' AND ')}` : '';
  const includeDisposal = !source || source === 'all' || source === 'disposal';
  const includeReturns = !source || source === 'all' || source === 'supplier_return';
  const includeOnShelf = source === 'all' || source === 'on_shelf';

  if (includeDisposal) {
    const adjRows = await queryRaw(
      prisma,
      `SELECT * FROM stock_adjustments
       WHERE reason = 'expired' AND (quantity_delta < 0 OR COALESCE(loose_qty_delta, 0) < 0)
       ${whereSql}
       ORDER BY created_at DESC`,
      ...params
    );

    for (const row of adjRows) {
      if (productId && row.product_id !== productId) continue;

      const stripQty = Math.abs(Number(row.quantity_delta) || 0);
      const looseQty = Math.abs(Number(row.loose_qty_delta) || 0);
      const batchId = parseBatchIdFromNotes(row.notes, row.batch_id);
      let batchNo = row.batch_no || null;
      let expiryDate = row.expiry_date || null;
      let unitCost = Number(row.unit_cost) || 0;

      if (batchId && (!batchNo || !expiryDate || unitCost <= 0)) {
        const batch = await prisma.product_batches.findUnique({ where: { id: batchId } });
        if (batch) {
          batchNo = batchNo || batch.batch_no || null;
          expiryDate = expiryDate ?? batch.expiry_date ?? null;
          if (unitCost <= 0) unitCost = Number(batch.cost_price) || 0;
        }
      }
      const product = await prisma.products.findUnique({ where: { id: row.product_id } });
      if (unitCost <= 0) {
        unitCost = Number(product?.cost_price) || 0;
      }
      const pack = resolveUnitsPerPack(product) || 0;
      const tabCost = pack > 1 ? unitCost / pack : unitCost;
      const lossValue =
        Number(row.loss_value) || stripQty * unitCost + looseQty * tabCost;
      const qty = pack > 1 ? stripQty * pack + looseQty : stripQty || looseQty;

      rows.push({
        id: row.id,
        source: 'disposal',
        date: row.created_at,
        ref: row.adjustment_number,
        productId: row.product_id,
        productName: row.product_name,
        batchId: batchId || undefined,
        batchNo: batchNo || undefined,
        expiryDate: expiryDate || null,
        qty,
        stripQty: stripQty || undefined,
        looseQty: looseQty || undefined,
        unitCost,
        value: lossValue,
        location: locOf(product),
        notes: String(row.notes || '').replace(BATCH_NOTE, '').trim() || undefined,
      });
    }
  }

  if (includeReturns) {
    const returnWhere = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const returnRows = await queryRaw(
      prisma,
      `SELECT * FROM purchase_returns ${returnWhere} ORDER BY created_at DESC`,
      ...params
    );
    const locByProduct = await productLocationMap(
      prisma,
      returnRows.flatMap((pr) => {
        try {
          return JSON.parse(pr.items || '[]').map((item) => item.productId);
        } catch {
          return [];
        }
      })
    );
    for (const pr of returnRows) {
      const items = JSON.parse(pr.items || '[]');
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (productId && item.productId !== productId) continue;
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) continue;
        const unitCost = Number(item.tradePrice) || 0;
        rows.push({
          id: `${pr.id}:${i}`,
          source: 'supplier_return',
          date: pr.created_at,
          ref: pr.return_number,
          productId: item.productId,
          productName: item.productName || 'Item',
          batchId: item.batchId || undefined,
          batchNo: item.batchNo || undefined,
          expiryDate: item.expiryDate ?? null,
          qty,
          unitCost,
          value: qty * unitCost,
          location: locByProduct.get(item.productId),
          supplierName: pr.supplier_name || undefined,
          purchaseNumber: pr.purchase_number || undefined,
          notes: pr.notes || undefined,
        });
      }
    }
  }

  if (includeOnShelf) {
    const onShelf = await loadOnShelfExpired(prisma, { productId, timeZone, tpl });
    rows.push(...onShelf);
  }

  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const disposals = rows.filter((r) => r.source === 'disposal');
  const supplierReturns = rows.filter((r) => r.source === 'supplier_return');
  const onShelf = rows.filter((r) => r.source === 'on_shelf');

  const totals = {
    disposalQty: disposals.reduce((s, r) => s + r.qty, 0),
    disposalLoss: Math.round(disposals.reduce((s, r) => s + r.value, 0) * 100) / 100,
    returnQty: supplierReturns.reduce((s, r) => s + r.qty, 0),
    returnValue: Math.round(supplierReturns.reduce((s, r) => s + r.value, 0) * 100) / 100,
    onShelfQty: onShelf.reduce((s, r) => s + r.qty, 0),
    onShelfValue: Math.round(onShelf.reduce((s, r) => s + r.value, 0) * 100) / 100,
    rowCount: rows.length,
  };

  return { from, to, productId, source, rows, totals };
}
