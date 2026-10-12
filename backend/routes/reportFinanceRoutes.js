import { canAccessPage, canPerformAction } from '../permissions.js';
import { buildExpiryLossReport } from '../expiryLossReport.js';
import { shopRangeUtcSql } from '../utils/dateKey.js';
import {
  saleReturnNetItems,
  invoiceSalesExTax,
  invoiceTaxAmount,
  invoiceLineCogs,
  invoiceLineNetRevenue,
  proportionalReturnTax,
} from '../reportHelpers.js';
import { dayCloseMetaFromRow } from '../dayCloseAudit.js';
import { invoiceAuditMeta, productAuditMeta } from '../auditMeta.js';
import {
  resolveUnitsPerPack,
  saleQtyToTablets,
  pickSaleUnit,
} from '../looseStock.js';
import { createReportHelpers } from './reportShared.js';
import { fbrConfigFromTemplate, isFbrReady } from '../services/fbrDigitalInvoice.js';

function escapeCsvCell(value) {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function registerReportFinanceRoutes(app, {
  attachUser,
  requirePage,
  customerCredit,
  reportingRepository,
  stockService,
  salesRepository,
  productsRepository,
  getShopTimezone,
  getTemplateConfig,
  toDateKeyInTz,
}) {
  const { reportTz } = createReportHelpers({
    getShopTimezone,
    canPerformAction,
    toDateKeyInTz,
  });

  app.get('/api/reports/profit-loss', attachUser, requirePage('profitLoss'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const showProfit = canPerformAction(req.perms, 'view.profit');
      const showCost = canPerformAction(req.perms, 'view.costPrice');
      const showExpiryLoss = showProfit || showCost;
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      // Push the date range into SQL so large historical tables aren't fully paged
      // into memory (with all their line-item JSON) just to filter most rows out.
      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      const [invoices, saleReturns, purchases, purchaseReturns, expenses] = await Promise.all([
        reportingRepository.listInvoices({ startSql, endSql }),
        reportingRepository.listSaleReturns({ startSql, endSql }),
        reportingRepository.listPurchases({ startSql, endSql }),
        reportingRepository.listPurchaseReturns({ startSql, endSql }),
        reportingRepository.listExpensesForBusinessRange({
          from,
          to,
          timeZoneDateKey: (value) => toDateKeyInTz(value, tz),
        }),
      ]);

      const grossSales = Math.round(
        invoices.reduce((s, i) => s + invoiceSalesExTax(i), 0) * 100
      ) / 100;
      const taxCollected = Math.round(
        invoices.reduce((s, i) => s + invoiceTaxAmount(i), 0) * 100
      ) / 100;
      const discountsTotal =
        Math.round(invoices.reduce((s, i) => s + (Number(i.discount) || 0), 0) * 100) / 100;
      // Returns on the same ex-tax basis as grossSales so netSales is consistent
      const saleReturnsTotal = Math.round(
        saleReturns.reduce((s, r) => s + saleReturnNetItems(r), 0) * 100
      ) / 100;
      const netSales = Math.round((grossSales - saleReturnsTotal) * 100) / 100;
      const grossProfit = invoices.reduce((s, i) => s + (i.profit || 0), 0);
      const profitReversed = saleReturns.reduce((s, r) => s + (r.profit_reversed || 0), 0);
      const netProfit = grossProfit - profitReversed;
      const expensesTotal = expenses.reduce((s, e) => s + (e.amount || 0), 0);
      const purchasesGross = purchases.reduce((s, p) => s + (p.total || 0), 0);
      const purchaseReturnsTotal = purchaseReturns.reduce((s, r) => s + (r.total || 0), 0);
      const purchasesTotal = Math.round((purchasesGross - purchaseReturnsTotal) * 100) / 100;
      const expiryLoss = await buildExpiryLossReport(stockService.client, { from, to, timeZone: tz });
      const expiryLossTotal = expiryLoss.totals.disposalLoss;

      const byCategory = {};
      for (const e of expenses) {
        const key = e.category || 'Other';
        byCategory[key] = (byCategory[key] || 0) + (e.amount || 0);
      }

      res.json({
        from,
        to,
        showProfit,
        summary: {
          grossSales,
          taxCollected,
          discountsTotal,
          saleReturnsTotal,
          netSales,
          grossProfit: showProfit ? grossProfit : null,
          netProfit: showProfit ? netProfit : null,
          expensesTotal,
          purchasesTotal,
          purchasesGross,
          purchaseReturnsTotal,
          expiryLossTotal: showExpiryLoss ? expiryLossTotal : null,
          netAfterExpenses: showProfit ? netProfit - expensesTotal - expiryLossTotal : null,
          invoiceCount: invoices.length,
          returnCount: saleReturns.length,
          expenseCount: expenses.length,
          expiryLossRows: expiryLoss.totals.rowCount,
        },
        expensesByCategory: Object.entries(byCategory)
          .map(([category, total]) => ({ category, total }))
          .sort((a, b) => b.total - a.total),
        expenseRows: expenses.map((e) => ({
          id: e.id,
          date: e.expense_date || e.created_at,
          category: e.category || '',
          description: e.description || '',
          amount: e.amount || 0,
          method: e.method || '',
        })),
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/tax-register', attachUser, requirePage('profitLoss'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      const [invoices, saleReturns, purchases, purchaseReturns] = await Promise.all([
        reportingRepository.listInvoices({ startSql, endSql }),
        reportingRepository.listSaleReturns({ startSql, endSql }),
        reportingRepository.listPurchases({ startSql, endSql }),
        reportingRepository.listPurchaseReturns({ startSql, endSql }),
      ]);

      const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
      const storedTax = (row) => {
        const n = Number(row?.tax);
        return Number.isFinite(n) && n >= 0 && row?.tax != null ? round2(n) : 0;
      };
      const saleRetTax = (ret) => {
        const n = Number(ret?.tax);
        if (Number.isFinite(n) && n >= 0 && ret?.tax != null) return round2(n);
        return proportionalReturnTax(
          {
            subtotal: ret.invoice_subtotal,
            discount: ret.invoice_discount,
            tax: ret.invoice_tax,
          },
          Number(ret.subtotal) || Number(ret.total) || 0
        );
      };

      const dayMap = new Map();
      const bump = (at, field, amount) => {
        const key = toDateKeyInTz(at, tz);
        if (!key) return;
        let row = dayMap.get(key);
        if (!row) {
          row = {
            day: key,
            saleTax: 0,
            saleReturnTax: 0,
            purchaseTax: 0,
            purchaseReturnTax: 0,
          };
          dayMap.set(key, row);
        }
        row[field] = round2(row[field] + amount);
      };

      for (const inv of invoices) bump(inv.created_at, 'saleTax', invoiceTaxAmount(inv));
      for (const ret of saleReturns) bump(ret.created_at, 'saleReturnTax', saleRetTax(ret));
      for (const p of purchases) bump(p.created_at, 'purchaseTax', storedTax(p));
      for (const r of purchaseReturns) bump(r.created_at, 'purchaseReturnTax', storedTax(r));

      const days = Array.from(dayMap.values())
        .map((d) => ({
          ...d,
          netSaleTax: round2(d.saleTax - d.saleReturnTax),
          netPurchaseTax: round2(d.purchaseTax - d.purchaseReturnTax),
        }))
        .sort((a, b) => a.day.localeCompare(b.day));

      const sum = (field) => round2(days.reduce((s, d) => s + (Number(d[field]) || 0), 0));
      const saleTax = sum('saleTax');
      const saleReturnTax = sum('saleReturnTax');
      const purchaseTax = sum('purchaseTax');
      const purchaseReturnTax = sum('purchaseReturnTax');
      const netSaleTax = round2(saleTax - saleReturnTax);
      const netPurchaseTax = round2(purchaseTax - purchaseReturnTax);

      res.json({
        from,
        to,
        summary: {
          saleTax,
          saleReturnTax,
          netSaleTax,
          purchaseTax,
          purchaseReturnTax,
          netPurchaseTax,
          netPayable: round2(netSaleTax - netPurchaseTax),
        },
        days,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * FBR monthly / period bill dump for accountants — only when Settings FBR is ready.
   * Same date range as Tax Register. CSV download.
   */
  app.get('/api/reports/fbr-summary/export', attachUser, requirePage('profitLoss'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      if (typeof getTemplateConfig !== 'function') {
        return res.status(500).json({ error: 'Template config unavailable' });
      }
      const tpl = await getTemplateConfig();
      const fbr = fbrConfigFromTemplate(tpl);
      if (!isFbrReady(fbr)) {
        return res.status(400).json({
          error: 'FBR is not enabled or API token / NTN is missing in Settings',
        });
      }

      const from = String(req.query.from || '').trim() || null;
      const to = String(req.query.to || '').trim() || null;
      const tz = reportTz(req);
      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      // Full filtered range — no artificial row cap (FBR monthly/period summary must be complete).
      const rows = await reportingRepository.listInvoices({
        startSql,
        endSql,
        descending: true,
      });

      const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
      let submitted = 0;
      let pending = 0;
      let failed = 0;
      let skipped = 0;
      let saleTax = 0;
      let salesTotal = 0;

      const headers = [
        'businessDate',
        'createdAt',
        'invoiceNumber',
        'customer',
        'subtotal',
        'discount',
        'tax',
        'total',
        'fbrStatus',
        'fbrInvoiceNumber',
        'fbrSubmittedAt',
        'fbrLastError',
      ];
      const lines = [headers.join(',')];

      for (const inv of rows) {
        const status = String(inv.fbr_status || 'skipped').toLowerCase();
        if (status === 'submitted') submitted += 1;
        else if (status === 'pending') pending += 1;
        else if (status === 'failed') failed += 1;
        else skipped += 1;
        const tax = invoiceTaxAmount(inv);
        saleTax = round2(saleTax + tax);
        salesTotal = round2(salesTotal + (Number(inv.total) || 0));
        lines.push(
          [
            escapeCsvCell(toDateKeyInTz(inv.created_at, tz)),
            escapeCsvCell(inv.created_at),
            escapeCsvCell(inv.invoice_number),
            escapeCsvCell(inv.customer_name),
            escapeCsvCell(inv.subtotal),
            escapeCsvCell(inv.discount),
            escapeCsvCell(tax),
            escapeCsvCell(inv.total),
            escapeCsvCell(status),
            escapeCsvCell(inv.fbr_invoice_number || ''),
            escapeCsvCell(inv.fbr_submitted_at || ''),
            escapeCsvCell(String(inv.fbr_last_error || '').slice(0, 200)),
          ].join(',')
        );
      }

      const rangeHint =
        from && to ? `${from}_to_${to}` : from ? `from_${from}` : to ? `to_${to}` : 'all';
      const filename = `fbr-summary-${rangeHint}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Export-Count', String(rows.length));
      res.setHeader('X-Export-Filename', filename);
      res.setHeader('X-Fbr-Submitted', String(submitted));
      res.setHeader('X-Fbr-Pending', String(pending));
      res.setHeader('X-Fbr-Failed', String(failed));
      res.setHeader('X-Fbr-Skipped', String(skipped));
      res.setHeader('X-Fbr-Sale-Tax', String(saleTax));
      res.setHeader('X-Fbr-Sales-Total', String(salesTotal));
      res.send('\uFEFF' + lines.join('\n'));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/audit', attachUser, requirePage('auditReport'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const from = req.query.from || null;
      const to = req.query.to || null;
      const entity = req.query.entity || null;
      const action = req.query.action || null;
      const userId = req.query.userId || null;
      const userName = String(req.query.userName || '').trim() || null;
      const q = String(req.query.q || '')
        .trim()
        .toLowerCase();
      const AUDIT_MAX_LIMIT = 500;
      const limit = Math.min(AUDIT_MAX_LIMIT, Math.max(1, Number(req.query.limit) || 100));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const tz = reportTz(req);
      const canSeeMeta =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.profit');

      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      const { rows, total, users } = await reportingRepository.listAudit({
        startSql,
        endSql,
        entity,
        action,
        userId,
        userName,
        q,
        limit,
        offset,
      });

      const redactMeta = (meta) => {
        if (meta == null) return null;
        if (canSeeMeta) return meta;
        if (typeof meta !== 'object') return null;
        const { lossValue, unitCost, costPrice, profit, ...rest } = meta;
        void lossValue;
        void unitCost;
        void costPrice;
        void profit;
        return Object.keys(rest).length ? rest : null;
      };

      // Older day_close audits stored no meta — fill from day_closes row when still present.
      const dayCloseIds = [
        ...new Set(
          rows
            .filter((r) => r.entity === 'day_close' && r.entity_id && (!r.meta || r.meta === ''))
            .map((r) => r.entity_id)
        ),
      ];
      const dayCloseById = new Map();
      if (salesRepository && dayCloseIds.length) {
        await Promise.all(
          dayCloseIds.map(async (id) => {
            try {
              const row = await salesRepository.getDayCloseById(id);
              if (row) dayCloseById.set(id, row);
            } catch {
              /* ignore */
            }
          })
        );
      }

      const enrichEmptyMeta = async (r, meta) => {
        if (meta && typeof meta === 'object' && Object.keys(meta).length > 0) return meta;
        if (!r.entity_id) return meta;
        try {
          if (r.entity === 'day_close' && dayCloseById.has(r.entity_id)) {
            return dayCloseMetaFromRow(dayCloseById.get(r.entity_id));
          }
          if (r.entity === 'invoice' && salesRepository?.getInvoice) {
            const inv = await salesRepository.getInvoice(r.entity_id);
            if (inv) {
              return invoiceAuditMeta({
                invoiceNumber: inv.invoice_number,
                customerName: inv.customer_name,
                paymentMethod: inv.payment_method,
                subtotal: inv.subtotal,
                discount: inv.discount,
                tax: inv.tax,
                total: inv.total,
                profit: inv.profit,
                notes: inv.notes,
              });
            }
          }
          if (r.entity === 'product' && productsRepository?.getById) {
            const p = await productsRepository.getById(r.entity_id);
            if (p) return productAuditMeta(p);
          }
          if (r.entity === 'customer' && customerCredit?.repo?.getById) {
            /* skip — customerCredit shape varies */
          }
        } catch {
          /* ignore enrichment errors */
        }
        return meta;
      };

      const mappedRows = [];
      for (const r of rows) {
        let meta = null;
        try {
          meta = r.meta ? JSON.parse(r.meta) : null;
        } catch {
          meta = null;
        }
        meta = await enrichEmptyMeta(r, meta);
        mappedRows.push({
          id: r.id,
          createdAt: r.created_at,
          userId: r.user_id,
          userName: r.user_name || '',
          action: r.action,
          entity: r.entity,
          entityId: r.entity_id,
          summary: r.summary,
          meta: redactMeta(meta),
        });
      }

      res.json({
        from,
        to,
        rows: mappedRows,
        count: mappedRows.length,
        total,
        users: users || [],
        limit,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/item-profit', attachUser, requirePage('itemProfit'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const showProfit = canPerformAction(req.perms, 'view.profit');
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      const [invoices, returns, products] = await Promise.all([
        reportingRepository.listInvoices({ startSql, endSql }),
        reportingRepository.listSaleReturns({ startSql, endSql }),
        reportingRepository.listProducts(),
      ]);
      const linkedInvoices = await reportingRepository.getInvoicesByIds(
        returns.map((ret) => ret.invoice_id).filter(Boolean)
      );
      const invoiceById = new Map(
        [...invoices, ...linkedInvoices].map((invoice) => [invoice.id, invoice])
      );
      const productById = Object.fromEntries(products.map((p) => [p.id, p]));
      const catById = Object.fromEntries(products.map((p) => [p.id, p.category || '']));

      const map = new Map();
      const bump = (key, patch) => {
        if (!map.has(key)) {
          map.set(key, {
            productId: patch.productId,
            productName: patch.productName,
            category: '',
            qtySold: 0,
            qtySoldTablets: 0,
            pack: patch.pack || 0,
            unit: patch.unit || '',
            revenue: 0,
            cost: 0,
            profit: 0,
          });
        }
        const row = map.get(key);
        row.qtySold += patch.qtySold || 0;
        row.qtySoldTablets += patch.qtySoldTablets ?? patch.qtySold ?? 0;
        row.revenue += patch.revenue || 0;
        row.cost += patch.cost || 0;
        row.profit += patch.profit || 0;
        if (patch.productName) row.productName = patch.productName;
        if (patch.productId) row.productId = patch.productId;
        if (patch.pack) row.pack = patch.pack;
        if (patch.unit) row.unit = patch.unit;
      };

      // Strip/loose products mix strip-qty and tablet-qty lines — aggregate in
      // tablets (base unit) so a running total is coherent, then re-expand to
      // strip+tab for display using the product's pack size.
      const lineTablets = (item, product) => {
        const qty = Number(item.quantity) || 0;
        const pack = resolveUnitsPerPack(product) || Number(item.unitsPerPack) || 0;
        if (pack <= 1) return { tablets: qty, pack: 0 };
        const saleUnit = pickSaleUnit(item, product);
        return { tablets: saleQtyToTablets(qty, saleUnit, pack), pack };
      };

      for (const inv of invoices) {
        const items = JSON.parse(inv.items || '[]');
        for (const item of items) {
          const key = item.productId || item.productName;
          const product = productById[item.productId];
          const qty = Number(item.quantity) || 0;
          const { tablets, pack } = lineTablets(item, product);
          const revenue = invoiceLineNetRevenue(item, inv);
          const cost = invoiceLineCogs(item);
          bump(key, {
            productId: item.productId,
            productName: item.productName,
            qtySold: qty,
            qtySoldTablets: tablets,
            pack,
            unit: product?.unit || '',
            revenue,
            cost,
            profit: revenue - cost,
          });
        }
      }

      for (const ret of returns) {
        const items = JSON.parse(ret.items || '[]');
        const inv = invoiceById.get(ret.invoice_id);
        for (const item of items) {
          const key = item.productId || item.productName;
          const product = productById[item.productId];
          const qty = Number(item.quantity) || 0;
          const { tablets, pack } = lineTablets(item, product);
          const revenue = invoiceLineNetRevenue(item, inv || { subtotal: 0, discount: 0 });
          const cost = invoiceLineCogs(item);
          bump(key, {
            productId: item.productId,
            productName: item.productName,
            qtySold: -qty,
            qtySoldTablets: -tablets,
            pack,
            unit: product?.unit || '',
            revenue: -revenue,
            cost: -cost,
            profit: -(revenue - cost),
          });
        }
      }

      let rows = [...map.values()]
        .filter((r) => r.qtySoldTablets !== 0 || r.revenue !== 0)
        .map((r) => ({
          ...r,
          qtySold: r.qtySoldTablets,
          category: catById[r.productId] || '',
          profit: showProfit ? r.profit : undefined,
          cost: showProfit || canPerformAction(req.perms, 'view.costPrice') ? r.cost : undefined,
        }));
      rows.sort((a, b) => (b.revenue || 0) - (a.revenue || 0));

      const byCategory = {};
      for (const r of rows) {
        const cat = r.category || 'Uncategorized';
        if (!byCategory[cat]) byCategory[cat] = { category: cat, qtySold: 0, revenue: 0, profit: 0 };
        // Category mixes products with different pack sizes (strips vs loose tabs
        // vs plain units) — tablet-equivalent total is the only coherent sum here.
        byCategory[cat].qtySold += r.qtySoldTablets;
        byCategory[cat].revenue += r.revenue;
        if (showProfit) byCategory[cat].profit += r.profit || 0;
      }

      res.json({
        from,
        to,
        rows,
        byCategory: Object.values(byCategory).sort((a, b) => b.revenue - a.revenue),
        showProfit,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/aging', attachUser, async (req, res) => {
    try {
      // Full aging report: agingReport page or credit (overdue chips / AR)
      if (!canAccessPage(req.perms, 'agingReport') && !canAccessPage(req.perms, 'credit')) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const shopTz = getShopTimezone();

      if (!customerCredit) {
        return res.status(500).json({ error: 'Credit service unavailable' });
      }
      const report = await customerCredit.buildCustomerAgingReport({
        timeZone: shopTz,
        toDateKeyInTz,
      });
      res.json({
        rows: report.rows,
        buckets: report.buckets,
        totalBalance: report.totals.totalBalance,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
}
