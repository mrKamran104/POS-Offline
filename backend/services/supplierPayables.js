/**
 * Supplier payables: balance, FIFO payment allocation to purchases, return credit.
 */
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
  if (netDue <= 0.001) return 'paid';
  if (p <= 0) return 'unpaid';
  if (p + 0.001 >= netDue) return 'paid';
  return 'partial';
}

export const SUPPLIER_REFUND_KIND = 'refund';
export const SUPPLIER_REFUND_ALLOC = JSON.stringify({ kind: SUPPLIER_REFUND_KIND });

/** Cash received from supplier to settle a credit (returns/overpay above dues). */
export function isSupplierRefundAlloc(raw) {
  if (raw == null || raw === '') return false;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed.kind === SUPPLIER_REFUND_KIND;
    }
    if (Array.isArray(parsed)) {
      return parsed.some((a) => a && a.kind === SUPPLIER_REFUND_KIND);
    }
  } catch {
    /* ignore */
  }
  return false;
}

export function parsePaymentAllocations(raw) {
  if (!raw || isSupplierRefundAlloc(raw)) return [];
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

function paymentCreditEffects(rows) {
  let unallocated = 0;
  let refunds = 0;
  for (const row of rows || []) {
    const amt = Number(row.amount) || 0;
    if (isSupplierRefundAlloc(row.allocations)) {
      refunds += amt;
      continue;
    }
    const allocated = parsePaymentAllocations(row.allocations).reduce(
      (s, a) => s + (Number(a.amount) || 0),
      0
    );
    unallocated += Math.max(0, amt - allocated);
  }
  return {
    unallocated: Math.round(unallocated * 100) / 100,
    refunds: Math.round(refunds * 100) / 100,
  };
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

export function createSupplierPayablesService(suppliersRepository) {
  async function purchaseReturnCredit(purchaseId) {
    return suppliersRepository.purchaseReturnCredit(purchaseId);
  }

  async function unallocatedSupplierPayments(supplierId) {
    const rows = await suppliersRepository.listPaymentAmountRows(supplierId);
    return paymentCreditEffects(rows).unallocated;
  }

  async function supplierRefundsReceived(supplierId) {
    const rows = await suppliersRepository.listPaymentAmountRows(supplierId);
    return paymentCreditEffects(rows).refunds;
  }

  async function supplierReturnCredit(supplierId) {
    const t = await suppliersRepository.sumPurchaseReturns(supplierId);
    return Math.round(t * 100) / 100;
  }

  async function supplierPayableBalance(supplierId) {
    const supplier = await suppliersRepository.getById(supplierId);
    const opening = Number(supplier?.opening_balance) || 0;
    const unpaid = await suppliersRepository.sumPurchasesUnpaid(supplierId);
    const returns = await supplierReturnCredit(supplierId);
    const effects = paymentCreditEffects(await suppliersRepository.listPaymentAmountRows(supplierId));
    return Math.round((opening + unpaid - returns - effects.unallocated + effects.refunds) * 100) / 100;
  }

  async function payableBalancesForIds(supplierRows) {
    const rows = supplierRows || [];
    const ids = rows.map((s) => s.id).filter(Boolean);
    const map = new Map();
    if (!ids.length) return map;
    const [unpaidRows, returnRows, payRows] = await Promise.all([
      suppliersRepository.unpaidBySupplierIds(ids),
      suppliersRepository.returnsSumBySupplierIds(ids),
      suppliersRepository.listPaymentAmountRowsForIds(ids),
    ]);
    const unpaidMap = new Map(unpaidRows.map((r) => [r.sid, Number(r.t) || 0]));
    const returnsMap = new Map(returnRows.map((r) => [r.sid, Number(r.t) || 0]));
    const payBySid = new Map();
    for (const row of payRows) {
      const sid = row.sid;
      if (!payBySid.has(sid)) payBySid.set(sid, []);
      payBySid.get(sid).push(row);
    }
    for (const s of rows) {
      const opening = Number(s.opening_balance) || 0;
      const unpaid = unpaidMap.get(s.id) || 0;
      const returns = Math.round((returnsMap.get(s.id) || 0) * 100) / 100;
      const effects = paymentCreditEffects(payBySid.get(s.id) || []);
      map.set(
        s.id,
        Math.round((opening + unpaid - returns - effects.unallocated + effects.refunds) * 100) / 100
      );
    }
    return map;
  }

  async function setPurchasePaid(purchaseId, newPaid, total, returnCredit = 0) {
    const t = Number(total) || 0;
    const ret = Math.max(0, Number(returnCredit) || 0);
    const paid = Math.min(Math.max(0, Number(newPaid) || 0), Math.max(0, t - ret), t);
    const status = purchasePayStatus(paid, t, ret);
    await suppliersRepository.setPurchasePaid(purchaseId, paid, status);
  }

  async function allocateSupplierPaymentToPurchases(supplierId, amount) {
    let remaining = Math.round((Number(amount) || 0) * 100) / 100;
    if (!(remaining > 0)) return [];

    const purchases = await suppliersRepository.listPurchasesForAllocation(supplierId);
    const allocations = [];
    for (const p of purchases) {
      if (remaining <= 0.001) break;
      const total = Number(p.total) || 0;
      const paid = Number(p.paid_amount) || 0;
      const ret = await purchaseReturnCredit(p.id);
      const unpaid = Math.max(0, total - paid - ret);
      if (unpaid <= 0.001) continue;
      const take = Math.min(remaining, unpaid);
      await setPurchasePaid(p.id, paid + take, total, ret);
      allocations.push({
        purchaseId: p.id,
        purchaseNumber: p.purchase_number || undefined,
        amount: Math.round(take * 100) / 100,
      });
      remaining = Math.round((remaining - take) * 100) / 100;
    }
    return allocations;
  }

  async function reverseSupplierPaymentAllocations(allocations) {
    for (const a of parsePaymentAllocations(allocations)) {
      const p = await suppliersRepository.getPurchase(a.purchaseId);
      if (!p) continue;
      const ret = await purchaseReturnCredit(p.id);
      await setPurchasePaid(
        p.id,
        (Number(p.paid_amount) || 0) - a.amount,
        Number(p.total) || 0,
        ret
      );
    }
  }

  async function allocationsByPurchaseId(supplierId) {
    const rows = await suppliersRepository.listPaymentAllocationRows(supplierId);
    const map = new Map();
    for (const row of rows) {
      for (const a of parsePaymentAllocations(row.allocations)) {
        if (!a.purchaseId) continue;
        map.set(a.purchaseId, (map.get(a.purchaseId) || 0) + a.amount);
      }
    }
    return map;
  }

  async function allocatedToPurchase(purchaseId, supplierId) {
    const map = await allocationsByPurchaseId(supplierId);
    return map.get(purchaseId) || 0;
  }

  async function supplierAgingBuckets(supplierId, todayKey, { shopTz, toDateKeyInTz }) {
    const today = todayKey;
    const supplier = await suppliersRepository.getById(supplierId);
    const opening = Number(supplier?.opening_balance) || 0;

    const purchaseRows = await suppliersRepository.listPurchasesForAllocation(supplierId);
    const layers = [];
    for (const p of purchaseRows) {
      const amount = Math.max(
        0,
        (Number(p.total) || 0) -
          (Number(p.paid_amount) || 0) -
          (await purchaseReturnCredit(p.id))
      );
      if (amount <= 0.001) continue;
      layers.push({
        due: p.due_date
          ? String(p.due_date).slice(0, 10)
          : toDateKeyInTz(p.created_at, shopTz),
        amount,
      });
    }

    if (opening > 0.001) {
      layers.unshift({
        due: toDateKeyInTz(supplier?.created_at, shopTz),
        amount: opening,
      });
    }

    const orphanReturns = await suppliersRepository.sumOrphanPurchaseReturns(supplierId);
    let apply =
      (await unallocatedSupplierPayments(supplierId)) +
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

  return {
    supplierPayableBalance,
    payableBalancesForIds,
    supplierReturnCredit,
    unallocatedSupplierPayments,
    supplierRefundsReceived,
    allocateSupplierPaymentToPurchases,
    reverseSupplierPaymentAllocations,
    allocationsByPurchaseId,
    allocatedToPurchase,
    supplierAgingBuckets,
    supplierHasLedgerActivity(supplierId) {
      return suppliersRepository.hasLedgerActivity(supplierId);
    },
  };
}
