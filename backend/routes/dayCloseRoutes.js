/**
 * Day close summary and held bills.
 */
import { v4 as uuidv4 } from 'uuid';
import { shopRangeUtcSql } from '../dateKey.js';
import { invoicePaymentSplit } from '../customerCredit.js';
import { normalizePurchasePayMethod } from '../supplierPayables.js';
import { saleReturnGross } from '../reportHelpers.js';
import { buildDayCloseAuditMeta, dayCloseMetaFromRow } from '../dayCloseAudit.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';
import { canAccessPage } from '../permissions.js';

export function registerDayCloseRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  salesRepository,
  supplierPayables,
  heldBillsRepository,
  writeAudit,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
  isDayCloseEnforced,
}) {
  // ===================== DAY CLOSE =====================

  function mapDayClose(row) {
    let summary = {};
    try {
      summary = JSON.parse(row.summary || '{}');
    } catch {
      summary = {};
    }
    return {
      id: row.id,
      businessDate: row.business_date,
      summary,
      openingCash: row.opening_cash || 0,
      closingCash: row.closing_cash || 0,
      notes: row.notes || undefined,
      closedBy: row.closed_by || undefined,
      closedAt: row.closed_at,
    };
  }

  async function buildDaySummary(businessDate, timeZone = 'Asia/Karachi') {
    const { startSql, endSql } = shopRangeUtcSql(businessDate, businessDate, timeZone);
    const {
      invoices,
      returns,
      purchases,
      creditPayments,
      supplierPayments,
      expenses,
    } = await salesRepository.loadDaySummaryRows({ startSql, endSql });

    const dayInvoices = invoices;
    const dayReturns = returns;
    const dayPurchases = purchases;
    const dayCreditPay = creditPayments;
    const daySupplierPay = supplierPayments;
    const dayExpenses = expenses.filter(
      (e) => (e.expense_date || toDateKeyInTz(e.created_at, timeZone)) === businessDate
    );

    const byPayment = {
      cash: 0,
      card: 0,
      credit: 0,
      bank: 0,
      cheque: 0,
      jazzcash: 0,
      easypaisa: 0,
      mixed: 0,
    };
    let salesTotal = 0;
    let profitTotal = 0;
    let discountsTotal = 0;
    let mixedCount = 0;
    for (const inv of dayInvoices) {
      const split = invoicePaymentSplit(inv);
      byPayment.cash += split.cash;
      byPayment.card += split.card;
      byPayment.credit += split.credit;
      byPayment.bank += split.bank;
      byPayment.cheque += split.cheque;
      byPayment.jazzcash += split.jazzcash;
      byPayment.easypaisa += split.easypaisa;
      if ((inv.payment_method || '') === 'mixed') {
        byPayment.mixed += inv.total || 0;
        mixedCount += 1;
      }
      salesTotal += inv.total || 0;
      profitTotal += inv.profit || 0;
      discountsTotal += Number(inv.discount) || 0;
    }

    let profitReversedTotal = 0;
    const returnsTotal = dayReturns.reduce((s, r) => {
      profitReversedTotal += Number(r.profit_reversed) || 0;
      return s + saleReturnGross(null, r);
    }, 0);
    profitTotal = Math.round((profitTotal - profitReversedTotal) * 100) / 100;

    // Drawer cash-out from returns = share of original invoice paid in cash (not full credit/card returns)
    const invoiceById = new Map(dayInvoices.map((i) => [i.id, i]));
    let returnsCashTotal = 0;
    for (const ret of dayReturns) {
      const retTotal = saleReturnGross(null, ret);
      if (retTotal <= 0) continue;
      let inv = invoiceById.get(ret.invoice_id);
      if (!inv && ret.invoice_id) {
        inv = await salesRepository.getInvoice(ret.invoice_id);
      }
      if (!inv) {
        // Unknown invoice — assume cash out (fail closed for drawer)
        returnsCashTotal += retTotal;
        continue;
      }
      const split = invoicePaymentSplit(inv);
      const invTotal = split.total || Number(inv.total) || 0;
      if (invTotal <= 0) continue;
      returnsCashTotal += retTotal * Math.min(1, (split.cash || 0) / invTotal);
    }
    returnsCashTotal = Math.round(returnsCashTotal * 100) / 100;

    const purchasesTotal = dayPurchases.reduce((s, p) => s + (p.total || 0), 0);
    let purchaseCashPaid = 0;
    for (const p of dayPurchases) {
      const paid = Number(p.paid_amount) || 0;
      if (!(paid > 0)) continue;
      if (normalizePurchasePayMethod(p.pay_method) !== 'cash') continue;
      const allocated = p.supplier_id
        ? await supplierPayables.allocatedToPurchase(p.id, p.supplier_id)
        : 0;
      purchaseCashPaid += Math.max(0, paid - allocated);
    }
    const creditCollected = dayCreditPay.reduce((s, p) => s + (p.amount || 0), 0);
    const creditCashCollected = dayCreditPay
      .filter((p) => (p.method || 'cash') === 'cash')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const supplierPaidTotal = daySupplierPay.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const supplierCashPaid = daySupplierPay
      .filter((p) => (p.method || 'cash') === 'cash')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const expensesTotal = dayExpenses.reduce((s, e) => s + (e.amount || 0), 0);
    const cashExpenses = dayExpenses
      .filter((e) => (e.method || 'cash') === 'cash')
      .reduce((s, e) => s + (e.amount || 0), 0);
    // Cash in drawer: sales cash + cash credit collections − cash-portion returns − cash expenses − supplier/purchase cash
    const estimatedCash =
      (byPayment.cash || 0) +
      creditCashCollected -
      returnsCashTotal -
      cashExpenses -
      supplierCashPaid -
      purchaseCashPaid;

    return {
      businessDate,
      timeZone,
      invoiceCount: dayInvoices.length,
      salesTotal,
      discountsTotal: Math.round(discountsTotal * 100) / 100,
      profitTotal,
      byPayment,
      mixedCount,
      returnsCount: dayReturns.length,
      returnsTotal,
      returnsCashTotal,
      purchasesCount: dayPurchases.length,
      purchasesTotal,
      purchaseCashPaid,
      creditPaymentsCount: dayCreditPay.length,
      creditCollected,
      creditCashCollected,
      supplierPaymentsCount: daySupplierPay.length,
      supplierPaidTotal,
      supplierCashPaid,
      expensesCount: dayExpenses.length,
      expensesTotal,
      cashExpenses,
      /** Cash sales + cash credit collect − cash returns − cash expenses − supplier/purchase cash out */
      estimatedCash,
    };
  }

  app.get('/api/day-close/summary', attachUser, requirePage('dayClose'), async (req, res) => {
    try {
      const timeZone =
        typeof req.query.tz === 'string' && req.query.tz.trim()
          ? req.query.tz.trim()
          : getShopTimezone();
      const businessDate =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
          ? req.query.date
          : toDateKeyInTz(new Date(), timeZone);

      const [summary, closed] = await Promise.all([
        buildDaySummary(businessDate, timeZone),
        salesRepository.getDayCloseByBusinessDate(businessDate),
      ]);
      res.json({
        ...summary,
        closed: closed ? mapDayClose(closed) : null,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/day-closes', attachUser, requirePage('dayClose'), async (req, res) => {
    try {
      const rows = await salesRepository.listDayCloses();
      res.json(rows.map(mapDayClose));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/day-closes/:date', attachUser, async (req, res) => {
    try {
      // Soft-check for money pages that show day-closed banners
      if (
        !canAccessPage(req.perms, 'dayClose') &&
        !canAccessPage(req.perms, 'pos') &&
        !canAccessPage(req.perms, 'purchases') &&
        !canAccessPage(req.perms, 'payables') &&
        !canAccessPage(req.perms, 'credit') &&
        !canAccessPage(req.perms, 'customers') &&
        !canAccessPage(req.perms, 'expenses') &&
        !canAccessPage(req.perms, 'returns') &&
        !canAccessPage(req.perms, 'invoices')
      ) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const row = await salesRepository.getDayCloseByBusinessDate(req.params.date);
      if (!row) return res.json({ closed: false });
      res.json({ closed: true, ...mapDayClose(row) });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/day-closes', attachUser, requireAction('dayClose.close'), async (req, res) => {
    try {
      // Always freeze the day on the shop's configured timezone — never trust client TZ.
      const timeZone = getShopTimezone();
      const businessDate =
        typeof req.body.businessDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.businessDate)
          ? req.body.businessDate
          : toDateKeyInTz(new Date(), timeZone);

      const shopToday = toDateKeyInTz(new Date(), timeZone);
      if (businessDate > shopToday) {
        return res.status(400).json({
          error: `Cannot close a future business date (${businessDate}) — shop's current date is ${shopToday}`,
        });
      }

      const existing = await salesRepository.getDayCloseByBusinessDate(businessDate);
      if (existing) {
        return res.status(400).json({ error: `Day ${businessDate} is already closed` });
      }

      const summary = await buildDaySummary(businessDate, timeZone);
      const openingCash = Math.max(0, Number(req.body.openingCash) || 0);
      const countedProvided =
        req.body.closingCash !== undefined && req.body.closingCash !== null && req.body.closingCash !== '';
      if (countedProvided && Number(req.body.closingCash) < 0) {
        return res.status(400).json({ error: 'Closing cash cannot be negative' });
      }
      const closingCash = countedProvided
        ? Math.max(0, Number(req.body.closingCash))
        : openingCash + (summary.estimatedCash || 0);
      const notes = req.body.notes?.trim() || null;
      const closedBy = req.user?.full_name || req.user?.email || req.user?.id || 'user';

      const id = uuidv4();
      let created;
      try {
        created = await salesRepository.createDayClose({
          id,
          business_date: businessDate,
          summary: JSON.stringify(summary),
          opening_cash: openingCash,
          closing_cash: closingCash,
          notes,
          closed_by: closedBy,
        });
      } catch (err) {
        if (err?.code === 'P2002' || String(err?.message || '').includes('UNIQUE')) {
          return res.status(400).json({ error: `Day ${businessDate} is already closed` });
        }
        throw err;
      }

      await writeAudit(req, {
        action: 'create',
        entity: 'day_close',
        entityId: id,
        summary: `Closed day ${businessDate} · sales ${summary.salesTotal || 0} · cash ${closingCash}`,
        meta: buildDayCloseAuditMeta({
          businessDate,
          openingCash,
          closingCash,
          notes,
          closedBy,
          summary,
        }),
      });
      res.status(201).json(mapDayClose(created));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/day-closes/:id', attachUser, requireAction('dayClose.reopen'), async (req, res) => {
    try {
      const existing = await salesRepository.getDayCloseById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Day close not found' });
      let priorSummary = {};
      try {
        priorSummary = JSON.parse(existing.summary || '{}');
      } catch {
        priorSummary = {};
      }
      await salesRepository.deleteDayClose(req.params.id);
      await writeAudit(req, {
        action: 'delete',
        entity: 'day_close',
        entityId: req.params.id,
        summary: `Reopened day ${existing.business_date}`,
        meta: buildDayCloseAuditMeta({
          businessDate: existing.business_date,
          openingCash: existing.opening_cash,
          closingCash: existing.closing_cash,
          notes: existing.notes,
          closedBy: existing.closed_by,
          summary: priorSummary,
        }),
      });
      res.json({ message: 'Day reopened' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  function mapHeldBill(row) {
    let items = [];
    let discountInput = null;
    let discountMode = null;
    try {
      const parsed = JSON.parse(row.items || '[]');
      if (Array.isArray(parsed)) {
        items = parsed;
      } else if (parsed && Array.isArray(parsed.lines)) {
        items = parsed.lines;
        if (parsed.discountInput != null && Number.isFinite(Number(parsed.discountInput))) {
          discountInput = Number(parsed.discountInput);
        }
        if (parsed.discountMode === 'percent' || parsed.discountMode === 'amount') {
          discountMode = parsed.discountMode;
        }
      }
    } catch {
      items = [];
    }
    return {
      id: row.id,
      label: row.label || undefined,
      customerId: row.customer_id || 'walk-in',
      customerName: row.customer_name || 'Walk-in Customer',
      items,
      discount: Number(row.discount) || 0,
      discountInput: discountInput == null ? undefined : discountInput,
      discountMode: discountMode || undefined,
      priceMode: row.price_mode === 'wholesale' ? 'wholesale' : 'retail',
      subtotal: Number(row.subtotal) || 0,
      salesman: row.salesman || undefined,
      heldAt: row.held_at,
    };
  }

  // Held / parked POS bills
  app.get('/api/held-bills', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const isAdminUser = req.user?.role === 'admin';
      const rows = await heldBillsRepository.listForUser({
        userId: req.user.id,
        isAdmin: isAdminUser,
      });
      res.json(rows.map(mapHeldBill));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/held-bills', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const {
        customerId,
        customerName,
        items,
        discount,
        discountInput,
        discountMode: bodyDiscountMode,
        priceMode,
        subtotal,
        label,
        salesman,
      } = req.body;

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Held bill requires at least one item' });
      }

      const id = uuidv4();
      const heldAt = new Date().toISOString();
      const mode = priceMode === 'wholesale' ? 'wholesale' : 'retail';
      const inputMode = bodyDiscountMode === 'percent' ? 'percent' : bodyDiscountMode === 'amount' ? 'amount' : null;
      const inputNum =
        discountInput != null && Number.isFinite(Number(discountInput))
          ? Math.max(0, Number(discountInput))
          : null;
      const itemsPayload = JSON.stringify({
        v: 2,
        lines: items,
        ...(inputNum != null ? { discountInput: inputNum } : {}),
        ...(inputMode ? { discountMode: inputMode } : {}),
      });

      await heldBillsRepository.create({
        id,
        label: typeof label === 'string' && label.trim() ? label.trim() : null,
        customer_id: customerId && customerId !== 'walk-in' ? customerId : null,
        customer_name: customerName || 'Walk-in Customer',
        items: itemsPayload,
        discount: Math.max(0, Number(discount) || 0),
        price_mode: mode,
        subtotal: Math.max(0, Number(subtotal) || 0),
        salesman: typeof salesman === 'string' ? salesman.trim() : '',
        held_at: heldAt,
        created_by: req.user?.id || null,
      });

      const row = await heldBillsRepository.getById(id);
      res.status(201).json(mapHeldBill(row));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.patch('/api/held-bills/:id', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await heldBillsRepository.getById(id);
      if (!existing) {
        return res.status(404).json({ error: 'Held bill not found' });
      }
      const isOwner = existing.created_by && existing.created_by === req.user?.id;
      const isAdminUser = req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ error: 'You can only rename held bills you created' });
      }

      const label =
        typeof req.body.label === 'string'
          ? req.body.label.trim() || null
          : existing.label;

      await heldBillsRepository.updateLabel(id, label);
      const row = await heldBillsRepository.getById(id);
      res.json(mapHeldBill(row));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/held-bills/:id', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await heldBillsRepository.getById(id);
      if (!existing) {
        return res.status(404).json({ error: 'Held bill not found' });
      }
      const isOwner = existing.created_by && existing.created_by === req.user?.id;
      const isAdminUser = req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ error: 'You can only delete held bills you created' });
      }
      await heldBillsRepository.delete(id);
      res.json({ message: 'Held bill deleted' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

}
