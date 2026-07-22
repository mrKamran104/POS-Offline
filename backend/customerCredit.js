/**
 * Customer credit / AR helpers (shared by credit ledger + aging).
 */

export function invoicePaymentSplit(row) {
  const total = Number(row.total) || 0;
  let cash = Number(row.cash_amount) || 0;
  let card = Number(row.card_amount) || 0;
  let credit = Number(row.credit_amount) || 0;
  let bank = Number(row.bank_amount) || 0;
  let cheque = Number(row.cheque_amount) || 0;
  let jazzcash = Number(row.jazzcash_amount) || 0;
  let easypaisa = Number(row.easypaisa_amount) || 0;
  const sum = cash + card + credit + bank + cheque + jazzcash + easypaisa;
  if (sum <= 0 && total > 0) {
    const method = row.payment_method || 'cash';
    if (method === 'card') card = total;
    else if (method === 'credit') credit = total;
    else if (method === 'bank') bank = total;
    else if (method === 'cheque') cheque = total;
    else if (method === 'jazzcash') jazzcash = total;
    else if (method === 'easypaisa') easypaisa = total;
    else cash = total;
  }
  if ((row.payment_method || 'cash') === 'cash' && cash > total && total > 0) {
    cash = total;
  }
  return { cash, card, credit, bank, cheque, jazzcash, easypaisa, total };
}

export function invoiceCreditPortion(row) {
  return invoicePaymentSplit(row).credit;
}

export function customerCreditReturns(db, customerId) {
  const creditReturnRows = db
    .prepare(
      `SELECT r.total as return_total, i.total as invoice_total, i.credit_amount, i.payment_method,
              i.cash_amount, i.card_amount, i.bank_amount, i.cheque_amount,
              i.jazzcash_amount, i.easypaisa_amount
       FROM returns r
       INNER JOIN invoices i ON i.id = r.invoice_id
       WHERE i.customer_id = ?`
    )
    .all(customerId);
  return creditReturnRows.reduce((s, r) => {
    const credit = invoiceCreditPortion(r);
    const invTotal = Number(r.invoice_total) || 0;
    if (credit <= 0 || invTotal <= 0) return s;
    return s + (Number(r.return_total) || 0) * Math.min(1, credit / invTotal);
  }, 0);
}

export function customerCreditSales(db, customerId) {
  const invoices = db.prepare(`SELECT * FROM invoices WHERE customer_id = ?`).all(customerId);
  return invoices.reduce((s, inv) => s + invoiceCreditPortion(inv), 0);
}

/**
 * AR due = opening + credit sales − proportional credit returns − collections.
 * May be negative when returns/collections exceed AR (customer credit).
 */
export function customerCreditBalance(db, customerId) {
  const customer = db.prepare('SELECT opening_balance FROM customers WHERE id = ?').get(customerId);
  const opening = Number(customer?.opening_balance) || 0;
  const creditSales = customerCreditSales(db, customerId);
  const creditReturns = customerCreditReturns(db, customerId);
  const payments =
    db
      .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM credit_payments WHERE customer_id = ?`)
      .get(customerId)?.total || 0;
  return Math.round((opening + creditSales - creditReturns - payments) * 1000) / 1000;
}

/**
 * Remaining AR layers after FIFO apply of returns+payments (opening first, then oldest invoices).
 * Used for aging — only open remainder ages.
 */
export function customerOpenCreditLayers(db, customerId) {
  const customer = db
    .prepare('SELECT opening_balance, created_at FROM customers WHERE id = ?')
    .get(customerId);
  if (!customer) return [];

  const layers = [];
  const opening = Number(customer.opening_balance) || 0;
  if (opening > 0.001) {
    layers.push({ at: customer.created_at || null, amount: opening });
  }

  const invoices = db
    .prepare(`SELECT * FROM invoices WHERE customer_id = ? ORDER BY created_at ASC`)
    .all(customerId);
  for (const inv of invoices) {
    const credit = invoiceCreditPortion(inv);
    if (credit > 0.001) {
      layers.push({ at: inv.created_at || null, amount: credit });
    }
  }

  let apply =
    (Number(customerCreditReturns(db, customerId)) || 0) +
    (Number(
      db
        .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM credit_payments WHERE customer_id = ?`)
        .get(customerId)?.total
    ) || 0);

  for (const layer of layers) {
    if (apply <= 0.001) break;
    const take = Math.min(layer.amount, apply);
    layer.amount = Math.round((layer.amount - take) * 1000) / 1000;
    apply = Math.round((apply - take) * 1000) / 1000;
  }

  return layers.filter((l) => l.amount > 0.001);
}

/** Oldest open credit date for aging (FIFO-aware). */
export function oldestCreditInvoiceAt(db, customerId) {
  const open = customerOpenCreditLayers(db, customerId);
  if (!open.length) return null;
  return open[0].at;
}

export function normalizeCreditPayMethod(method) {
  const m = String(method || 'cash').toLowerCase().trim();
  if (['cash', 'card', 'bank', 'cheque', 'jazzcash', 'easypaisa'].includes(m)) return m;
  return 'cash';
}

export function customerHasLedgerActivity(db, customerId) {
  const invoices =
    db.prepare('SELECT COUNT(*) as c FROM invoices WHERE customer_id = ?').get(customerId)?.c || 0;
  if (invoices > 0) return true;
  const returns =
    db.prepare('SELECT COUNT(*) as c FROM returns WHERE customer_id = ?').get(customerId)?.c || 0;
  if (returns > 0) return true;
  const payments =
    db.prepare('SELECT COUNT(*) as c FROM credit_payments WHERE customer_id = ?').get(customerId)
      ?.c || 0;
  if (payments > 0) return true;
  try {
    const held =
      db.prepare('SELECT COUNT(*) as c FROM held_bills WHERE customer_id = ?').get(customerId)?.c ||
      0;
    if (held > 0) return true;
  } catch {
    /* optional */
  }
  try {
    // Only open quotes lock opening — cancelled quotes should not trap the master
    const quotations =
      db
        .prepare(
          `SELECT COUNT(*) as c FROM quotations WHERE customer_id = ? AND status = 'open'`
        )
        .get(customerId)?.c || 0;
    if (quotations > 0) return true;
  } catch {
    /* optional */
  }
  return false;
}
