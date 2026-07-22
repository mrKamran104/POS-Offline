/** Expiry loss + supplier return-by-batch report (Phase 9A). */

const BATCH_NOTE = /\[batch:([^\]]+)\]/;

function parseBatchIdFromNotes(notes, rowBatchId) {
  if (rowBatchId) return rowBatchId;
  const m = String(notes || '').match(BATCH_NOTE);
  return m ? m[1] : null;
}

function inDateRange(createdAt, from, to) {
  const key = String(createdAt || '').slice(0, 10);
  if (from && key < from) return false;
  if (to && key > to) return false;
  return true;
}

export function buildExpiryLossReport(db, { from = null, to = null, productId = null, source = null } = {}) {
  const rows = [];

  if (!source || source === 'disposal') {
    const adjRows = db
      .prepare(
        `SELECT * FROM stock_adjustments
         WHERE reason = 'expired' AND (quantity_delta < 0 OR COALESCE(loose_qty_delta, 0) < 0)
         ORDER BY created_at DESC`
      )
      .all();

    for (const row of adjRows) {
      if (!inDateRange(row.created_at, from, to)) continue;
      if (productId && row.product_id !== productId) continue;

      const stripQty = Math.abs(Number(row.quantity_delta) || 0);
      const looseQty = Math.abs(Number(row.loose_qty_delta) || 0);
      const qty = stripQty || (looseQty > 0 ? looseQty : 0);
      const batchId = parseBatchIdFromNotes(row.notes, row.batch_id);
      let batchNo = row.batch_no || null;
      let expiryDate = row.expiry_date || null;
      let unitCost = Number(row.unit_cost) || 0;

      if (batchId && (!batchNo || !expiryDate || unitCost <= 0)) {
        const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batchId);
        if (batch) {
          batchNo = batchNo || batch.batch_no || null;
          expiryDate = expiryDate ?? batch.expiry_date ?? null;
          if (unitCost <= 0) unitCost = Number(batch.cost_price) || 0;
        }
      }
      if (unitCost <= 0) {
        const product = db.prepare('SELECT cost_price FROM products WHERE id = ?').get(row.product_id);
        unitCost = Number(product?.cost_price) || 0;
      }
      const lossValue = Number(row.loss_value) || stripQty * unitCost;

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
        unitCost,
        value: lossValue,
        notes: String(row.notes || '').replace(BATCH_NOTE, '').trim() || undefined,
      });
    }
  }

  if (!source || source === 'supplier_return') {
    const returnRows = db.prepare('SELECT * FROM purchase_returns ORDER BY created_at DESC').all();
    for (const pr of returnRows) {
      if (!inDateRange(pr.created_at, from, to)) continue;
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
          supplierName: pr.supplier_name || undefined,
          purchaseNumber: pr.purchase_number || undefined,
          notes: pr.notes || undefined,
        });
      }
    }
  }

  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const disposals = rows.filter((r) => r.source === 'disposal');
  const supplierReturns = rows.filter((r) => r.source === 'supplier_return');

  const totals = {
    disposalQty: disposals.reduce((s, r) => s + r.qty, 0),
    disposalLoss: Math.round(disposals.reduce((s, r) => s + r.value, 0) * 100) / 100,
    returnQty: supplierReturns.reduce((s, r) => s + r.qty, 0),
    returnValue: Math.round(supplierReturns.reduce((s, r) => s + r.value, 0) * 100) / 100,
    rowCount: rows.length,
  };

  return { from, to, productId, source, rows, totals };
}
