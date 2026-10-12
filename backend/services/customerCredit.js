/**
 * Customer credit / AR helpers (shared by credit ledger + aging).
 */
import { saleReturnGross } from '../reportHelpers.js';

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

function creditReturnsFromRows(creditReturnRows) {
  return creditReturnRows.reduce((s, r) => {
    const credit = invoiceCreditPortion(r);
    const invTotal = Number(r.invoice_total) || 0;
    if (credit <= 0 || invTotal <= 0) return s;
    const gross = saleReturnGross(null, {
      subtotal: r.return_subtotal ?? r.subtotal,
      discount: r.return_discount ?? r.discount,
      tax: r.return_tax ?? r.tax,
      total: r.return_total ?? r.total,
      invoice_id: r.invoice_id,
      invoice_subtotal: r.invoice_subtotal,
      invoice_discount: r.invoice_discount,
      invoice_tax: r.invoice_tax,
      invoice_total: r.invoice_total,
    });
    return s + gross * Math.min(1, credit / invTotal);
  }, 0);
}

function buildAgingFromLoadedData({
  customers,
  invoices,
  returns,
  paymentRows,
  timeZone = 'Asia/Karachi',
  toDateKeyInTz,
}) {
  const dateKey =
    typeof toDateKeyInTz === 'function'
      ? toDateKeyInTz
      : (v) => String(v || '').slice(0, 10);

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
      const gross = saleReturnGross(null, {
        subtotal: r.subtotal,
        discount: r.discount,
        tax: r.tax,
        total: r.total,
        invoice_id: r.invoice_id,
        invoice_subtotal: r.invoice_subtotal,
        invoice_discount: r.invoice_discount,
        invoice_tax: r.invoice_tax,
        invoice_total: r.invoice_total,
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

export function createCustomerCreditService(customersRepository) {
  async function creditSales(customerId) {
    const invoices = await customersRepository.listInvoicesForCustomer(customerId);
    return invoices.reduce((s, inv) => s + invoiceCreditPortion(inv), 0);
  }

  async function creditReturns(customerId) {
    const rows = await customersRepository.listCreditReturnRows(customerId);
    return creditReturnsFromRows(rows);
  }

  async function creditBalance(customerId) {
    const customer = await customersRepository.getById(customerId);
    const opening = Number(customer?.opening_balance) || 0;
    const sales = await creditSales(customerId);
    const returns = await creditReturns(customerId);
    const payments = await customersRepository.sumCreditPayments(customerId);
    return Math.round((opening + sales - returns - payments) * 100) / 100;
  }

  /**
   * Block credit that would push AR past the customer's credit_limit.
   * @param creditDelta - amount of NEW credit being added (use newCredit − oldCredit on invoice edit).
   * Limit 0 = unlimited.
   */
  async function assertCreditLimit(customerId, creditDelta) {
    const delta = Math.round((Number(creditDelta) || 0) * 100) / 100;
    if (!customerId || delta <= 0.001) return { ok: true };
    const customer = await customersRepository.getById(customerId);
    if (!customer) return { ok: false, status: 400, error: 'Customer not found' };
    const limit = Math.max(0, Number(customer.credit_limit) || 0);
    if (limit <= 0) return { ok: true };
    const due = await creditBalance(customerId);
    const projected = Math.round((due + delta) * 100) / 100;
    if (projected > limit + 0.001) {
      const name = String(customer.name || 'Customer').trim() || 'Customer';
      return {
        ok: false,
        status: 400,
        error: `Credit limit exceeded for ${name}: due ${due.toFixed(2)} + this credit ${delta.toFixed(2)} > limit ${limit.toFixed(2)}.`,
      };
    }
    return { ok: true };
  }

  /**
   * All customer AR balances in a few queries (replaces N×3 per-customer lookups).
   */
  async function listCreditBalances() {
    const [customers, invoices, returns, paymentRows] = await Promise.all([
      customersRepository.listOrderedByName(),
      customersRepository.listAllInvoices(),
      customersRepository.listAllCreditReturnRows(),
      customersRepository.sumPaymentsGrouped(),
    ]);
    const invoicesByCustomer = new Map();
    for (const inv of invoices || []) {
      const cid = inv.customer_id;
      if (!cid) continue;
      if (!invoicesByCustomer.has(cid)) invoicesByCustomer.set(cid, []);
      invoicesByCustomer.get(cid).push(inv);
    }
    const returnsByCustomer = new Map();
    for (const r of returns || []) {
      const cid = r.customer_id;
      if (!cid) continue;
      if (!returnsByCustomer.has(cid)) returnsByCustomer.set(cid, []);
      returnsByCustomer.get(cid).push(r);
    }
    const paymentsByCustomer = new Map(
      (paymentRows || []).map((r) => [r.customer_id, Number(r.total) || 0])
    );

    const rows = [];
    for (const c of customers) {
      const opening = Number(c.opening_balance) || 0;
      const custInvs = invoicesByCustomer.get(c.id) || [];
      const creditSalesAmt = custInvs.reduce((s, inv) => s + invoiceCreditPortion(inv), 0);
      const creditReturnsAmt = creditReturnsFromRows(returnsByCustomer.get(c.id) || []);
      const payments = paymentsByCustomer.get(c.id) || 0;
      const balance = Math.round((opening + creditSalesAmt - creditReturnsAmt - payments) * 100) / 100;
      if (
        creditSalesAmt > 0 ||
        payments > 0 ||
        opening > 0 ||
        Math.abs(balance) > 0.001
      ) {
        rows.push({
          customerId: c.id,
          customerName: c.name,
          phone: c.phone,
          email: c.email || undefined,
          address: c.address || undefined,
          openingBalance: opening,
          creditSales: Math.round(creditSalesAmt * 100) / 100,
          creditReturns: Math.round(creditReturnsAmt * 100) / 100,
          payments: Math.round(payments * 100) / 100,
          balance,
        });
      }
    }
    rows.sort((a, b) => b.balance - a.balance || a.customerName.localeCompare(b.customerName));
    return rows;
  }

  return {
    customerCreditSales: creditSales,
    customerCreditReturns: creditReturns,
    customerCreditBalance: creditBalance,
    assertCreditLimit,
    listCreditBalances,
    customerHasLedgerActivity(customerId) {
      return customersRepository.hasLedgerActivity(customerId);
    },
    async buildCustomerAgingReport({ timeZone = 'Asia/Karachi', toDateKeyInTz } = {}) {
      const [customers, invoices, returns, paymentRows] = await Promise.all([
        customersRepository.listCustomersForAging(),
        customersRepository.listAllInvoices(),
        customersRepository.listAllCreditReturnRows(),
        customersRepository.sumPaymentsGrouped(),
      ]);
      return buildAgingFromLoadedData({
        customers,
        invoices,
        returns,
        paymentRows,
        timeZone,
        toDateKeyInTz,
      });
    },
  };
}
