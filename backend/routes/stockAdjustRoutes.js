/**
 * Stock adjustments, bulk adjust, and expired disposal.
 */
import { canPerformAction } from '../permissions.js';
import { shopTodayKey, resolveReportTz, inShopDateRange } from '../utils/dateKey.js';

export function registerStockAdjustRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  canPerformAction,
  stockRepository,
  stockService,
  writeAudit,
  getShopTimezone,
  getTemplateConfig,
  isBusinessDateClosed,
  toDateKeyInTz,
}) {

  async function blockIfDateClosed(dateKey, req) {
    if ((await isBusinessDateClosed(dateKey)) && req.user?.role !== 'admin') {
      return `Cannot save: ${dateKey} is a closed business day. Ask an admin to reopen Day Close first.`;
    }
    return null;
  }

  async function blockIfTodayClosed(req) {
    return blockIfDateClosed(shopTodayKey(getShopTimezone()), req);
  }

  function reportTz(req) {
    return resolveReportTz(req.query?.tz, getShopTimezone());
  }

  function inRangeAt(at, from, to, tz) {
    return inShopDateRange(at, from, to, tz);
  }

  const STOCK_ADJUST_REASONS = new Set([
    'damage',
    'lost',
    'opening',
    'adjustment',
    'expired',
    'other',
  ]);

  function stockAdjustHttpStatus(message) {
    const m = String(message || '').toLowerCase();
    if (m.includes('not found')) return 404;
    if (
      m.includes('insufficient') ||
      m.includes('below zero') ||
      m.includes('must be') ||
      m.includes('invalid') ||
      m.includes('does not') ||
      m.includes('required') ||
      m.includes('enter ') ||
      m.includes('whitelist') ||
      m.includes('disposal panel') ||
      m.includes('whole number')
    ) {
      return 400;
    }
    return 500;
  }

  function mapStockAdjustment(row, canViewCost = true) {
    if (!row) return null;
    const batchNote = String(row.notes || '').match(/\[batch:([^\]]+)\]/);
    const mapped = {
      id: row.id,
      adjustmentNumber: row.adjustment_number,
      productId: row.product_id,
      productName: row.product_name,
      quantityDelta: row.quantity_delta || 0,
      looseQtyDelta: Number(row.loose_qty_delta) || 0,
      reason: row.reason || 'adjustment',
      notes: row.notes || undefined,
      batchId: row.batch_id || (batchNote ? batchNote[1] : undefined),
      batchNo: row.batch_no || undefined,
      expiryDate: row.expiry_date || undefined,
      unitCost: Number(row.unit_cost) || 0,
      lossValue: Number(row.loss_value) || 0,
      createdAt: row.created_at,
    };
    if (!canViewCost) {
      delete mapped.unitCost;
      delete mapped.lossValue;
    }
    return mapped;
  }

  function canViewCostPrice(req) {
    return req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
  }

  function stripStockAdjustCost(adj, canViewCost) {
    if (!adj || canViewCost) return adj;
    const out = { ...adj };
    delete out.unitCost;
    delete out.lossValue;
    return out;
  }

  // ---------- Stock adjustments ----------
  // Mutations (create / bulk / disposal / delete-reverse) now run through
  // stockService, which wraps the whole thing in a single prisma.$transaction
  // Prisma-only stock mutations. See backend/stockService.js.

  app.get('/api/stock-adjustments', attachUser, requirePage('stockAdjust'), async (req, res) => {
    try {
      if (!stockRepository) {
        return res.status(500).json({ error: 'Stock service unavailable' });
      }
      const q = String(req.query.q || '').trim().toLowerCase();
      const reason = String(req.query.reason || '').trim();
      const from = String(req.query.from || '').trim().slice(0, 10);
      const to = String(req.query.to || '').trim().slice(0, 10);
      const tz = reportTz(req);
      const canViewCost = canViewCostPrice(req);
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      let rows = await stockRepository.listStockAdjustments();
      if (reason && STOCK_ADJUST_REASONS.has(reason)) {
        rows = rows.filter((r) => r.reason === reason);
      }
      if (from || to) {
        rows = rows.filter((r) => inRangeAt(r.created_at, from || null, to || null, tz));
      }
      if (q) {
        rows = rows.filter((r) => {
          const hay = `${r.product_name || ''} ${r.adjustment_number || ''} ${r.notes || ''} ${r.batch_no || ''}`.toLowerCase();
          return hay.includes(q);
        });
      }
      const total = rows.length;
      if (!paged) {
        return res.json(rows.slice(0, 2000).map((r) => mapStockAdjustment(r, canViewCost)));
      }
      const pageLimit = limit || 50;
      const page = rows.slice(offset, offset + pageLimit);
      res.json({
        items: page.map((r) => mapStockAdjustment(r, canViewCost)),
        total,
        limit: pageLimit,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/stock-adjustments', attachUser, requireAction('stockAdjust.create'), async (req, res) => {
    try {
      if (!stockService) {
        return res.status(500).json({ error: 'Stock service unavailable' });
      }
      const dayCloseError = await blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });

      // Ignore client bypass flags — only bulk/disposal routes may set them
      const { allowUndirectedDeduct: _a, fromDisposal: _f, ...safe } = req.body || {};
      const result = await stockService.createStockAdjustment({
        ...safe,
        fromDisposal: false,
        allowUndirectedDeduct: false,
      });

      const { stripDelta, effectiveLoose, reason, batchMeta, productName, adjustmentNumber, id } =
        result.summaryParts;
      const parts = [];
      if (stripDelta) parts.push(`${stripDelta > 0 ? '+' : ''}${stripDelta} Str`);
      if (effectiveLoose) parts.push(`${effectiveLoose > 0 ? '+' : ''}${effectiveLoose} Tab`);
      await writeAudit(req, {
        action: 'create',
        entity: 'stock_adjustment',
        entityId: id,
        summary: `Stock adjust ${adjustmentNumber}: ${productName} ${parts.join(', ') || '0'}`,
        meta:
          reason === 'expired' || batchMeta.batchId || batchMeta.lossValue
            ? {
                reason,
                batchId: batchMeta.batchId,
                batchNo: batchMeta.batchNo,
                lossValue: batchMeta.lossValue,
                looseQtyDelta: effectiveLoose,
              }
            : undefined,
      });
      res.status(201).json({
        ...stripStockAdjustCost(mapStockAdjustment(result.adjustment), canViewCostPrice(req)),
        product: result.product,
      });
    } catch (error) {
      res.status(stockAdjustHttpStatus(error.message)).json({ error: error.message });
    }
  });

  app.post('/api/stock-adjustments/bulk', attachUser, requireAction('stockAdjust.create'), async (req, res) => {
    try {
      if (!stockService) {
        return res.status(500).json({ error: 'Stock service unavailable' });
      }
      const dayCloseError = await blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      const items = req.body?.adjustments;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'No adjustments to post' });
      }
      if (items.length > 2000) {
        return res.status(400).json({ error: 'Too many adjustments in one post (max 2000)' });
      }

      const created = [];
      const products = [];
      await stockService.transaction(async (ops) => {
        for (const item of items) {
          const result = await ops.createStockAdjustment({
            productId: item.productId,
            quantityDelta: item.quantityDelta,
            looseQtyDelta: item.looseQtyDelta,
            reason: item.reason || 'adjustment',
            notes: item.notes || 'Physical stock count',
            batchId: item.batchId,
            fromDisposal: false,
            allowUndirectedDeduct: true,
            expiryDate: item.expiryDate,
            batchNo: item.batchNo,
          });
          created.push(mapStockAdjustment(result.adjustment));
          if (result.product) products.push(result.product);
        }
      });

      await writeAudit(req, {
        action: 'create',
        entity: 'stock_adjustment_bulk',
        entityId: created[0]?.id || null,
        summary: `Physical stock count: ${created.length} adjustment(s)`,
        meta: { count: created.length },
      });

      const canViewCost = canViewCostPrice(req);
      res.status(201).json({
        adjustments: created.map((a) => stripStockAdjustCost(a, canViewCost)),
        products,
      });
    } catch (error) {
      res.status(stockAdjustHttpStatus(error.message)).json({ error: error.message });
    }
  });

  /** Expired disposal — server sets fromDisposal (client cannot spoof on generic create). */
  app.post('/api/stock-adjustments/disposal', attachUser, requireAction('stockAdjust.create'), async (req, res) => {
    try {
      if (!stockService) {
        return res.status(500).json({ error: 'Stock service unavailable' });
      }
      const dayCloseError = await blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      const result = await stockService.createStockAdjustment({
        productId: req.body?.productId,
        quantityDelta: req.body?.quantityDelta,
        looseQtyDelta: req.body?.looseQtyDelta,
        reason: 'expired',
        notes: req.body?.notes,
        batchId: req.body?.batchId,
        fromDisposal: true,
        allowUndirectedDeduct: false,
      });
      const { stripDelta, effectiveLoose, batchMeta, productName, adjustmentNumber, id } =
        result.summaryParts;
      const parts = [];
      if (stripDelta) parts.push(`${stripDelta} Str`);
      if (effectiveLoose) parts.push(`${effectiveLoose} Tab`);
      await writeAudit(req, {
        action: 'create',
        entity: 'stock_adjustment',
        entityId: id,
        summary: `Expired disposal ${adjustmentNumber}: ${productName} ${parts.join(', ') || '0'}`,
        meta: {
          reason: 'expired',
          batchId: batchMeta.batchId,
          batchNo: batchMeta.batchNo,
          lossValue: batchMeta.lossValue,
        },
      });
      res.status(201).json({
        ...stripStockAdjustCost(mapStockAdjustment(result.adjustment), canViewCostPrice(req)),
        product: result.product,
      });
    } catch (error) {
      res.status(stockAdjustHttpStatus(error.message)).json({ error: error.message });
    }
  });

  app.delete(
    '/api/stock-adjustments/:id',
    attachUser,
    requireAction('stockAdjust.delete'),
    async (req, res) => {
      try {
        if (!stockService) {
          return res.status(500).json({ error: 'Stock service unavailable' });
        }
        const row = await stockService.getAdjustmentById(req.params.id);
        if (!row) return res.status(404).json({ error: 'Adjustment not found' });

        const dayCloseError = await blockIfDateClosed(toDateKeyInTz(row.created_at, getShopTimezone()), req);
        if (dayCloseError) return res.status(400).json({ error: dayCloseError });

        const product = await stockService.reverseStockAdjustment(row);

        await writeAudit(req, {
          action: 'delete',
          entity: 'stock_adjustment',
          entityId: req.params.id,
          summary: `Deleted stock adjust ${row.adjustment_number}`,
          meta: {
            adjustmentNumber: row.adjustment_number,
            productName: row.product_name,
            reason: row.reason,
            quantity: row.quantity_delta,
            looseQty: row.loose_qty_delta,
          },
        });
        res.json({ message: 'Adjustment deleted and stock reversed', product });
      } catch (error) {
        res.status(stockAdjustHttpStatus(error.message)).json({ error: error.message });
      }
    }
  );

}
