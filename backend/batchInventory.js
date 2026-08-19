import { fromBaseQty, resolveUnitsPerPack, saleQtyToTablets } from './looseStock.js';

export function normalizeBatchKey(batchNo, expiryDate) {
  const bn = String(batchNo ?? '').trim();
  const expRaw = expiryDate != null && String(expiryDate).trim() !== '' ? String(expiryDate).slice(0, 10) : null;
  return { batchNo: bn, expiryDate: expRaw };
}

export function mapBatchRow(row, pack = 0) {
  if (!row) return null;
  const pcs = Number(row.quantity) || 0;
  const p = Number(pack) > 1 ? Number(pack) : resolveUnitsPerPack({
    units_per_pack: pack,
  });
  const split = p > 1 ? fromBaseQty(pcs, p) : { strips: pcs, loose: 0 };
  return {
    id: row.id,
    productId: row.product_id,
    batchNo: row.batch_no || '',
    expiryDate: row.expiry_date || null,
    quantity: split.strips,
    looseQty: split.loose,
    costPrice: Number(row.cost_price) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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
