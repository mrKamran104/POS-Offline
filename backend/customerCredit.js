/**
 * Customer credit / AR helpers (shared by credit ledger + aging).
 */
import { saleReturnGross } from './reportHelpers.js';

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
      `SELECT r.id as return_id, r.subtotal as return_subtotal, r.tax as return_tax,
              r.total as return_total, r.invoice_id, COALESCE(r.discount, 0) as return_discount,
              i.total as invoice_total, i.credit_amount, i.payment_method,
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
    // Tax-aware gross (subtotal + tax) — a raw return_total on legacy rows can be
    // items-only, which would under-reduce AR on a full return of a taxed sale.
    const gross = saleReturnGross(db, {
      subtotal: r.return_subtotal,
      discount: r.return_discount,
      tax: r.return_tax,
      total: r.return_total,
      invoice_id: r.invoice_id,
    });
    return s + gross * Math.min(1, credit / invTotal);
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
  return Math.round((opening + creditSales - creditReturns - payments) * 100) / 100;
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
    layer.amount = Math.round((layer.amount - take) * 100) / 100;
    apply = Math.round((apply - take) * 100) / 100;
  }

  return layers.filter((l) => l.amount > 0.001);
}

/** Oldest open credit date for aging (FIFO-aware). */
export function oldestCreditInvoiceAt(db, customerId) {
  const open = customerOpenCreditLayers(db, customerId);
  if (!open.length) return null;
  return open[0].at;
}

/**
 * Aging report without N+1: load invoices / returns / payments once, then
 * compute balance + oldest open layer per customer in memory.
 */
export function buildCustomerAgingReport(db, { timeZone = 'Asia/Karachi', toDateKeyInTz }) {
  const dateKey =
    typeof toDateKeyInTz === 'function'
      ? toDateKeyInTz
      : (v) => String(v || '').slice(0, 10);

  const customers = db
    .prepare('SELECT id, name, phone, opening_balance, created_at FROM customers')
    .all();
  const invoices = db.prepare('SELECT * FROM invoices').all();
  const returns = db
    .prepare(
      `SELECT r.subtotal, r.tax, r.total, r.invoice_id, COALESCE(r.discount, 0) AS discount,
              i.customer_id, i.total AS invoice_total,
              i.credit_amount, i.payment_method,
              i.cash_amount, i.card_amount, i.bank_amount, i.cheque_amount,
              i.jazzcash_amount, i.easypaisa_amount
       FROM returns r
       INNER JOIN invoices i ON i.id = r.invoice_id`
    )
    .all();
  const paymentRows = db
    .prepare(
      `SELECT customer_id, COALESCE(SUM(amount), 0) AS total
       FROM credit_payments
       GROUP BY customer_id`
    )
    .all();

  const paymentsByCustomer = new Map(
    paymentRows.map((p) => [p.customer_id, Number(p.total) || 0])
  );
  const invoicesByCustomer = new Map();
  for (const inv of invoices) {
    if (!inv.customer_id) continue;
    if (!invoicesByCustomer.has(inv.customer_id)) invoicesByCustomer.set(inv.customer_id, []);
    invoicesByCustomer.get(inv.customer_id).push(inv);
  }
  const returnsByCustomer = new Map();
  for (const r of returns) {
    if (!r.customer_id) continue;
    if (!returnsByCustomer.has(r.customer_id)) returnsByCustomer.set(r.customer_id, []);
    returnsByCustomer.get(r.customer_id).push(r);
  }

  const todayKey = dateKey(new Date(), timeZone);
  const rows = [];

  for (const c of customers) {
    const opening = Number(c.opening_balance) || 0;
    const custInvs = invoicesByCustomer.get(c.id) || [];
    const creditSales = custInvs.reduce((s, inv) => s + invoiceCreditPortion(inv), 0);

    let creditReturns = 0;
    for (const r of returnsByCustomer.get(c.id) || []) {
      const credit = invoiceCreditPortion(r);
      const invTotal = Number(r.invoice_total) || 0;
      if (credit <= 0 || invTotal <= 0) continue;
      const gross = saleReturnGross(db, {
        subtotal: r.subtotal,
        discount: r.discount,
        tax: r.tax,
        total: r.total,
        invoice_id: r.invoice_id,
      });
      creditReturns += gross * Math.min(1, credit / invTotal);
    }

    const payments = paymentsByCustomer.get(c.id) || 0;
    const balance = Math.round((opening + creditSales - creditReturns - payments) * 100) / 100;
    if (balance <= 0.001) continue;

    const layers = [];
    if (opening > 0.001) {
      layers.push({ at: c.created_at || null, amount: opening });
    }
    const sortedInvs = [...custInvs].sort((a, b) =>
      String(a.created_at || '').localeCompare(String(b.created_at || ''))
    );
    for (const inv of sortedInvs) {
      const credit = invoiceCreditPortion(inv);
      if (credit > 0.001) layers.push({ at: inv.created_at || null, amount: credit });
    }

    let apply = Math.round((creditReturns + payments) * 100) / 100;
    for (const layer of layers) {
      if (apply <= 0.001) break;
      const take = Math.min(layer.amount, apply);
      layer.amount = Math.round((layer.amount - take) * 100) / 100;
      apply = Math.round((apply - take) * 100) / 100;
    }
    const open = layers.filter((l) => l.amount > 0.001);
    const oldestCreditAt = open.length ? open[0].at : c.created_at || null;

    let days = 0;
    if (oldestCreditAt) {
      const oldestKey = dateKey(oldestCreditAt, timeZone);
      days = Math.max(
        0,
        Math.floor(
          (Date.parse(`${todayKey}T12:00:00`) - Date.parse(`${oldestKey}T12:00:00`)) / 86400000
        )
      );
    }
    let bucket = '0-30';
    if (days > 90) bucket = '90+';
    else if (days > 60) bucket = '61-90';
    else if (days > 30) bucket = '31-60';

    rows.push({
      customerId: c.id,
      customerName: c.name,
      phone: c.phone || '',
      balance,
      daysOutstanding: days,
      bucket,
      oldestCreditAt,
    });
  }

  rows.sort((a, b) => b.balance - a.balance);
  const buckets = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
  for (const r of rows) buckets[r.bucket] += r.balance;

  return {
    asOf: todayKey,
    rows,
    totals: {
      count: rows.length,
      totalBalance: rows.reduce((s, r) => s + r.balance, 0),
    },
    buckets,
  };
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
