import { getDefaultExpiryWarnDays } from '../stockAlerts.js';
import { canAccessPage, canPerformAction } from '../permissions.js';
import { computeStockInsights } from '../stockInsights.js';
import { buildStockReport } from '../stockReport.js';
import { buildExpiryLossReport } from '../expiryLossReport.js';
import { resolveUnitsPerPack, fromBaseQty, toBaseQty, saleQtyToTablets, pickSaleUnit } from '../looseStock.js';
import { queryRaw } from '../utils/rawSql.js';
import { createReportHelpers } from './reportShared.js';

function purchaseLineBaseQty(item) {
  const received = Number(item.receivedQty ?? item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  const pack = Number(item.unitsPerPack) || 0;
  if (pack > 1) return toBaseQty(received, loose, pack);
  return received;
}

function saleLineBaseQty(item, product) {
  const qty = Number(item.quantity) || 0;
  if (qty <= 0) return 0;
  const pack = resolveUnitsPerPack(product) || Number(item.unitsPerPack) || 0;
  if (pack <= 1) return qty;
  return saleQtyToTablets(qty, pickSaleUnit(item, product), pack);
}

export function registerReportStockRoutes(app, {
  attachUser,
  requirePage,
  getTemplateConfig,
  getShopTimezone,
  stockService,
  productsRepository,
  toDateKeyInTz,
}) {
  const { reportTz, inRangeAt, stripExpiryLossCostFields } = createReportHelpers({
    getShopTimezone,
    canPerformAction,
    toDateKeyInTz,
  });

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
      const limitRaw = req.query.limit;
      let suggestionLimit = 100;
      if (limitRaw != null && String(limitRaw).trim() !== '') {
        const n = Number(limitRaw);
        suggestionLimit = !Number.isFinite(n) || n <= 0 ? 0 : Math.max(1, n);
      }
      const tpl = await getTemplateConfig();
      const report = await computeStockInsights(stockService.client, {
        suggestionLimit,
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
      const tpl = await getTemplateConfig();
      const report = await buildExpiryLossReport(stockService.client, {
        from,
        to,
        productId,
        source,
        timeZone: tz,
        tpl,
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
          return (Number(delta) || 0) * pack + (Number(looseDelta) || 0);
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
          const qty = purchaseLineBaseQty(item);
          if (!qty) continue;
          allMovements.push({
            at: p.created_at,
            type: 'purchase',
            ref: p.purchase_number,
            qtyIn: qty,
            qtyOut: 0,
            batch: String(item.batchNo || '').trim(),
            note: p.supplier_name || '',
          });
        }
      }
      for (const r of await loadDocsTouchingProduct('purchase_returns')) {
        for (const item of JSON.parse(r.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = purchaseLineBaseQty(item);
          if (!qty) continue;
          allMovements.push({
            at: r.created_at,
            type: 'purchase_return',
            ref: r.return_number,
            qtyIn: 0,
            qtyOut: qty,
            batch: String(item.batchNo || '').trim(),
            note: r.supplier_name || '',
          });
        }
      }
      for (const inv of await loadDocsTouchingProduct('invoices')) {
        for (const item of JSON.parse(inv.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = saleLineBaseQty(item, product);
          if (!qty) continue;
          allMovements.push({
            at: inv.created_at,
            type: 'sale',
            ref: inv.invoice_number,
            qtyIn: 0,
            qtyOut: qty,
            batch: String(item.batchNo || '').trim(),
            note: inv.customer_name || '',
          });
        }
      }
      for (const r of await loadDocsTouchingProduct('returns')) {
        for (const item of JSON.parse(r.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = saleLineBaseQty(item, product);
          if (!qty) continue;
          allMovements.push({
            at: r.created_at,
            type: 'sale_return',
            ref: r.return_number,
            qtyIn: qty,
            qtyOut: 0,
            batch: String(item.batchNo || '').trim(),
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
            batch: String(a.batch_no || '').trim(),
            note: noteParts.join(' · ') || '',
          });
        }
      }

      allMovements.sort((a, b) => String(a.at).localeCompare(String(b.at)));

      const onHandPcs = Number(product.stock) || 0;
      const onHand = onHandPcs;
      const split = pack > 1 ? fromBaseQty(onHandPcs, pack) : { strips: onHandPcs, loose: 0 };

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
          batch: '',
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
          stock: split.strips,
          looseQty: split.loose,
          unitsPerPack: pack > 1 ? pack : 0,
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
}
