/**
 * Async Prisma port of the stock-mutation helpers from batchInventory.js,
 * looseStock.js, and productUnits.js (IMEI sell/restore), plus the
 * stock-adjustment create/reverse flows previously embedded in abuzarRoutes.js.
 *
 * Every mutating helper below takes a Prisma client (`prisma` or an
 * interactive-transaction `tx`) as its first argument so the same logic can
 * run standalone or fully inside a single `prisma.$transaction`. No
 * All SQLite access uses Prisma — no legacy native driver calls in this file.
 *
 * Pure helpers (no DB access) are imported from the existing sync modules
 * rather than duplicated: resolveUnitsPerPack, saleQtyToTablets,
 * normalizeBatchKey, mapBatchRow, sliceSaleAllocationsForReturn, normalizeImei.
 */
import { v4 as uuidv4 } from 'uuid';
import { sanitizeTemplateConfig } from './printLimits.js';
import { isExpiredProduct, isMissingExpiry } from './expiry.js';
import { normalizeBatchKey, mapBatchRow, sliceSaleAllocationsForReturn } from './batchInventory.js';
import { resolveUnitsPerPack, saleQtyToTablets, productTabletsAvailable, batchTabletsAvailable } from './looseStock.js';
import { normalizeImei } from './productUnits.js';
import { queryRaw, executeRaw } from './rawSql.js';

const STOCK_ADJUST_REASONS = new Set(['damage', 'lost', 'opening', 'adjustment', 'expired', 'other']);

const SYNTHETIC_BATCH_NOS = new Set(['ADJ', 'EXP-DIS', 'RTN']);

function isSyntheticBatchNo(batchNo) {
  const bn = String(batchNo || '').trim().toUpperCase();
  return !bn || SYNTHETIC_BATCH_NOS.has(bn);
}

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function assertWholeNumber(n, label) {
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw new Error(`${label} must be a whole number`);
  }
}

/**
 * Already-expired batches are pushed to the back of the FEFO queue — selling
 * should always prefer good, non-expired stock first (mirrors the private
 * orderFefoForSale in batchInventory.js).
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

async function nextPrefixedNumberAsync(client, table, column, prefix) {
  const like = `${prefix}-%`;
  const rows = await queryRaw(
    client,
    `SELECT ${column} AS n FROM ${table} WHERE ${column} LIKE ?`,
    like
  );
  let max = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const row of rows) {
    const m = String(row.n || '').match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
  }
  return `${prefix}-${String(max + 1).padStart(6, '0')}`;
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

async function readTemplateConfig(client) {
  const settings = await client.invoice_settings.findFirst({ select: { template_config: true } });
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

async function isBatchInventoryEnabled(client) {
  return Boolean((await readTemplateConfig(client)).showBatchExpiry);
}

async function readShopTimezone(client) {
  try {
    const settings = await client.invoice_settings.findFirst({ select: { template_config: true } });
    if (settings?.template_config) {
      const parsed = JSON.parse(settings.template_config);
      const tz = String(parsed?.timezone || '').trim();
      if (tz) return tz;
    }
    return 'Asia/Karachi';
  } catch {
    return 'Asia/Karachi';
  }
}

// ---------------------------------------------------------------------------
// Batch reads
// ---------------------------------------------------------------------------

/** Raw (snake_case) batch rows in FEFO calendar order: missing expiry last. */
async function listBatchRowsOrdered(client, productId, { inStockOnly = false } = {}) {
  const rows = await client.product_batches.findMany({
    where: {
      product_id: productId,
      ...(inStockOnly ? { OR: [{ quantity: { gt: 0 } }, { loose_qty: { gt: 0 } }] } : {}),
    },
  });
  rows.sort((a, b) => {
    const aMissing = !a.expiry_date;
    const bMissing = !b.expiry_date;
    if (aMissing !== bMissing) return aMissing ? 1 : -1;
    return (
      String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')) ||
      String(a.created_at || '').localeCompare(String(b.created_at || ''))
    );
  });
  return rows;
}

async function getProductBatches(client, productId, opts = {}) {
  const rows = await listBatchRowsOrdered(client, productId, opts);
  return rows.map(mapBatchRow);
}

async function getFefoHeadBatch(client, productId) {
  const rows = await listBatchRowsOrdered(client, productId, { inStockOnly: true });
  return rows[0] || null;
}

/** Prefer nearest sellable (non-expired, dated) in-stock batch for product.expiry_date sync. */
async function getSellableHeadBatch(client, productId) {
  const tz = await readShopTimezone(client);
  const inStock = await getProductBatches(client, productId, { inStockOnly: true });
  return (
    inStock.find((b) => !isMissingExpiry(b.expiryDate) && !isExpiredProduct(b.expiryDate, new Date(), tz)) || null
  );
}

async function findMatchingBatch(client, productId, batchNo, expiryDate) {
  const { batchNo: bn, expiryDate: exp } = normalizeBatchKey(batchNo, expiryDate);
  if (exp) {
    return client.product_batches.findFirst({ where: { product_id: productId, batch_no: bn, expiry_date: exp } });
  }
  return client.product_batches.findFirst({
    where: { product_id: productId, batch_no: bn, OR: [{ expiry_date: null }, { expiry_date: '' }] },
  });
}

// ---------------------------------------------------------------------------
// Batch mutations
// ---------------------------------------------------------------------------

/** Remove zero-qty batch shells so item master is not stuck locked. */
async function pruneEmptyBatches(client, productId) {
  await client.product_batches.deleteMany({
    where: {
      product_id: productId,
      quantity: { lte: 0 },
      OR: [{ loose_qty: null }, { loose_qty: { lte: 0 } }],
    },
  });
}

async function syncProductFromBatches(client, productId) {
  const product = await client.products.findUnique({ where: { id: productId } });
  const pack = resolveUnitsPerPack(product) || 1;
  await syncProductLooseFromBatches(client, productId, pack);
  // Prefer sellable head so POS product.expiryDate does not block good stock
  // behind an expired FEFO calendar head.
  const sellable = await getSellableHeadBatch(client, productId);
  const head = sellable
    ? { batch_no: sellable.batchNo, expiry_date: sellable.expiryDate }
    : await getFefoHeadBatch(client, productId);
  await client.products.update({
    where: { id: productId },
    data: {
      batch_no: head?.batch_no || '',
      expiry_date: head?.expiry_date || null,
      updated_at: nowSqlText(),
    },
  });
  const row = await client.products.findUnique({
    where: { id: productId },
    select: { stock: true, loose_qty: true },
  });
  await pruneEmptyBatches(client, productId);
  return (Number(row?.stock) || 0) * pack + (Number(row?.loose_qty) || 0);
}

async function ensureBatchesFromProduct(client, productId) {
  const count = await client.product_batches.count({ where: { product_id: productId } });
  if (count > 0) return;
  const product = await client.products.findUnique({ where: { id: productId } });
  if (!product) return;
  const stock = Number(product.stock) || 0;
  const loose = Number(product.loose_qty) || 0;
  if (stock <= 0 && loose <= 0) return;
  await client.product_batches.create({
    data: {
      id: uuidv4(),
      product_id: productId,
      batch_no: product.batch_no || '',
      expiry_date: product.expiry_date || null,
      quantity: stock,
      loose_qty: loose,
      cost_price: product.cost_price || 0,
    },
  });
}

/** Add stock to a batch (merge same batch_no + expiry). Returns batch id. */
async function addBatchStock(client, { productId, batchNo, expiryDate, quantity, looseQty = 0, costPrice }) {
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  const loose = Math.max(0, Number(looseQty) || 0);
  if (qty <= 0 && loose <= 0) return null;
  const { batchNo: bn, expiryDate: exp } = normalizeBatchKey(batchNo, expiryDate);
  const cost = Number(costPrice) || 0;
  const existing = await findMatchingBatch(client, productId, bn, exp);
  if (existing) {
    // Weighted average cost (by tablet-equivalent units), not last-write-wins —
    // otherwise a small top-up receipt at a different trade price would silently
    // re-price the entire remaining batch (and its COGS) at the new cost.
    const product0 = await client.products.findUnique({ where: { id: productId } });
    const pack0 = resolveUnitsPerPack(product0) || 1;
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
    let newQuantity = (Number(existing.quantity) || 0) + qty;
    let newLoose = (Number(existing.loose_qty) || 0) + loose;
    if (loose > 0 && pack0 > 1) {
      while (pack0 > 1 && newLoose >= pack0) {
        newLoose -= pack0;
        newQuantity += 1;
      }
    }
    await client.product_batches.update({
      where: { id: existing.id },
      data: { quantity: newQuantity, loose_qty: newLoose, cost_price: blendedCost, updated_at: nowSqlText() },
    });
    await syncProductFromBatches(client, productId);
    return existing.id;
  }
  const id = uuidv4();
  let strips = qty;
  let lo = loose;
  const product = await client.products.findUnique({ where: { id: productId } });
  const pack = resolveUnitsPerPack(product) || 0;
  if (pack > 1) {
    while (lo >= pack) {
      lo -= pack;
      strips += 1;
    }
  }
  await client.product_batches.create({
    data: { id, product_id: productId, batch_no: bn, expiry_date: exp, quantity: strips, loose_qty: lo, cost_price: cost },
  });
  await syncProductFromBatches(client, productId);
  return id;
}

async function reduceBatchStock(client, batchId, quantity, { exact = false } = {}) {
  const qty = Math.max(0, Number(quantity) || 0);
  if (qty <= 0 || !batchId) return 0;
  const batch = await client.product_batches.findUnique({ where: { id: batchId } });
  if (!batch) {
    if (exact) throw new Error('Batch not found for stock reverse');
    return 0;
  }
  const available = Number(batch.quantity) || 0;
  if (exact && available + 0.001 < qty) {
    throw new Error(`Cannot reverse purchase: batch has ${available}, need ${qty}`);
  }
  const take = Math.min(qty, available);
  if (take <= 0) return 0;
  await client.product_batches.update({
    where: { id: batchId },
    data: { quantity: available - take, updated_at: nowSqlText() },
  });
  await syncProductFromBatches(client, batch.product_id);
  return take;
}

async function deductFefo(client, productId, quantityNeeded) {
  const need = Math.max(0, Number(quantityNeeded) || 0);
  if (need <= 0) return [];

  await ensureBatchesFromProduct(client, productId);

  const rawBatches = await listBatchRowsOrdered(client, productId, { inStockOnly: true });
  const tz = await readShopTimezone(client);
  const batches = orderFefoForSale(rawBatches, tz);

  let remaining = need;
  const allocations = [];
  for (const batch of batches) {
    if (remaining <= 0) break;
    const available = Number(batch.quantity) || 0;
    if (available <= 0) continue;
    const take = Math.min(remaining, available);
    await client.product_batches.update({
      where: { id: batch.id },
      data: { quantity: available - take, updated_at: nowSqlText() },
    });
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

  await syncProductFromBatches(client, productId);
  return allocations;
}

async function deductFromBatch(client, batchId, quantityNeeded) {
  const need = Math.max(0, Number(quantityNeeded) || 0);
  if (need <= 0) return [];
  const batch = await client.product_batches.findUnique({ where: { id: batchId } });
  if (!batch) throw new Error('Batch not found');
  const available = Number(batch.quantity) || 0;
  if (available < need) throw new Error('Insufficient batch stock for selected batch');
  await client.product_batches.update({
    where: { id: batchId },
    data: { quantity: available - need, updated_at: nowSqlText() },
  });
  await syncProductFromBatches(client, batch.product_id);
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

async function validateBatchSaleItem(client, batchId, productName, { allowExpired = false } = {}) {
  const batch = await client.product_batches.findUnique({ where: { id: batchId } });
  const strips = Number(batch?.quantity) || 0;
  const loose = Number(batch?.loose_qty) || 0;
  if (!batch || (strips <= 0 && loose <= 0)) {
    return { ok: false, error: `${productName} batch has no stock.` };
  }
  if (!allowExpired) {
    if (isMissingExpiry(batch.expiry_date)) {
      return { ok: false, error: `${productName} has no expiry date. Add it in Products or Purchases.` };
    }
    const tz = await readShopTimezone(client);
    if (isExpiredProduct(batch.expiry_date, new Date(), tz)) {
      const key = String(batch.expiry_date).slice(0, 10);
      return { ok: false, error: `${productName} is expired (${key}). Remove from shelf — sale blocked.` };
    }
  }
  return { ok: true, batch };
}

/**
 * Restore sale allocations to batches.
 * For pack>1 loose sales, allocation.qty is tablets (saleUnit: 'loose').
 */
async function restoreBatchAllocations(client, allocations, fallbackProductId = null) {
  const touched = new Set();
  for (const alloc of allocations || []) {
    const qty = Number(alloc.qty) || 0;
    if (qty <= 0 || !alloc.batchId) continue;
    const batch = await client.product_batches.findUnique({ where: { id: alloc.batchId } });
    if (!batch) {
      // The batch this sale came from no longer exists (deleted/merged since).
      // Land it in a synthetic "RTN" batch — product.stock is derived from batch
      // rows in batch mode, so writing to the product directly would just be
      // overwritten by the syncProductFromBatches() call below.
      const pid = alloc.productId || fallbackProductId;
      if (pid) {
        const product = await client.products.findUnique({ where: { id: pid } });
        const pack = resolveUnitsPerPack(product) || Number(alloc.unitsPerPack) || 0;
        const saleUnit = alloc.saleUnit || (pack > 1 ? 'loose' : 'strip');
        const tablets = pack > 1 ? saleQtyToTablets(qty, saleUnit, pack) : qty;
        const stripsBack = pack > 1 ? Math.floor(tablets / pack) : qty;
        const looseBack = pack > 1 ? tablets % pack : 0;
        await addBatchStock(client, {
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
    const product = await client.products.findUnique({ where: { id: batch.product_id } });
    const pack = resolveUnitsPerPack(product) || Number(alloc.unitsPerPack) || 0;
    const saleUnit = alloc.saleUnit || (pack > 1 ? 'loose' : 'strip');
    if (pack > 1 && saleUnit === 'loose') {
      await restoreTabletsToBatch(client, alloc.batchId, qty, pack);
    } else {
      await client.product_batches.update({
        where: { id: alloc.batchId },
        data: { quantity: (Number(batch.quantity) || 0) + qty, updated_at: nowSqlText() },
      });
    }
    touched.add(batch.product_id);
  }
  for (const productId of touched) {
    await syncProductFromBatches(client, productId);
  }
}

async function validateFefoSaleItem(client, productId, productName) {
  await ensureBatchesFromProduct(client, productId);
  const inStock = await getProductBatches(client, productId, { inStockOnly: true });
  if (inStock.length === 0) {
    return { ok: false, error: `${productName} has no batch stock.` };
  }

  const tz = await readShopTimezone(client);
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
  return { ok: false, error: `${productName} is expired (${key}). Remove from shelf — sale blocked.` };
}

async function upsertProductOpeningBatch(client, productId, { batchNo, expiryDate, quantity, looseQty = 0, costPrice }) {
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  const loose = Math.max(0, Number(looseQty) || 0);
  const batches = await getProductBatches(client, productId);
  if (batches.length === 0) {
    if (qty <= 0 && loose <= 0) return null;
    return addBatchStock(client, { productId, batchNo, expiryDate, quantity: qty, looseQty: loose, costPrice });
  }
  if (batches.length === 1) {
    const only = batches[0];
    if (qty <= 0 && loose <= 0) {
      await client.product_batches.delete({ where: { id: only.id } });
      await syncProductFromBatches(client, productId);
      return null;
    }
    const { batchNo: bn, expiryDate: exp } = normalizeBatchKey(batchNo, expiryDate);
    await client.product_batches.update({
      where: { id: only.id },
      data: {
        batch_no: bn,
        expiry_date: exp,
        quantity: qty,
        loose_qty: loose,
        cost_price: Number(costPrice) || only.costPrice,
        updated_at: nowSqlText(),
      },
    });
    await syncProductFromBatches(client, productId);
    return only.id;
  }
  await syncProductFromBatches(client, productId);
  return null;
}

/**
 * Restore a sold line for `returnQty`, skipping `alreadyReturnedQty` of the original
 * allocations so partial returns do not re-credit early batches.
 * Returns the exact allocation slices restored (store on the return row for delete).
 */
async function restoreSaleReturn(client, soldItem, returnQty, alreadyReturnedQty = 0) {
  const qty = Math.max(0, Number(returnQty) || 0);
  if (qty <= 0 || !soldItem?.productId) return [];

  const product = await client.products.findUnique({ where: { id: soldItem.productId } });
  const pack = resolveUnitsPerPack(product) || Number(soldItem.unitsPerPack) || 0;
  const saleUnit = soldItem.saleUnit || (pack > 1 ? 'loose' : 'strip');
  const tablets = saleQtyToTablets(qty, saleUnit, pack > 0 ? pack : 1);

  const allocations = Array.isArray(soldItem.batchAllocations) ? soldItem.batchAllocations : [];
  if (allocations.length === 0) {
    if (pack > 1) {
      await restoreTabletsToProduct(client, soldItem.productId, tablets, pack);
    } else {
      const fresh = await client.products.findUnique({ where: { id: soldItem.productId } });
      await client.products.update({
        where: { id: soldItem.productId },
        data: { stock: (Number(fresh?.stock) || 0) + qty, updated_at: nowSqlText() },
      });
    }
    return [];
  }

  const sliced = sliceSaleAllocationsForReturn(soldItem, alreadyReturnedQty, qty);
  await restoreBatchAllocations(client, sliced, soldItem.productId);

  // If allocations were shorter than the return (corrupt / partial history), land
  // the remainder on an RTN batch so stock is not silently dropped.
  const needUnits = pack > 1 ? tablets : qty;
  const gotUnits = sliced.reduce((s, a) => s + (Number(a.qty) || 0), 0);
  const short = needUnits - gotUnits;
  if (short > 0) {
    const fresh = await client.products.findUnique({ where: { id: soldItem.productId } });
    const stripsBack = pack > 1 ? Math.floor(short / pack) : short;
    const looseBack = pack > 1 ? short % pack : 0;
    if (stripsBack > 0 || looseBack > 0) {
      const rtnId = await addBatchStock(client, {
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
async function deductStoredAllocations(client, allocations, fallbackProductId = null) {
  const list = Array.isArray(allocations) ? allocations : [];
  if (list.length === 0) return;

  const touched = new Set();
  for (const alloc of list) {
    const qty = Number(alloc.qty) || 0;
    if (qty <= 0) continue;
    const batchId = alloc.batchId;
    const batch = batchId ? await client.product_batches.findUnique({ where: { id: batchId } }) : null;
    const productId = batch?.product_id || alloc.productId || fallbackProductId;
    if (!productId) {
      throw new Error('Cannot reverse return: missing product for batch allocation');
    }
    const product = await client.products.findUnique({ where: { id: productId } });
    const pack = resolveUnitsPerPack(product) || Number(alloc.unitsPerPack) || 0;
    const saleUnit = alloc.saleUnit || (pack > 1 ? 'loose' : 'strip');

    if (!batch) {
      // Batch deleted since restore — fall back to FEFO / product stock.
      if (pack > 1) {
        const tabs = saleUnit === 'loose' ? qty : saleQtyToTablets(qty, saleUnit, pack > 0 ? pack : 1);
        await deductTabletsFefo(client, productId, tabs, pack);
      } else {
        await deductFefo(client, productId, qty);
      }
      touched.add(productId);
      continue;
    }

    if (pack > 1 && saleUnit === 'loose') {
      await deductTabletsFromBatch(client, batch.id, qty, pack);
    } else {
      const available = Number(batch.quantity) || 0;
      if (available < qty) {
        throw new Error(`Insufficient stock to reverse return for batch ${batch.batch_no || batch.id}`);
      }
      await client.product_batches.update({
        where: { id: batch.id },
        data: { quantity: available - qty, updated_at: nowSqlText() },
      });
    }
    touched.add(batch.product_id);
  }
  for (const productId of touched) {
    await syncProductFromBatches(client, productId);
  }
}

async function applyStockDeltaBatchMode(
  client,
  productId,
  delta,
  { costPrice, batchNo, expiryDate, preferExpiredFirst = false } = {}
) {
  const change = Number(delta) || 0;
  if (!change) return;
  if (change > 0) {
    const tz = await readShopTimezone(client);
    // Prefer landing surplus stock on a non-expired batch — piling it onto an
    // already-expired FEFO head would keep good stock "behind" expired stock.
    const inStock = await getProductBatches(client, productId, { inStockOnly: true });
    const sellableHead = inStock.find(
      (b) => !isMissingExpiry(b.expiryDate) && !isExpiredProduct(b.expiryDate, new Date(), tz)
    );
    const head = sellableHead
      ? { id: sellableHead.id, batch_no: sellableHead.batchNo, expiry_date: sellableHead.expiryDate }
      : await getFefoHeadBatch(client, productId);
    if (head?.id) {
      const headBatch = await client.product_batches.findUnique({ where: { id: head.id } });
      await client.product_batches.update({
        where: { id: head.id },
        data: { quantity: (Number(headBatch?.quantity) || 0) + change, updated_at: nowSqlText() },
      });
      await syncProductFromBatches(client, productId);
      return;
    }
    const product = await client.products.findUnique({ where: { id: productId } });
    const explicitExp = typeof expiryDate === 'string' && expiryDate.trim() ? expiryDate.trim() : '';
    const exp = explicitExp || product?.expiry_date || null;
    if (isMissingExpiry(exp) || (!explicitExp && isExpiredProduct(exp, new Date(), tz))) {
      throw new Error(`Expiry date required to add stock for ${product?.name || 'item'}`);
    }
    const bn = String(batchNo || '').trim();
    const synthetic = !bn || /^(ADJ|EXP-DIS|RTN)$/i.test(bn);
    await addBatchStock(client, {
      productId,
      batchNo: synthetic ? product?.batch_no || '' : bn,
      expiryDate: exp,
      quantity: change,
      costPrice: costPrice || product?.cost_price || 0,
    });
    return;
  }
  if (preferExpiredFirst) {
    await deductFefoExpiredFirst(client, productId, Math.abs(change));
  } else {
    await deductFefo(client, productId, Math.abs(change));
  }
}

/** For physical count shortages — burn expired/missing-expiry before good stock. */
async function deductFefoExpiredFirst(client, productId, quantityNeeded) {
  const need = Math.max(0, Number(quantityNeeded) || 0);
  if (need <= 0) return [];

  await ensureBatchesFromProduct(client, productId);

  const rawBatches = await listBatchRowsOrdered(client, productId, { inStockOnly: true });
  const tz = await readShopTimezone(client);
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
    await client.product_batches.update({
      where: { id: batch.id },
      data: { quantity: available - take, updated_at: nowSqlText() },
    });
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

  await syncProductFromBatches(client, productId);
  return allocations;
}

/**
 * Merge ADJ / EXP-DIS / RTN batches into a real named batch (same expiry preferred).
 * Cleans leftover stock-adjust artifacts from Item Master.
 */
async function consolidateSyntheticBatches(client, productId = null) {
  const productIds = productId
    ? [productId]
    : (
        await client.product_batches.findMany({ distinct: ['product_id'], select: { product_id: true } })
      ).map((r) => r.product_id);

  for (const pid of productIds) {
    const batches = await client.product_batches.findMany({
      where: { product_id: pid },
      orderBy: { created_at: 'asc' },
    });
    if (!batches.length) continue;

    const synth = batches.filter((b) => isSyntheticBatchNo(b.batch_no));
    const real = batches.filter((b) => !isSyntheticBatchNo(b.batch_no));

    for (const s of synth) {
      const qty = Number(s.quantity) || 0;
      const loose = Number(s.loose_qty) || 0;
      if (qty <= 0 && loose <= 0) {
        await client.product_batches.delete({ where: { id: s.id } });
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
        const product = await client.products.findUnique({ where: { id: pid } });
        const pack = resolveUnitsPerPack(product) || 1;
        const targetUnits = (Number(target.quantity) || 0) * pack + (Number(target.loose_qty) || 0);
        const srcUnits = qty * pack + loose;
        const targetCost = Number(target.cost_price) || 0;
        const srcCost = Number(s.cost_price) || 0;
        const blended =
          targetUnits + srcUnits > 0
            ? Math.round(((targetUnits * targetCost + srcUnits * srcCost) / (targetUnits + srcUnits)) * 10000) / 10000
            : srcCost || targetCost;
        await client.product_batches.update({
          where: { id: target.id },
          data: {
            quantity: (Number(target.quantity) || 0) + qty,
            loose_qty: (Number(target.loose_qty) || 0) + loose,
            cost_price: blended,
            updated_at: nowSqlText(),
          },
        });
        await client.product_batches.delete({ where: { id: s.id } });
      } else {
        const product = await client.products.findUnique({ where: { id: pid }, select: { batch_no: true } });
        const rename = product?.batch_no && !isSyntheticBatchNo(product.batch_no) ? product.batch_no : '';
        await client.product_batches.update({
          where: { id: s.id },
          data: { batch_no: rename, updated_at: nowSqlText() },
        });
        if (rename) {
          real.push({ ...s, batch_no: rename });
        }
      }
    }

    // Merge duplicate same batch_no + expiry after rename
    const left = await client.product_batches.findMany({ where: { product_id: pid } });
    const seen = new Map();
    for (const b of left) {
      const key = `${String(b.batch_no || '').trim()}|${b.expiry_date ? String(b.expiry_date).slice(0, 10) : ''}`;
      const prev = seen.get(key);
      if (!prev) {
        seen.set(key, b);
        continue;
      }
      await client.product_batches.update({
        where: { id: prev.id },
        data: {
          quantity: (Number(prev.quantity) || 0) + (Number(b.quantity) || 0),
          loose_qty: (Number(prev.loose_qty) || 0) + (Number(b.loose_qty) || 0),
          updated_at: nowSqlText(),
        },
      });
      seen.set(key, {
        ...prev,
        quantity: (Number(prev.quantity) || 0) + (Number(b.quantity) || 0),
        loose_qty: (Number(prev.loose_qty) || 0) + (Number(b.loose_qty) || 0),
      });
      await client.product_batches.delete({ where: { id: b.id } });
    }

    await syncProductFromBatches(client, pid);
  }
}

// ---------------------------------------------------------------------------
// Loose tablet (strip + open tablet) ops
// ---------------------------------------------------------------------------

/** Deduct tablets from one batch row (opens strips when needed). Returns tablets taken. */
async function deductTabletsFromBatchRow(client, batch, pack, tabletsNeeded) {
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

  await client.product_batches.update({
    where: { id: batch.id },
    data: { quantity: strips, loose_qty: loose, updated_at: nowSqlText() },
  });

  return taken;
}

async function deductTabletsFromBatch(client, batchId, tabletsNeeded, pack) {
  const batch = await client.product_batches.findUnique({ where: { id: batchId } });
  if (!batch) throw new Error('Batch not found');
  const avail = batchTabletsAvailable(batch, pack);
  const need = Math.max(0, Number(tabletsNeeded) || 0);
  if (avail < need) throw new Error('Insufficient batch stock for selected batch');
  const taken = await deductTabletsFromBatchRow(client, batch, pack, need);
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

async function deductTabletsFefo(client, productId, tabletsNeeded, pack) {
  const need = Math.max(0, Number(tabletsNeeded) || 0);
  if (need <= 0) return [];

  const rawBatches = await listBatchRowsOrdered(client, productId, { inStockOnly: true });

  // Same rule as deductFefo: consume good (non-expired) stock before ever
  // touching an expired batch, even if the expired one is earliest by expiry.
  const tz = await readShopTimezone(client);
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
    const fresh = await client.product_batches.findUnique({ where: { id: batch.id } });
    if (!fresh) continue;
    const avail = batchTabletsAvailable(fresh, pack);
    if (avail <= 0) continue;
    const take = Math.min(remaining, avail);
    const got = await deductTabletsFromBatchRow(client, fresh, pack, take);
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
 * Concurrent-safe: re-reads DB, then CAS-updates with expected stock/loose
 * (WHERE ... AND stock = ? AND COALESCE(loose_qty,0) = ?); retries if another
 * writer won the race — same guard as the original sync version.
 */
async function deductTabletsFromProduct(client, product, tabletsNeeded, pack) {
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
    const fresh = await client.products.findUnique({
      where: { id: productId },
      select: { id: true, stock: true, loose_qty: true },
    });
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

    const changed = await executeRaw(
      client,
      `UPDATE products SET stock = ?, loose_qty = ?, updated_at = ? WHERE id = ? AND stock = ? AND COALESCE(loose_qty, 0) = ?`,
      newStrips,
      newLoose,
      nowSqlText(),
      productId,
      strips,
      loose
    );

    if (changed) return;
    // Another writer changed stock/loose between read and write — retry.
  }

  throw new Error('Insufficient stock for sale');
}

async function restoreTabletsToBatch(client, batchId, tablets, pack) {
  const qty = Math.max(0, Number(tablets) || 0);
  if (qty <= 0 || !batchId) return;
  const batch = await client.product_batches.findUnique({ where: { id: batchId } });
  if (!batch) return;

  let loose = (Number(batch.loose_qty) || 0) + qty;
  let strips = Number(batch.quantity) || 0;

  if (pack > 1) {
    while (loose >= pack) {
      loose -= pack;
      strips += 1;
    }
  }

  await client.product_batches.update({
    where: { id: batchId },
    data: { quantity: strips, loose_qty: loose, updated_at: nowSqlText() },
  });
}

async function restoreTabletsToProduct(client, productId, tablets, pack) {
  const qty = Math.max(0, Number(tablets) || 0);
  if (qty <= 0) return;
  const product = await client.products.findUnique({ where: { id: productId } });
  if (!product) return;

  let loose = (Number(product.loose_qty) || 0) + qty;
  let strips = Number(product.stock) || 0;

  if (pack > 1) {
    while (loose >= pack) {
      loose -= pack;
      strips += 1;
    }
  }

  await client.products.update({
    where: { id: productId },
    data: { stock: strips, loose_qty: loose, updated_at: nowSqlText() },
  });
}

/** Sync product.stock (strips) + loose_qty from batches. */
async function syncProductLooseFromBatches(client, productId, pack) {
  const rows = await client.product_batches.findMany({
    where: { product_id: productId },
    select: { quantity: true, loose_qty: true },
  });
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
  await client.products.update({
    where: { id: productId },
    data: { stock: Math.max(0, strips), loose_qty: Math.max(0, loose), updated_at: nowSqlText() },
  });
  return { strips, loose };
}

// ---------------------------------------------------------------------------
// IMEI / serial units
// ---------------------------------------------------------------------------

/** Keep products.stock in sync with in-stock IMEI units when track_imei is on. */
async function syncProductStockFromUnits(client, productId) {
  const product = await client.products.findUnique({
    where: { id: productId },
    select: { id: true, track_imei: true },
  });
  if (!product || !Number(product.track_imei)) return;
  const stock = await client.product_units.count({ where: { product_id: productId, status: 'in_stock' } });
  await client.products.update({
    where: { id: productId },
    data: { stock, loose_qty: 0, updated_at: nowSqlText() },
  });
}

/**
 * Sell one IMEI unit for a track_imei product. Qty on the line must be 1.
 * Returns { unitId, imei, costPrice } for the invoice line.
 */
async function sellProductUnit(client, { productId, unitId, imei, invoiceId }) {
  const product = await client.products.findUnique({ where: { id: productId } });
  if (!product) throw new Error('Item not found');
  if (!Number(product.track_imei)) {
    throw new Error(`${product.name} is not an IMEI-tracked phone`);
  }

  let unit = null;
  if (unitId) {
    unit = await client.product_units.findUnique({ where: { id: unitId } });
  } else if (imei) {
    unit = await client.product_units.findFirst({
      where: { imei: normalizeImei(imei), product_id: productId },
    });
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

  await client.product_units.update({
    where: { id: unit.id },
    data: { status: 'sold', invoice_id: invoiceId || null, sold_at: nowSqlText() },
  });
  await syncProductStockFromUnits(client, productId);

  return {
    unitId: unit.id,
    imei: unit.imei,
    costPrice: Number(unit.cost_price) || Number(product.cost_price) || 0,
  };
}

/** Restore IMEI to stock (sale reverse / return). */
async function restoreProductUnit(client, unitId) {
  const unit = await client.product_units.findUnique({ where: { id: unitId } });
  if (!unit) return false;
  if (unit.status !== 'sold') return false;
  await client.product_units.update({
    where: { id: unitId },
    data: { status: 'in_stock', invoice_id: null, sold_at: null },
  });
  await syncProductStockFromUnits(client, unit.product_id);
  return true;
}

// ---------------------------------------------------------------------------
// Stock adjustments
// ---------------------------------------------------------------------------

async function productStockSnapshot(client, productId) {
  const p = await client.products.findUnique({
    where: { id: productId },
    select: { id: true, stock: true, loose_qty: true },
  });
  if (!p) return null;
  return { id: p.id, stock: p.stock || 0, looseQty: Number(p.loose_qty) || 0 };
}

async function nextAdjustmentNumber(client) {
  return nextPrefixedNumberAsync(client, 'stock_adjustments', 'adjustment_number', 'ADJ');
}

async function restorePackStripsToBatch(client, productId, batchId, stripQty, pack) {
  const tabs = Math.abs(stripQty) * pack;
  if (batchId) {
    await restoreTabletsToBatch(client, batchId, tabs, pack);
    await syncProductFromBatches(client, productId);
    return;
  }
  const head = await getFefoHeadBatch(client, productId);
  const targetId = head?.id || null;
  if (targetId) {
    await restoreTabletsToBatch(client, targetId, tabs, pack);
    await syncProductFromBatches(client, productId);
  } else {
    await restoreTabletsToProduct(client, productId, tabs, pack);
  }
}

async function deductPackStripsFromBatch(client, productId, batchId, stripQty, pack) {
  const tabs = Math.abs(stripQty) * pack;
  if (batchId) {
    await deductTabletsFromBatch(client, batchId, tabs, pack);
  } else {
    await deductTabletsFefo(client, productId, tabs, pack);
  }
  await syncProductFromBatches(client, productId);
}

async function createStockAdjustmentImpl(client, body) {
  const {
    productId,
    quantityDelta,
    looseQtyDelta,
    reason: rawReason,
    notes,
    batchId: rawBatchId,
    fromDisposal,
    allowUndirectedDeduct,
    expiryDate: newStockExpiryDate,
    batchNo: newStockBatchNo,
  } = body || {};

  const product = await client.products.findUnique({ where: { id: productId } });
  if (!product) throw new Error('Product not found');

  const stripDelta = Number(quantityDelta) || 0;
  const looseDelta = Number(looseQtyDelta) || 0;
  if ((!stripDelta && !looseDelta) || Number.isNaN(stripDelta) || Number.isNaN(looseDelta)) {
    throw new Error('Enter strips and/or tablets delta (+/−)');
  }
  assertWholeNumber(stripDelta, 'Strips');
  assertWholeNumber(looseDelta, 'Tablets');

  const reason = String(rawReason || 'adjustment').trim() || 'adjustment';
  if (!STOCK_ADJUST_REASONS.has(reason)) {
    throw new Error('Invalid adjustment reason');
  }
  if (reason === 'expired' && !fromDisposal) {
    throw new Error('Use Expired Disposal panel for expired stock');
  }

  const pack = resolveUnitsPerPack(product) || 0;
  const useLoose = pack > 1;
  const effectiveLoose = useLoose ? looseDelta : 0;
  if (!useLoose && looseDelta) {
    throw new Error('This item does not use loose tablet stock');
  }

  if (useLoose) {
    const nowTabs = productTabletsAvailable(product, pack);
    const deltaTabs = stripDelta * pack + effectiveLoose;
    if (nowTabs + deltaTabs < 0) {
      throw new Error('Stock cannot go below zero');
    }
  } else {
    const nextStock = (product.stock || 0) + stripDelta;
    if (nextStock < 0) throw new Error('Stock cannot go below zero');
  }

  const batchMode = await isBatchInventoryEnabled(client);
  const batchId = rawBatchId ? String(rawBatchId) : null;
  if (batchId) {
    const batch = await client.product_batches.findFirst({ where: { id: batchId, product_id: product.id } });
    if (!batch) throw new Error('Batch not found for this product');
  }
  if (batchMode && (stripDelta < 0 || effectiveLoose < 0) && !allowUndirectedDeduct && !batchId) {
    const hasBatches = await client.product_batches.findFirst({
      where: { product_id: product.id, OR: [{ quantity: { gt: 0 } }, { loose_qty: { gt: 0 } }] },
      select: { id: true },
    });
    if (hasBatches) {
      throw new Error('Select batch to deduct from');
    }
  }

  const id = uuidv4();
  const adjustmentNumber = await nextAdjustmentNumber(client);
  let storedNotes = typeof notes === 'string' && notes.trim() ? notes.trim() : null;
  if (batchId) {
    storedNotes = storedNotes ? `${storedNotes} [batch:${batchId}]` : `[batch:${batchId}]`;
  }

  let batchMeta = {
    batchId: batchId || null,
    batchNo: null,
    expiryDate: null,
    unitCost: Number(product.cost_price) || 0,
    lossValue: 0,
  };
  if (batchId) {
    const batch = await client.product_batches.findFirst({ where: { id: batchId, product_id: product.id } });
    batchMeta = {
      batchId,
      batchNo: batch.batch_no || null,
      expiryDate: batch.expiry_date || null,
      unitCost: Number(batch.cost_price) || Number(product.cost_price) || 0,
      lossValue: 0,
    };
  }

  if (stripDelta < 0 || effectiveLoose < 0) {
    const unitCost = batchMeta.unitCost || Number(product.cost_price) || 0;
    batchMeta.unitCost = unitCost;
    const stripLoss = stripDelta < 0 ? Math.abs(stripDelta) * unitCost : 0;
    const tabCost = useLoose && pack > 1 ? unitCost / pack : unitCost;
    const looseLoss = effectiveLoose < 0 ? Math.abs(effectiveLoose) * tabCost : 0;
    batchMeta.lossValue = stripLoss + looseLoss;
  }

  const adjBatchNo =
    reason === 'expired'
      ? 'EXP-DIS'
      : String(product.batch_no || '').trim() && !/^(ADJ|EXP-DIS|RTN)$/i.test(String(product.batch_no).trim())
        ? product.batch_no
        : '';

  await client.stock_adjustments.create({
    data: {
      id,
      adjustment_number: adjustmentNumber,
      product_id: product.id,
      product_name: product.name,
      quantity_delta: stripDelta,
      loose_qty_delta: effectiveLoose,
      reason,
      notes: storedNotes,
      batch_id: batchMeta.batchId,
      batch_no: batchMeta.batchNo,
      expiry_date: batchMeta.expiryDate,
      unit_cost: batchMeta.unitCost,
      loss_value: batchMeta.lossValue,
    },
  });

  if (batchMode) {
    if (stripDelta > 0) {
      if (batchId && !allowUndirectedDeduct) {
        const target = await client.product_batches.findUnique({ where: { id: batchId } });
        await client.product_batches.update({
          where: { id: batchId },
          data: { quantity: (Number(target?.quantity) || 0) + stripDelta, updated_at: nowSqlText() },
        });
        await syncProductFromBatches(client, product.id);
      } else {
        // Count surplus / untargeted add: new batch — never inflate FEFO head.
        // Always require an explicit expiry — do not inherit product.expiry_date
        // (stale master expiry would create a misleading batch).
        const explicitExp =
          typeof newStockExpiryDate === 'string' && newStockExpiryDate.trim() ? newStockExpiryDate.trim() : '';
        if (!explicitExp) {
          throw new Error(`Expiry date required to add stock for ${product.name}`);
        }
        const exp = explicitExp;
        if (isMissingExpiry(exp)) {
          throw new Error(`Expiry date required to add stock for ${product.name}`);
        }
        const newBatchId = await addBatchStock(client, {
          productId: product.id,
          batchNo:
            (typeof newStockBatchNo === 'string' && newStockBatchNo.trim()) || adjBatchNo || product.batch_no || '',
          expiryDate: exp,
          quantity: stripDelta,
          costPrice: product.cost_price,
        });
        if (newBatchId) {
          batchMeta.batchId = newBatchId;
          batchMeta.batchNo = adjBatchNo || product.batch_no || '';
          batchMeta.expiryDate = exp;
          await client.stock_adjustments.update({
            where: { id },
            data: { batch_id: newBatchId, batch_no: batchMeta.batchNo, expiry_date: exp },
          });
        }
      }
    } else if (stripDelta < 0) {
      if (useLoose) {
        await deductPackStripsFromBatch(client, product.id, batchId, stripDelta, pack);
      } else if (batchId) {
        const taken = await reduceBatchStock(client, batchId, Math.abs(stripDelta));
        if (taken !== Math.abs(stripDelta)) {
          throw new Error(`Insufficient batch qty (available ${taken}, need ${Math.abs(stripDelta)})`);
        }
      } else {
        await applyStockDeltaBatchMode(client, product.id, stripDelta, {
          costPrice: product.cost_price,
          batchNo: adjBatchNo,
          expiryDate: product.expiry_date,
          preferExpiredFirst: Boolean(allowUndirectedDeduct),
        });
      }
    }

    if (effectiveLoose !== 0 && useLoose) {
      if (effectiveLoose > 0) {
        if (batchId && !allowUndirectedDeduct) {
          await restoreTabletsToBatch(client, batchId, effectiveLoose, pack);
          await syncProductFromBatches(client, product.id);
        } else {
          // Loose surplus without targeted batch — require explicit expiry (same as strip path).
          const explicitExp =
            typeof newStockExpiryDate === 'string' && newStockExpiryDate.trim() ? newStockExpiryDate.trim() : '';
          if (!explicitExp) {
            throw new Error(`Expiry date required to add stock for ${product.name}`);
          }
          const exp = explicitExp;
          if (isMissingExpiry(exp)) {
            throw new Error(`Expiry date required to add stock for ${product.name}`);
          }
          const newBatchId = await addBatchStock(client, {
            productId: product.id,
            batchNo:
              (typeof newStockBatchNo === 'string' && newStockBatchNo.trim()) || adjBatchNo || product.batch_no || '',
            expiryDate: exp,
            quantity: 0,
            looseQty: effectiveLoose,
            costPrice: product.cost_price,
          });
          if (newBatchId) {
            batchMeta.batchId = newBatchId;
            batchMeta.batchNo = adjBatchNo || product.batch_no || '';
            batchMeta.expiryDate = exp;
            await client.stock_adjustments.update({
              where: { id },
              data: { batch_id: newBatchId, batch_no: batchMeta.batchNo, expiry_date: exp },
            });
          }
        }
      } else {
        const need = Math.abs(effectiveLoose);
        if (batchId) {
          await deductTabletsFromBatch(client, batchId, need, pack);
        } else {
          await deductTabletsFefo(client, product.id, need, pack);
        }
        await syncProductFromBatches(client, product.id);
      }
    }

    await consolidateSyntheticBatches(client, product.id);
  } else if (useLoose) {
    if (stripDelta !== 0) {
      const nextStock = (product.stock || 0) + stripDelta;
      if (nextStock < 0) throw new Error('Stock cannot go below zero');
      await client.products.update({
        where: { id: product.id },
        data: { stock: nextStock, updated_at: nowSqlText() },
      });
    }
    if (effectiveLoose > 0) {
      await restoreTabletsToProduct(client, product.id, effectiveLoose, pack);
    } else if (effectiveLoose < 0) {
      const fresh = await client.products.findUnique({ where: { id: product.id } });
      await deductTabletsFromProduct(client, fresh, Math.abs(effectiveLoose), pack);
    }
  } else {
    const nextStock = (product.stock || 0) + stripDelta;
    if (nextStock < 0) throw new Error('Stock cannot go below zero');
    await client.products.update({
      where: { id: product.id },
      data: { stock: nextStock, updated_at: nowSqlText() },
    });
  }

  const row = await client.stock_adjustments.findUnique({ where: { id } });
  return {
    adjustment: row,
    product: await productStockSnapshot(client, product.id),
    summaryParts: {
      stripDelta,
      effectiveLoose,
      reason,
      batchMeta,
      productName: product.name,
      adjustmentNumber,
      id,
    },
  };
}

async function reverseStockAdjustmentImpl(client, row) {
  const delta = Number(row.quantity_delta) || 0;
  const looseDelta = Number(row.loose_qty_delta) || 0;
  const batchNote = String(row.notes || '').match(/\[batch:([^\]]+)\]/);
  const batchId = row.batch_id || (batchNote ? batchNote[1] : null);
  const product = await client.products.findUnique({ where: { id: row.product_id } });
  if (!product) throw new Error('Product not found');
  const pack = resolveUnitsPerPack(product) || 0;
  const useLoose = pack > 1;

  if (await isBatchInventoryEnabled(client)) {
    if (delta !== 0) {
      if (useLoose) {
        if (delta < 0) {
          await restorePackStripsToBatch(client, row.product_id, batchId, delta, pack);
        } else {
          await deductPackStripsFromBatch(client, row.product_id, batchId, delta, pack);
        }
      } else if (batchId && delta < 0) {
        const batch = await client.product_batches.findUnique({ where: { id: batchId } });
        await client.product_batches.update({
          where: { id: batchId },
          data: { quantity: (Number(batch?.quantity) || 0) + Math.abs(delta), updated_at: nowSqlText() },
        });
        await syncProductFromBatches(client, row.product_id);
      } else if (batchId && delta > 0) {
        const taken = await reduceBatchStock(client, batchId, delta);
        if (taken !== delta) {
          throw new Error(`Insufficient batch qty to reverse (available ${taken}, need ${delta})`);
        }
      } else {
        await applyStockDeltaBatchMode(client, row.product_id, -delta, {
          batchNo: product.batch_no || '',
          expiryDate: product.expiry_date || null,
          costPrice: product.cost_price || 0,
        });
      }
    }

    if (useLoose && looseDelta !== 0) {
      if (looseDelta > 0) {
        if (batchId) {
          await deductTabletsFromBatch(client, batchId, looseDelta, pack);
        } else {
          await deductTabletsFefo(client, row.product_id, looseDelta, pack);
        }
        await syncProductFromBatches(client, row.product_id);
      } else {
        const tabs = Math.abs(looseDelta);
        const fefoHead = batchId ? null : await getFefoHeadBatch(client, row.product_id);
        const targetId = batchId || fefoHead?.id || null;
        if (!targetId) {
          await addBatchStock(client, {
            productId: row.product_id,
            batchNo: product.batch_no || '',
            expiryDate: product.expiry_date || null,
            quantity: 0,
            looseQty: tabs,
            costPrice: product.cost_price || 0,
          });
        } else {
          await restoreTabletsToBatch(client, targetId, tabs, pack);
          await syncProductFromBatches(client, row.product_id);
        }
      }
    }

    await consolidateSyntheticBatches(client, row.product_id);
  } else if (useLoose) {
    if (delta !== 0) {
      const stock = Number(product.stock) || 0;
      if (delta > 0 && stock + 0.001 < delta) {
        throw new Error(`Cannot reverse ${product.name}: stock short (need ${delta}, have ${stock})`);
      }
      await client.products.update({
        where: { id: row.product_id },
        data: { stock: stock - delta, updated_at: nowSqlText() },
      });
    }
    const fresh = await client.products.findUnique({ where: { id: row.product_id } });
    if (looseDelta > 0) {
      const avail = productTabletsAvailable(fresh, pack);
      if (avail + 0.001 < looseDelta) {
        throw new Error(`Cannot reverse ${product.name}: tablets short (need ${looseDelta}, have ${avail})`);
      }
      await deductTabletsFromProduct(client, fresh, looseDelta, pack);
    } else if (looseDelta < 0) {
      await restoreTabletsToProduct(client, row.product_id, Math.abs(looseDelta), pack);
    }
  } else {
    const stock = Number(product.stock) || 0;
    if (delta > 0 && stock + 0.001 < delta) {
      throw new Error(`Cannot reverse ${product.name}: stock short (need ${delta}, have ${stock})`);
    }
    await client.products.update({
      where: { id: row.product_id },
      data: { stock: stock - delta, updated_at: nowSqlText() },
    });
  }

  await client.stock_adjustments.delete({ where: { id: row.id } });
  return productStockSnapshot(client, row.product_id);
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

/** Bind every granular helper above to a single Prisma client (root or tx). */
function buildOps(client) {
  return {
    // Raw Prisma client (or interactive-transaction `tx`) this ops object is bound
    // to — lets callers run their own document-row queries (e.g. purchases,
    // invoices) inside the same stockService.transaction(...) block via a
    // tx-bound repository, without opening a nested transaction.
    client,

    readTemplateConfig: () => readTemplateConfig(client),
    isBatchInventoryEnabled: () => isBatchInventoryEnabled(client),
    readShopTimezone: () => readShopTimezone(client),

    getProductBatches: (productId, opts) => getProductBatches(client, productId, opts),
    getFefoHeadBatch: (productId) => getFefoHeadBatch(client, productId),
    getSellableHeadBatch: (productId) => getSellableHeadBatch(client, productId),
    pruneEmptyBatches: (productId) => pruneEmptyBatches(client, productId),
    syncProductFromBatches: (productId) => syncProductFromBatches(client, productId),
    ensureBatchesFromProduct: (productId) => ensureBatchesFromProduct(client, productId),
    addBatchStock: (params) => addBatchStock(client, params),
    reduceBatchStock: (batchId, quantity, opts) => reduceBatchStock(client, batchId, quantity, opts),
    deductFefo: (productId, qty) => deductFefo(client, productId, qty),
    deductFromBatch: (batchId, qty) => deductFromBatch(client, batchId, qty),
    validateBatchSaleItem: (batchId, productName, opts) => validateBatchSaleItem(client, batchId, productName, opts),
    validateFefoSaleItem: (productId, productName) => validateFefoSaleItem(client, productId, productName),
    restoreBatchAllocations: (allocations, fallbackProductId) =>
      restoreBatchAllocations(client, allocations, fallbackProductId),
    upsertProductOpeningBatch: (productId, params) => upsertProductOpeningBatch(client, productId, params),
    restoreSaleReturn: (soldItem, returnQty, alreadyReturnedQty) =>
      restoreSaleReturn(client, soldItem, returnQty, alreadyReturnedQty),
    deductStoredAllocations: (allocations, fallbackProductId) =>
      deductStoredAllocations(client, allocations, fallbackProductId),
    applyStockDeltaBatchMode: (productId, delta, opts) => applyStockDeltaBatchMode(client, productId, delta, opts),
    deductFefoExpiredFirst: (productId, qty) => deductFefoExpiredFirst(client, productId, qty),
    consolidateSyntheticBatches: (productId) => consolidateSyntheticBatches(client, productId),

    deductTabletsFromBatchRow: (batch, pack, tabletsNeeded) =>
      deductTabletsFromBatchRow(client, batch, pack, tabletsNeeded),
    deductTabletsFromBatch: (batchId, tabletsNeeded, pack) => deductTabletsFromBatch(client, batchId, tabletsNeeded, pack),
    deductTabletsFefo: (productId, tabletsNeeded, pack) => deductTabletsFefo(client, productId, tabletsNeeded, pack),
    deductTabletsFromProduct: (product, tabletsNeeded, pack) =>
      deductTabletsFromProduct(client, product, tabletsNeeded, pack),
    restoreTabletsToBatch: (batchId, tablets, pack) => restoreTabletsToBatch(client, batchId, tablets, pack),
    restoreTabletsToProduct: (productId, tablets, pack) => restoreTabletsToProduct(client, productId, tablets, pack),
    syncProductLooseFromBatches: (productId, pack) => syncProductLooseFromBatches(client, productId, pack),

    sellProductUnit: (params) => sellProductUnit(client, params),
    restoreProductUnit: (unitId) => restoreProductUnit(client, unitId),
    syncProductStockFromUnits: (productId) => syncProductStockFromUnits(client, productId),

    productStockSnapshot: (productId) => productStockSnapshot(client, productId),
    nextAdjustmentNumber: () => nextAdjustmentNumber(client),
    getAdjustmentById: (id) => client.stock_adjustments.findUnique({ where: { id } }),

    // Bound (no new transaction) — safe to call multiple times inside a single
    // stockService.transaction(...) block, e.g. bulk stock-adjustment posting.
    createStockAdjustment: (body) => createStockAdjustmentImpl(client, body),
    reverseStockAdjustment: (row) => reverseStockAdjustmentImpl(client, row),
  };
}

/**
 * Create the stock service bound to `prisma`. All granular ops run directly
 * against `prisma` (autocommit); `createStockAdjustment` / `reverseStockAdjustment`
 * / `transaction` open a single interactive `prisma.$transaction` internally so
 * stock-adjustment mutations use Prisma interactive transactions internally.
 */
export function createStockService(prisma) {
  const ops = buildOps(prisma);

  return {
    ...ops,

    /** Run `fn` with every op above bound to a single interactive transaction. */
    transaction(fn, options) {
      return prisma.$transaction(async (tx) => fn(buildOps(tx)), { timeout: 30000, ...options });
    },

    // Top-level convenience wrappers — each opens its own single transaction.
    // For posting several adjustments atomically in one transaction (bulk route),
    // use `stockService.transaction((ops) => ...ops.createStockAdjustment(...))` instead.
    async createStockAdjustment(body) {
      return prisma.$transaction(async (tx) => createStockAdjustmentImpl(tx, body), { timeout: 30000 });
    },

    async reverseStockAdjustment(row) {
      return prisma.$transaction(async (tx) => reverseStockAdjustmentImpl(tx, row), { timeout: 30000 });
    },
  };
}
