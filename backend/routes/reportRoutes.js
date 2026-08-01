/**
 * Computed reports (stock, P&L, audit, aging, analytics).
 */
import { getDefaultExpiryWarnDays, getDefaultReorderLevel, isProductLowStock } from '../stockAlerts.js';
import { canAccessPage, canPerformAction, stripInvoice } from '../permissions.js';
import { computeStockInsights } from '../stockInsights.js';
import { buildStockReport } from '../stockReport.js';
import { buildExpiryLossReport } from '../expiryLossReport.js';
import {
  resolveReportTz,
  inShopDateRange,
  shopRangeUtcSql,
  shopRangeWhereSql,
} from '../utils/dateKey.js';
import {
  saleReturnGross,
  saleReturnNetItems,
  invoiceSalesExTax,
  invoiceTaxAmount,
  purchaseLineStockQty,
  saleLineStockQty,
  invoiceLineCogs,
  invoiceLineNetRevenue,
  prorateBillDiscount,
} from '../reportHelpers.js';
import { dayCloseMetaFromRow } from '../dayCloseAudit.js';
import { queryRaw } from '../utils/rawSql.js';

export function registerReportRoutes(app, {
  attachUser,
  requirePage,
  canPerformAction,
  customerCredit,
  suppliersRepository,
  supplierPayables,
  commercialRepository,
  reportingRepository,
  stockRepository,
  salesRepository,
  stockService,
  productsRepository,
  getTemplateConfig,
  getShopTimezone,
  mapInvoice,
  toDateKeyInTz,
}) {

  function reportTz(req) {
    return resolveReportTz(req.query?.tz, getShopTimezone());
  }

  function inRangeAt(at, from, to, tz) {
    return inShopDateRange(at, from, to, tz);
  }

  function canViewCostPrice(req) {
    return req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
  }

  function stripPurchaseReportItem(item, canViewCost) {
    if (canViewCost || !item || typeof item !== 'object') return item;
    const out = { ...item };
    delete out.tradePrice;
    delete out.costPrice;
    delete out.total;
    return out;
  }

  function stripPurchaseReportMoney(doc, canViewCost) {
    if (canViewCost || !doc || typeof doc !== 'object') return doc;
    return {
      ...doc,
      subtotal: null,
      discount: null,
      total: null,
    };
  }

  function stripExpiryLossCostFields(report, canViewCost) {
    if (canViewCost || !report) return report;
    return {
      ...report,
      rows: (report.rows || []).map((row) => {
        const { unitCost, value, ...rest } = row;
        void unitCost;
        void value;
        return rest;
      }),
      totals: {
        ...report.totals,
        disposalLoss: undefined,
        returnValue: undefined,
      },
    };
  }

  // ---------- Reports (computed) ----------
  app.get('/api/reports/stock-insights', attachUser, async (req, res) => {
    try {
      const allowed =
        canAccessPage(req.perms, 'analytics') ||
        canAccessPage(req.perms, 'purchases') ||
        canAccessPage(req.perms, 'purchaseReport') ||
        canAccessPage(req.perms, 'stockReport') ||
        canAccessPage(req.perms, 'pos');
      if (!allowed) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
      const tpl = await getTemplateConfig();
      const report = await computeStockInsights(stockService.client, {
        suggestionLimit: limit,
        tpl,
        shopTz: getShopTimezone(),
      });
      res.json(report);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/stock', attachUser, requirePage('stockReport'), async (req, res) => {
    try {
      const filter = req.query.filter || 'all';
      const deadDays = Math.max(1, Math.min(3650, Number(req.query.deadDays) || 90));
      const tpl = await getTemplateConfig();
      const defaultExpiryDays = getDefaultExpiryWarnDays(tpl);
      const expiryDays = Math.max(
        1,
        Math.min(3650, Number(req.query.expiryDays) || defaultExpiryDays)
      );
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      const report = await buildStockReport(stockService.client, {
        filter,
        deadDays,
        expiryDays,
        canViewCost,
        tpl,
        shopTz: getShopTimezone(),
      });
      res.json(report);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/expiry-loss', attachUser, requirePage('stockReport'), async (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const productId = req.query.productId || null;
      const source = req.query.source || null;
      const tz = reportTz(req);
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      const report = await buildExpiryLossReport(stockService.client, {
        from,
        to,
        productId,
        source,
        timeZone: tz,
      });
      res.json(stripExpiryLossCostFields(report, canViewCost));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/stock-ledger', attachUser, requirePage('stockReport'), async (req, res) => {
    try {
      const productId = req.query.productId;
      if (!productId) return res.status(400).json({ error: 'productId required' });
      const product = await productsRepository.getById(productId);
      if (!product) return res.status(404).json({ error: 'Product not found' });
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      const pack = resolveUnitsPerPack(product) || 0;
      const allMovements = [];
      const client = stockService.client;

      const pushAdjQty = (delta, looseDelta) => {
        if (pack > 1) {
          return (Number(delta) || 0) + (Number(looseDelta) || 0) / pack;
        }
        return Number(delta) || 0;
      };

      const productNeedle = `"productId":"${String(productId)}"`;
      const loadDocsTouchingProduct = async (table) => {
        // Tables are fixed internal literals below; the product value remains
        // parameter-bound. SQL LIKE works on both SQLite and PostgreSQL.
        return queryRaw(
          client,
          `SELECT * FROM ${table} WHERE items LIKE ?`,
          `%${productNeedle}%`
        );
      };

      for (const p of await loadDocsTouchingProduct('purchases')) {
        for (const item of JSON.parse(p.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = purchaseLineStockQty(item);
          if (!qty) continue;
          allMovements.push({
            at: p.created_at,
            type: 'purchase',
            ref: p.purchase_number,
            qtyIn: qty,
            qtyOut: 0,
            note: p.supplier_name || '',
          });
        }
      }
      for (const r of await loadDocsTouchingProduct('purchase_returns')) {
        for (const item of JSON.parse(r.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = purchaseLineStockQty(item);
          if (!qty) continue;
          allMovements.push({
            at: r.created_at,
            type: 'purchase_return',
            ref: r.return_number,
            qtyIn: 0,
            qtyOut: qty,
            note: r.supplier_name || '',
          });
        }
      }
      for (const inv of await loadDocsTouchingProduct('invoices')) {
        for (const item of JSON.parse(inv.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = saleLineStockQty(item, product);
          if (!qty) continue;
          allMovements.push({
            at: inv.created_at,
            type: 'sale',
            ref: inv.invoice_number,
            qtyIn: 0,
            qtyOut: qty,
            note: inv.customer_name || '',
          });
        }
      }
      for (const r of await loadDocsTouchingProduct('returns')) {
        for (const item of JSON.parse(r.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = saleLineStockQty(item, product);
          if (!qty) continue;
          allMovements.push({
            at: r.created_at,
            type: 'sale_return',
            ref: r.return_number,
            qtyIn: qty,
            qtyOut: 0,
            note: r.customer_name || '',
          });
        }
      }
      {
        const adjustments = await client.stock_adjustments.findMany({
          where: { product_id: productId },
        });
        for (const a of adjustments) {
          const delta = Number(a.quantity_delta) || 0;
          const looseDelta = Number(a.loose_qty_delta) || 0;
          if (!delta && !looseDelta) continue;
          const adjQty = pushAdjQty(delta, looseDelta);
          if (!adjQty) continue;
          const noteParts = [];
          if (a.notes) noteParts.push(String(a.notes));
          if (looseDelta) noteParts.push(`tabs ${looseDelta > 0 ? '+' : ''}${looseDelta}`);
          allMovements.push({
            at: a.created_at,
            type: 'adjustment',
            ref: a.reason || 'adjust',
            qtyIn: adjQty > 0 ? adjQty : 0,
            qtyOut: adjQty < 0 ? Math.abs(adjQty) : 0,
            note: noteParts.join(' · ') || '',
          });
        }
      }

      allMovements.sort((a, b) => String(a.at).localeCompare(String(b.at)));

      const onHand =
        pack > 1
          ? (Number(product.stock) || 0) + (Number(product.loose_qty) || 0) / pack
          : Number(product.stock) || 0;

      let openingBalance = 0;
      const inRange = [];
      if (from) {
        // opening = on-hand − Σ net movements from `from` through now
        let netFromStart = 0;
        for (const m of allMovements) {
          if (inRangeAt(m.at, from, null, tz)) {
            netFromStart += m.qtyIn - m.qtyOut;
          }
          if (inRangeAt(m.at, from, to, tz)) {
            inRange.push(m);
          }
        }
        openingBalance = onHand - netFromStart;
      } else {
        for (const m of allMovements) {
          if (!inRangeAt(m.at, from, to, tz)) continue;
          inRange.push(m);
        }
      }

      let balance = openingBalance;
      const rows = [];
      if (from && (openingBalance !== 0 || inRange.length)) {
        rows.push({
          at: from,
          type: 'opening',
          ref: 'opening',
          qtyIn: 0,
          qtyOut: 0,
          balance: Math.round(openingBalance * 1000) / 1000,
          note: 'Opening balance',
        });
      }
      for (const m of inRange) {
        balance += m.qtyIn - m.qtyOut;
        rows.push({
          ...m,
          qtyIn: Math.round(m.qtyIn * 1000) / 1000,
          qtyOut: Math.round(m.qtyOut * 1000) / 1000,
          balance: Math.round(balance * 1000) / 1000,
        });
      }

      res.json({
        product: {
          id: product.id,
          name: product.name,
          sku: product.sku || '',
          stock: product.stock || 0,
          looseQty: Number(product.loose_qty) || 0,
        },
        from,
        to,
        openingBalance: Math.round(openingBalance * 1000) / 1000,
        rows,
        closingBalance: Math.round(balance * 1000) / 1000,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/purchases', attachUser, requirePage('purchaseReport'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const from = req.query.from || null;
      const to = req.query.to || null;
      const supplierId = req.query.supplierId || null;
      const tz = reportTz(req);
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      const purchases = await reportingRepository.listPurchases({
        startSql,
        endSql,
        supplierId,
      });

      const rows = purchases.map((p) => {
        const items = JSON.parse(p.items || '[]').map((it) =>
          stripPurchaseReportItem(it, canViewCost)
        );
        const row = {
          id: p.id,
          purchaseNumber: p.purchase_number,
          supplierId: p.supplier_id || undefined,
          supplierName: p.supplier_name,
          itemCount: items.length,
          items,
          subtotal: p.subtotal || 0,
          discount: p.discount || 0,
          total: p.total || 0,
          createdAt: p.created_at,
        };
        return stripPurchaseReportMoney(row, canViewCost);
      });
      const bySupplier = {};
      for (const r of rows) {
        const key = r.supplierName || 'Unknown';
        if (!bySupplier[key]) bySupplier[key] = { supplierName: key, count: 0, total: canViewCost ? 0 : null };
        bySupplier[key].count += 1;
        if (canViewCost) bySupplier[key].total += r.total;
      }
      const purchaseReturns = await reportingRepository.listPurchaseReturns({
        startSql,
        endSql,
        supplierId,
      });
      const returnsTotal = canViewCost
        ? purchaseReturns.reduce((s, r) => s + (Number(r.total) || 0), 0)
        : null;
      const grossTotal = canViewCost ? rows.reduce((s, r) => s + r.total, 0) : null;
      const totals = {
        count: rows.length,
        total: grossTotal,
        returnsTotal,
        netTotal:
          canViewCost && grossTotal != null && returnsTotal != null
            ? Math.round((grossTotal - returnsTotal) * 100) / 100
            : null,
        returnsCount: purchaseReturns.length,
      };
      res.json({ from, to, rows, bySupplier: Object.values(bySupplier), totals });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/purchase-returns', attachUser, requirePage('purchaseReport'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const from = req.query.from || null;
      const to = req.query.to || null;
      const supplierId = req.query.supplierId || null;
      const tz = reportTz(req);
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      const rowsDb = await reportingRepository.listPurchaseReturns({
        startSql,
        endSql,
        supplierId,
      });
      const rows = rowsDb.map((r) => {
        const items = JSON.parse(r.items || '[]').map((it) =>
          stripPurchaseReportItem(it, canViewCost)
        );
        const row = {
          id: r.id,
          returnNumber: r.return_number,
          purchaseNumber: r.purchase_number || '',
          supplierName: r.supplier_name || '',
          itemCount: items.length,
          items,
          total: r.total || 0,
          notes: r.notes || '',
          createdAt: r.created_at,
        };
        return canViewCost ? row : { ...row, total: null };
      });
      const bySupplier = {};
      for (const r of rows) {
        const key = r.supplierName || 'Unknown';
        if (!bySupplier[key]) bySupplier[key] = { supplierName: key, count: 0, total: canViewCost ? 0 : null };
        bySupplier[key].count += 1;
        if (canViewCost) bySupplier[key].total += r.total;
      }
      res.json({
        from,
        to,
        rows,
        bySupplier: Object.values(bySupplier),
        totals: {
          count: rows.length,
          total: canViewCost ? rows.reduce((s, r) => s + r.total, 0) : null,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/sale-returns', attachUser, requirePage('analytics', 'salePurchaseReport'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      const rowsDb = await reportingRepository.listSaleReturns({ startSql, endSql });
      const rows = rowsDb.map((r) => {
        const items = JSON.parse(r.items || '[]');
        const gross = saleReturnGross(null, r);
        const subtotal = Number(r.subtotal) || 0;
        const discount = Number(r.discount) || 0;
        const storedTax = Number(r.tax);
        const tax =
          Number.isFinite(storedTax) && r.tax != null
            ? Math.max(0, storedTax)
            : Math.max(0, Math.round((gross - (subtotal - discount)) * 100) / 100);
        return {
          id: r.id,
          returnNumber: r.return_number,
          invoiceNumber: r.invoice_number || '',
          customerName: r.customer_name || '',
          itemCount: items.length,
          items,
          subtotal,
          tax,
          total: gross,
          notes: r.notes || '',
          createdAt: r.created_at,
        };
      });
      res.json({
        from,
        to,
        rows,
        totals: {
          count: rows.length,
          total: rows.reduce((s, r) => s + r.total, 0),
          // Tablet-equivalent when pack known; otherwise raw qty (legacy lines).
          qty: rows.reduce(
            (s, r) =>
              s +
              r.items.reduce((q, i) => {
                const qty = Number(i.quantity) || 0;
                const pack = Number(i.unitsPerPack) || 0;
                if (pack > 1) {
                  const saleUnit = i.saleUnit === 'loose' ? 'loose' : 'strip';
                  return q + saleQtyToTablets(qty, saleUnit, pack);
                }
                return q + qty;
              }, 0),
            0
          ),
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/sale-purchase', attachUser, requirePage('analytics', 'salePurchaseReport'), async (req, res) => {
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

      const salesTotal = invoices.reduce((s, i) => s + (i.total || 0), 0);
      const discountsTotal = Math.round(
        invoices.reduce((s, i) => s + (Number(i.discount) || 0), 0) * 100
      ) / 100;
      const saleReturnsTotal = saleReturns.reduce((s, r) => s + saleReturnGross(null, r), 0);
      const purchasesTotal = purchases.reduce((s, p) => s + (p.total || 0), 0);
      const purchaseReturnsTotal = purchaseReturns.reduce((s, r) => s + (r.total || 0), 0);

      const byDay = {};
      const bump = (day, key, amount) => {
        if (!byDay[day]) {
          byDay[day] = {
            day,
            sales: 0,
            discounts: 0,
            saleReturns: 0,
            purchases: 0,
            purchaseReturns: 0,
          };
        }
        byDay[day][key] += amount;
      };
      for (const i of invoices) {
        const day = toDateKeyInTz(i.created_at, tz);
        bump(day, 'sales', i.total || 0);
        bump(day, 'discounts', Number(i.discount) || 0);
      }
      for (const r of saleReturns) {
        bump(toDateKeyInTz(r.created_at, tz), 'saleReturns', saleReturnGross(null, r));
      }
      for (const p of purchases) bump(toDateKeyInTz(p.created_at, tz), 'purchases', p.total || 0);
      for (const r of purchaseReturns) {
        bump(toDateKeyInTz(r.created_at, tz), 'purchaseReturns', r.total || 0);
      }

      const days = Object.values(byDay)
        .map((d) => ({
          ...d,
          netSales: d.sales - d.saleReturns,
          netPurchases: d.purchases - d.purchaseReturns,
        }))
        .sort((a, b) => a.day.localeCompare(b.day));

      res.json({
        from,
        to,
        summary: {
          salesTotal,
          discountsTotal,
          saleReturnsTotal,
          netSales: salesTotal - saleReturnsTotal,
          salesCount: invoices.length,
          saleReturnsCount: saleReturns.length,
          purchasesTotal,
          purchaseReturnsTotal,
          netPurchases: purchasesTotal - purchaseReturnsTotal,
          purchasesCount: purchases.length,
          purchaseReturnsCount: purchaseReturns.length,
        },
        days,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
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
      const q = String(req.query.q || '')
        .trim()
        .toLowerCase();
      const limit = Math.min(2000, Math.max(1, Number(req.query.limit) || 500));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const tz = reportTz(req);
      const canSeeMeta =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.profit');

      const { startSql, endSql } = shopRangeUtcSql(from, to, tz);
      const { rows, total } = await reportingRepository.listAudit({
        startSql,
        endSql,
        entity,
        action,
        userId,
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

  app.get('/api/reports/analytics-summary', attachUser, requirePage('analytics', 'salePurchaseReport'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const from = String(req.query.from || '').trim() || null;
      const to = String(req.query.to || '').trim() || null;
      const prevFrom = String(req.query.prevFrom || '').trim() || null;
      const prevTo = String(req.query.prevTo || '').trim() || null;
      const billLimit = Math.min(5000, Math.max(50, Number(req.query.billLimit) || 2000));
      const showProfit =
        canPerformAction(req.perms, 'view.profit') || req.user?.role === 'admin';
      const tz = reportTz(req);

      const loadInvoices = (f, t) => {
        const { startSql, endSql } = shopRangeUtcSql(f, t, tz);
        return reportingRepository.listInvoices({ startSql, endSql });
      };

      const loadReturns = (f, t) => {
        const { startSql, endSql } = shopRangeUtcSql(f, t, tz);
        return reportingRepository.listSaleReturns({ startSql, endSql });
      };

      const parseItems = (row) => {
        try {
          return JSON.parse(row.items || '[]');
        } catch {
          return [];
        }
      };

      const analyticsProducts = await reportingRepository.listProducts();
      const analyticsProductById = Object.fromEntries(analyticsProducts.map((p) => [p.id, p]));

      const summarize = (invoiceRows, returnRows) => {
        let grossRevenue = 0;
        let invoiceProfit = 0;
        let itemsSold = 0;
        for (const inv of invoiceRows) {
          grossRevenue += Number(inv.total) || 0;
          invoiceProfit += Number(inv.profit) || 0;
          for (const item of parseItems(inv)) {
            const product = analyticsProductById[item.productId];
            const pack = resolveUnitsPerPack(product) || Number(item.unitsPerPack) || 0;
            if (pack > 1) {
              const saleUnit = pickSaleUnit(item, product);
              itemsSold += saleQtyToTablets(Number(item.quantity) || 0, saleUnit, pack);
            } else {
              itemsSold += Number(item.quantity) || 0;
            }
          }
        }
        let totalRefunds = 0;
        let profitReversed = 0;
        let itemsReturned = 0;
        for (const ret of returnRows) {
          totalRefunds += saleReturnGross(null, ret);
          profitReversed += Number(ret.profit_reversed) || 0;
          for (const item of parseItems(ret)) {
            const product = analyticsProductById[item.productId];
            const pack = resolveUnitsPerPack(product) || Number(item.unitsPerPack) || 0;
            if (pack > 1) {
              const saleUnit = pickSaleUnit(item, product);
              itemsReturned += saleQtyToTablets(Number(item.quantity) || 0, saleUnit, pack);
            } else {
              itemsReturned += Number(item.quantity) || 0;
            }
          }
        }
        const totalRevenue = grossRevenue - totalRefunds;
        const totalProfit = invoiceProfit - profitReversed;
        const totalTransactions = invoiceRows.length;
        const totalReturns = returnRows.length;
        return {
          grossRevenue,
          totalRevenue,
          totalProfit: showProfit ? totalProfit : 0,
          totalRefunds,
          itemsSold,
          itemsReturned,
          totalTransactions,
          totalReturns,
          avgTransactionValue: totalTransactions > 0 ? totalRevenue / totalTransactions : 0,
          profitMargin:
            totalRevenue > 0 && showProfit ? (totalProfit / totalRevenue) * 100 : 0,
        };
      };

      const [invoices, returns] = await Promise.all([
        loadInvoices(from, to),
        loadReturns(from, to),
      ]);
      const metrics = summarize(invoices, returns);

      let revenueChange = 0;
      if (prevFrom || prevTo) {
        const [prevInv, prevRet] = await Promise.all([
          loadInvoices(prevFrom, prevTo),
          loadReturns(prevFrom, prevTo),
        ]);
        const prev = summarize(prevInv, prevRet);
        revenueChange =
          prev.totalRevenue > 0
            ? ((metrics.totalRevenue - prev.totalRevenue) / prev.totalRevenue) * 100
            : 0;
      }

      const trendMap = {};
      for (const inv of invoices) {
        const key = toDateKeyInTz(inv.created_at, tz);
        if (!key) continue;
        if (!trendMap[key]) {
          trendMap[key] = { key, revenue: 0, profit: 0, transactions: 0, returns: 0 };
        }
        trendMap[key].revenue += Number(inv.total) || 0;
        trendMap[key].profit += showProfit ? Number(inv.profit) || 0 : 0;
        trendMap[key].transactions += 1;
      }
      for (const ret of returns) {
        const key = toDateKeyInTz(ret.created_at, tz);
        if (!key) continue;
        if (!trendMap[key]) {
          trendMap[key] = { key, revenue: 0, profit: 0, transactions: 0, returns: 0 };
        }
        trendMap[key].revenue -= saleReturnGross(null, ret);
        trendMap[key].profit -= showProfit ? Number(ret.profit_reversed) || 0 : 0;
        trendMap[key].returns += 1;
      }
      const trend = Object.values(trendMap).sort((a, b) => a.key.localeCompare(b.key));

      const analyticsLineTablets = (item, product) => {
        const qty = Number(item.quantity) || 0;
        const pack = resolveUnitsPerPack(product) || Number(item.unitsPerPack) || 0;
        if (pack <= 1) return { tablets: qty, pack: 0 };
        const saleUnit = pickSaleUnit(item, product);
        return { tablets: saleQtyToTablets(qty, saleUnit, pack), pack };
      };

      const productSales = {};
      const linkedInvoices = await reportingRepository.getInvoicesByIds(
        returns.map((ret) => ret.invoice_id).filter(Boolean)
      );
      const analyticsInvoiceById = new Map(
        [...invoices, ...linkedInvoices].map((invoice) => [invoice.id, invoice])
      );
      for (const inv of invoices) {
        for (const item of parseItems(inv)) {
          const id = item.productId || item.productName;
          const product = analyticsProductById[item.productId];
          const { tablets, pack } = analyticsLineTablets(item, product);
          if (!productSales[id]) {
            productSales[id] = {
              productId: item.productId,
              name: item.productName,
              quantity: 0,
              quantityTablets: 0,
              pack: 0,
              unit: product?.unit || '',
              revenue: 0,
            };
          }
          productSales[id].quantity += Number(item.quantity) || 0;
          productSales[id].quantityTablets += tablets;
          if (pack) productSales[id].pack = pack;
          productSales[id].revenue += invoiceLineNetRevenue(item, inv);
        }
      }
      for (const ret of returns) {
        const inv = analyticsInvoiceById.get(ret.invoice_id);
        for (const item of parseItems(ret)) {
          const id = item.productId || item.productName;
          if (!productSales[id]) continue;
          const product = analyticsProductById[item.productId];
          const { tablets } = analyticsLineTablets(item, product);
          productSales[id].quantity -= Number(item.quantity) || 0;
          productSales[id].quantityTablets -= tablets;
          productSales[id].revenue -= invoiceLineNetRevenue(
            item,
            inv || { subtotal: 0, discount: 0 }
          );
        }
      }
      const topProducts = Object.values(productSales)
        .filter((p) => p.quantityTablets > 0)
        .sort((a, b) => b.quantityTablets - a.quantityTablets)
        .slice(0, 25);

      const defaultReorder = getDefaultReorderLevel(await getTemplateConfig());
      const lowStock = (await reportingRepository.lowStockCandidates())
        .filter((p) =>
          isProductLowStock(
            p.stock,
            p.reorderLevel,
            defaultReorder,
            p.looseQty,
            p.unitsPerPack
          )
        )
        .slice(0, 20);

      const billsTruncated = invoices.length > billLimit;
      const bills = invoices.slice(0, billLimit).map((inv) => {
        const items = parseItems(inv);
        return {
          id: inv.id,
          invoiceNumber: inv.invoice_number,
          createdAt: inv.created_at,
          customerName: inv.customer_name,
          salesman: inv.salesman || undefined,
          total: Number(inv.total) || 0,
          profit: showProfit ? Number(inv.profit) || 0 : undefined,
          itemCount: items.length,
          items: items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: it.quantity,
            saleUnit: it.saleUnit,
            unitsPerPack: it.unitsPerPack,
            total: it.total,
          })),
        };
      });

      res.json({
        from,
        to,
        showProfit,
        metrics: { ...metrics, revenueChange },
        trend,
        topProducts,
        lowStock,
        bills,
        billsTotal: invoices.length,
        billsTruncated,
        billLimit,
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
