/**
 * Supplier payables: balance, FIFO payment allocation to purchases, return credit.
 */
import { shopTodayKey, toDateKeyInTz, readShopTimezone } from './dateKey.js';

const PAY_METHODS = new Set(['cash', 'card', 'bank']);

export function normalizeSupplierPayMethod(method) {
  const m = String(method || 'cash').toLowerCase().trim();
  return PAY_METHODS.has(m) ? m : 'cash';
}

export function purchasePayStatus(paid, total, returnCredit = 0) {
  const p = Number(paid) || 0;
  const t = Number(total) || 0;
  const ret = Math.max(0, Number(returnCredit) || 0);
  const netDue = Math.max(0, t - ret);
  if (netDue <= 0.001) return 'paid'; // fully returned (or zero bill)
  if (p <= 0) return 'unpaid';
  if (p + 0.001 >= netDue) return 'paid';
  return 'partial';
}

/** Sum of return credits posted against a single purchase bill. */
export function purchaseReturnCredit(db, purchaseId) {
  if (!purchaseId) return 0;
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns WHERE purchase_id = ?`
    )
    .get(purchaseId);
  return Math.round((Number(row?.t) || 0) * 100) / 100;
}

export function parsePaymentAllocations(raw) {
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((a) => ({
        purchaseId: a.purchaseId || a.purchase_id,
        purchaseNumber: a.purchaseNumber || a.purchase_number || undefined,
        amount: Number(a.amount) || 0,
      }))
      .filter((a) => a.purchaseId && a.amount > 0);
  } catch {
    return [];
  }
}

function setPurchasePaid(db, purchaseId, newPaid, total, returnCredit = 0) {
  const t = Number(total) || 0;
  const ret = Math.max(0, Number(returnCredit) || 0);
  // Cap paid at net bill (total − returns); never above original total
  const paid = Math.min(Math.max(0, Number(newPaid) || 0), Math.max(0, t - ret), t);
  const status = purchasePayStatus(paid, t, ret);
  db.prepare(`UPDATE purchases SET paid_amount = ?, status = ? WHERE id = ?`).run(
    paid,
    status,
    purchaseId
  );
}

/** FIFO allocate cash/bank payment onto unpaid purchase bills (net of returns). */
export function allocateSupplierPaymentToPurchases(db, supplierId, amount) {
  let remaining = Math.round((Number(amount) || 0) * 100) / 100;
  if (!(remaining > 0)) return [];

  const purchases = db
    .prepare(
      `SELECT id, purchase_number, total, paid_amount, due_date, created_at
       FROM purchases WHERE supplier_id = ?
       ORDER BY COALESCE(due_date, created_at) ASC, created_at ASC, purchase_number ASC`
    )
    .all(supplierId);

  const allocations = [];
  for (const p of purchases) {
    if (remaining <= 0.001) break;
    const total = Number(p.total) || 0;
    const paid = Number(p.paid_amount) || 0;
    const ret = purchaseReturnCredit(db, p.id);
    const unpaid = Math.max(0, total - paid - ret);
    if (unpaid <= 0.001) continue;
    const take = Math.min(remaining, unpaid);
    setPurchasePaid(db, p.id, paid + take, total, ret);
    allocations.push({
      purchaseId: p.id,
      purchaseNumber: p.purchase_number || undefined,
      amount: Math.round(take * 100) / 100,
    });
    remaining = Math.round((remaining - take) * 100) / 100;
  }
  return allocations;
}

export function reverseSupplierPaymentAllocations(db, allocations) {
  for (const a of parsePaymentAllocations(allocations)) {
    const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(a.purchaseId);
    if (!p) continue;
    const ret = purchaseReturnCredit(db, p.id);
    setPurchasePaid(db, p.id, (Number(p.paid_amount) || 0) - a.amount, Number(p.total) || 0, ret);
  }
}

/** Sum of SPY allocations applied to a purchase (excludes bill-time paid). */
export function allocatedToPurchase(db, purchaseId, supplierId) {
  const map = allocationsByPurchaseId(db, supplierId);
  return map.get(purchaseId) || 0;
}

/** Parse all supplier payment allocations once — O(payments) instead of O(purchases×payments). */
export function allocationsByPurchaseId(db, supplierId) {
  const rows = db
    .prepare(
      `SELECT allocations FROM supplier_payments
       WHERE supplier_id = ? AND allocations IS NOT NULL AND allocations != ''`
    )
    .all(supplierId);
  const map = new Map();
  for (const row of rows) {
    for (const a of parsePaymentAllocations(row.allocations)) {
      if (!a.purchaseId) continue;
      map.set(a.purchaseId, (map.get(a.purchaseId) || 0) + a.amount);
    }
  }
  return map;
}

/**
 * Return credit against payables — full return total (paid or unpaid bill).
 * Paid-bill returns create supplier credit (negative payable) instead of $0.
 */
export function supplierReturnCredit(db, supplierId) {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns WHERE supplier_id = ?`
    )
    .get(supplierId);
  return Math.round((Number(row?.t) || 0) * 100) / 100;
}

/** Line amount: strips × TP + loose × (TP / pack). */
export function linePurchaseAmount(item, pack) {
  const received = Number(item.receivedQty ?? item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  const trade = Number(item.tradePrice) || 0;
  let amt = received * trade;
  if (pack > 1 && loose > 0) {
    amt += loose * (trade / pack);
  }
  return Math.round(amt * 100) / 100;
}

export function normalizePurchasePayMethod(method) {
  const m = String(method || 'cash').toLowerCase().trim();
  if (['cash', 'card', 'bank'].includes(m)) return m;
  return 'cash';
}

/**
 * Payable due after payments are allocated into purchases.paid_amount.
 * Unallocated SPY remainder clears opening balance (bills first via FIFO).
 * Formula: opening + Σ(total − paid) − returnCredits − unallocatedPayments
 */
export function unallocatedSupplierPayments(db, supplierId) {
  const rows = db
    .prepare('SELECT amount, allocations FROM supplier_payments WHERE supplier_id = ?')
    .all(supplierId);
  let unalloc = 0;
  for (const row of rows) {
    const amt = Number(row.amount) || 0;
    const allocated = parsePaymentAllocations(row.allocations).reduce(
      (s, a) => s + (Number(a.amount) || 0),
      0
    );
    unalloc += Math.max(0, amt - allocated);
  }
  return Math.round(unalloc * 100) / 100;
}

/**
 * Payable due (signed). Negative = supplier credit (returns/payments above dues).
 * Formula: opening + Σ(total − paid) − returnCredits − unallocatedPayments
 */
export function supplierPayableBalance(db, supplierId) {
  const supplier = db.prepare('SELECT opening_balance FROM suppliers WHERE id = ?').get(supplierId);
  const opening = Number(supplier?.opening_balance) || 0;
  const unpaid =
    db
      .prepare(
        `SELECT COALESCE(SUM(total - COALESCE(paid_amount, 0)), 0) as t
         FROM purchases WHERE supplier_id = ?`
      )
      .get(supplierId)?.t || 0;
  const returns = supplierReturnCredit(db, supplierId);
  const unallocated = unallocatedSupplierPayments(db, supplierId);
  return Math.round((opening + unpaid - returns - unallocated) * 100) / 100;
}

function bucketAmount(buckets, dueKey, today, amount) {
  const unpaid = Number(amount) || 0;
  if (unpaid <= 0.001) return;
  const due = dueKey ? String(dueKey).slice(0, 10) : '';
  if (!due || due >= today) {
    buckets.current += unpaid;
    return;
  }
  const days = Math.floor(
    (Date.parse(`${today}T12:00:00`) - Date.parse(`${due}T12:00:00`)) / 86400000
  );
  buckets.overdue += unpaid;
  if (days <= 30) buckets.d1_30 += unpaid;
  else if (days <= 60) buckets.d31_60 += unpaid;
  else if (days <= 90) buckets.d61_90 += unpaid;
  else buckets.d90_plus += unpaid;
}

/**
 * Age net payable: unpaid bills + opening, after FIFO apply of
 * unallocated payments then return credits (oldest due first).
 */
export function supplierAgingBuckets(db, supplierId, todayKey) {
  // Shop-calendar "today" (not UTC) — a bill due "today" shouldn't age into
  // overdue near midnight just because the server clock reads the next UTC day.
  const today = todayKey || shopTodayKey(db);
  const shopTz = readShopTimezone(db);
  const supplier = db
    .prepare('SELECT opening_balance, created_at FROM suppliers WHERE id = ?')
    .get(supplierId);
  const opening = Number(supplier?.opening_balance) || 0;

  const layers = db
    .prepare(
      `SELECT id, total, paid_amount, due_date, created_at
       FROM purchases WHERE supplier_id = ?
       ORDER BY COALESCE(due_date, created_at) ASC, created_at ASC`
    )
    .all(supplierId)
    .map((p) => ({
      due: p.due_date ? String(p.due_date).slice(0, 10) : toDateKeyInTz(p.created_at, shopTz),
      amount: Math.max(
        0,
        (Number(p.total) || 0) -
          (Number(p.paid_amount) || 0) -
          purchaseReturnCredit(db, p.id)
      ),
    }))
    .filter((l) => l.amount > 0.001);

  if (opening > 0.001) {
    layers.unshift({
      due: toDateKeyInTz(supplier?.created_at, shopTz),
      amount: opening,
    });
  }

  // Linked returns already netted into layers; only orphan (no purchase_id) + unallocated SPY remain
  const orphanReturns =
    db
      .prepare(
        `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns
         WHERE supplier_id = ? AND (purchase_id IS NULL OR purchase_id = '')`
      )
      .get(supplierId)?.t || 0;
  let apply =
    unallocatedSupplierPayments(db, supplierId) +
    Math.round((Number(orphanReturns) || 0) * 100) / 100;
  for (const layer of layers) {
    if (apply <= 0.001) break;
    const take = Math.min(layer.amount, apply);
    layer.amount = Math.round((layer.amount - take) * 100) / 100;
    apply = Math.round((apply - take) * 100) / 100;
  }

  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0, overdue: 0 };
  for (const layer of layers) {
    bucketAmount(buckets, layer.due, today, layer.amount);
  }
  for (const k of Object.keys(buckets)) {
    buckets[k] = Math.round(buckets[k] * 100) / 100;
  }
  return buckets;
}

export function supplierHasLedgerActivity(db, supplierId) {
  const purchases =
    db.prepare('SELECT COUNT(*) as c FROM purchases WHERE supplier_id = ?').get(supplierId)?.c || 0;
  if (purchases > 0) return true;
  const returns =
    db.prepare('SELECT COUNT(*) as c FROM purchase_returns WHERE supplier_id = ?').get(supplierId)
      ?.c || 0;
  if (returns > 0) return true;
  const payments =
    db.prepare('SELECT COUNT(*) as c FROM supplier_payments WHERE supplier_id = ?').get(supplierId)
      ?.c || 0;
  return payments > 0;
}
