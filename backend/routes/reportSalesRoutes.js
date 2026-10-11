import { canPerformAction } from '../permissions.js';
import {
  saleReturnGross,
  invoiceLineNetRevenue,
  invoiceSalesExTax,
} from '../reportHelpers.js';
import { shopRangeUtcSql } from '../utils/dateKey.js';
import {
  resolveUnitsPerPack,
  saleQtyToTablets,
  pickSaleUnit,
} from '../looseStock.js';
import { createReportHelpers } from './reportShared.js';

export function registerReportSalesRoutes(app, {
  attachUser,
  requirePage,
  reportingRepository,
  getShopTimezone,
  toDateKeyInTz,
}) {
  const { reportTz, stripPurchaseReportItem, stripPurchaseReportMoney } = createReportHelpers({
    getShopTimezone,
    canPerformAction,
    toDateKeyInTz,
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
          tax: Number(p.tax) || 0,
          payMethod: p.pay_method || undefined,
          createdAt: p.created_at,
          createdBy: p.created_by || undefined,
          createdByName: String(p.created_by_name || '').trim() || undefined,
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
          subtotal: Number(r.subtotal) || 0,
          discount: Number(r.discount) || 0,
          tax: Number(r.tax) || 0,
          total: r.total || 0,
          notes: r.notes || '',
          createdAt: r.created_at,
        };
        return canViewCost ? row : { ...row, subtotal: null, discount: null, tax: null, total: null };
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
      const canViewProfit =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.profit');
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
          discount,
          tax,
          total: gross,
          notes: r.notes || '',
          createdAt: r.created_at,
          ...(canViewProfit ? { profitReversed: Number(r.profit_reversed) || 0 } : {}),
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
          ...(canViewProfit
            ? {
                profitReversed: rows.reduce((s, r) => s + (Number(r.profitReversed) || 0), 0),
              }
            : {}),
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

      // Ex-tax sales (same basis as Profit & Loss) so reports agree.
      const salesTotal = invoices.reduce((s, i) => s + invoiceSalesExTax(i), 0);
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
        bump(day, 'sales', invoiceSalesExTax(i));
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

  app.get('/api/reports/analytics-summary', attachUser, requirePage('analytics', 'salePurchaseReport'), async (req, res) => {
    try {
      if (!reportingRepository) {
        return res.status(500).json({ error: 'Reporting service unavailable' });
      }
      const from = String(req.query.from || '').trim() || null;
      const to = String(req.query.to || '').trim() || null;
      const prevFrom = String(req.query.prevFrom || '').trim() || null;
      const prevTo = String(req.query.prevTo || '').trim() || null;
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
          grossRevenue += invoiceSalesExTax(inv);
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

      const emptyTrend = () => ({
        key: '',
        gross: 0,
        returnAmount: 0,
        revenue: 0,
        profit: 0,
        transactions: 0,
        returns: 0,
        discount: 0,
        tax: 0,
      });
      const trendMap = {};
      for (const inv of invoices) {
        const key = toDateKeyInTz(inv.created_at, tz);
        if (!key) continue;
        if (!trendMap[key]) trendMap[key] = { ...emptyTrend(), key };
        const total = Number(inv.total) || 0;
        trendMap[key].gross += total;
        trendMap[key].revenue += total;
        trendMap[key].profit += showProfit ? Number(inv.profit) || 0 : 0;
        trendMap[key].discount += Number(inv.discount) || 0;
        trendMap[key].tax += Number(inv.tax) || 0;
        trendMap[key].transactions += 1;
      }
      for (const ret of returns) {
        const key = toDateKeyInTz(ret.created_at, tz);
        if (!key) continue;
        if (!trendMap[key]) trendMap[key] = { ...emptyTrend(), key };
        const refund = saleReturnGross(null, ret);
        trendMap[key].returnAmount += refund;
        trendMap[key].revenue -= refund;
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
              discount: 0,
              tax: 0,
            };
          }
          productSales[id].quantity += Number(item.quantity) || 0;
          productSales[id].quantityTablets += tablets;
          if (pack) productSales[id].pack = pack;
          productSales[id].revenue += invoiceLineNetRevenue(item, inv);
          productSales[id].discount += Number(item.discount) || 0;
          productSales[id].tax += Number(item.tax) || 0;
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
          productSales[id].discount -= Number(item.discount) || 0;
          productSales[id].tax -= Number(item.tax) || 0;
        }
      }
      const topProducts = Object.values(productSales)
        .filter((p) => Math.abs(p.quantityTablets) > 0.001 || Math.abs(p.revenue) > 0.001)
        .sort((a, b) => b.revenue - a.revenue);

      const bills = invoices.map((inv) => {
        const items = parseItems(inv);
        return {
          id: inv.id,
          invoiceNumber: inv.invoice_number,
          createdAt: inv.created_at,
          customerName: inv.customer_name,
          salesman: inv.salesman || undefined,
          createdBy: inv.created_by || undefined,
          createdByName: String(inv.created_by_name || '').trim() || undefined,
          subtotal: Number(inv.subtotal) || 0,
          discount: Number(inv.discount) || 0,
          tax: Number(inv.tax) || 0,
          total: Number(inv.total) || 0,
          profit: showProfit ? Number(inv.profit) || 0 : undefined,
          paymentMethod: inv.payment_method || 'cash',
          cashAmount: Number(inv.cash_amount) || 0,
          cardAmount: Number(inv.card_amount) || 0,
          creditAmount: Number(inv.credit_amount) || 0,
          bankAmount: Number(inv.bank_amount) || 0,
          chequeAmount: Number(inv.cheque_amount) || 0,
          jazzcashAmount: Number(inv.jazzcash_amount) || 0,
          easypaisaAmount: Number(inv.easypaisa_amount) || 0,
          notes: inv.notes || undefined,
          itemCount: items.length,
          items: items.map((it) => {
            const product = analyticsProductById[it.productId];
            return {
              productId: it.productId,
              productName: it.productName,
              lineId: it.lineId,
              quantity: it.quantity,
              saleUnit: it.saleUnit,
              unitsPerPack: it.unitsPerPack,
              company: product?.company || '',
              category: product?.category || '',
              sellingPrice: Number(it.sellingPrice) || 0,
              discount: Number(it.discount) || 0,
              discountPercent: Number(it.discountPercent) || 0,
              tax: Number(it.tax) || 0,
              total: it.total,
            };
          }),
        };
      });

      res.json({
        from,
        to,
        showProfit,
        metrics: { ...metrics, revenueChange },
        trend,
        topProducts,
        bills,
        billsTotal: invoices.length,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
}
