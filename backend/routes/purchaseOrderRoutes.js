/**
 * Purchase orders (PO) — open docs; stock lands via purchases.receive / POST /purchases.
 */
import { v4 as uuidv4 } from 'uuid';
import { canPerformAction } from '../permissions.js';
import { linePurchaseAmount } from '../services/supplierPayables.js';
import { lineTaxSplit } from '../reportHelpers.js';
import { resolveUnitsPerPack } from '../looseStock.js';
import { nowSqlText } from '../utils/nowSqlText.js';
import {
  parsePoItems,
  purchaseOrderStatusFromItems,
  remainingPoQty,
} from '../purchaseOrderHelpers.js';
import { buildPurchaseOrderProjection } from '../purchaseOrderProjection.js';

export function registerPurchaseOrderRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  commercialRepository,
  suppliersRepository,
  productsRepository,
  stockService,
  getShopTimezone,
  writeAudit,
}) {
  function mapPurchaseOrder(row, perms) {
    if (!row) return null;
    let items = parsePoItems(row.items);
    if (perms && !canPerformAction(perms, 'view.costPrice')) {
      items = items.map((it) => {
        if (!it || typeof it !== 'object') return it;
        const out = { ...it };
        delete out.tradePrice;
        delete out.total;
        delete out.tax;
        return out;
      });
    }
    const enriched = items.map((it) => {
      const ordered = Math.max(0, Number(it.quantity) || 0);
      const received = Math.max(0, Number(it.receivedQty) || 0);
      return {
        ...it,
        quantity: ordered,
        receivedQty: received,
        remainingQty: Math.max(0, ordered - received),
      };
    });
    return {
      id: row.id,
      poNumber: row.po_number,
      supplierId: row.supplier_id,
      supplierName: row.supplier_name,
      items: enriched,
      subtotal: Number(row.subtotal) || 0,
      discount: Number(row.discount) || 0,
      tax: Number(row.tax) || 0,
      total: Number(row.total) || 0,
      status: row.status || 'open',
      notes: row.notes || undefined,
      expectedDate: row.expected_date || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async function normalizePoLines(rawItems) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw Object.assign(new Error('Add at least one item'), { statusCode: 400 });
    }
    const normalized = [];
    let subtotal = 0;
    let taxAmt = 0;

    for (const item of rawItems) {
      if (!item?.productId) throw Object.assign(new Error('Each line needs a product'), { statusCode: 400 });
      const product = await productsRepository.getById(item.productId);
      if (!product) {
        throw Object.assign(new Error(`Item not found: ${item.productName || item.productId}`), {
          statusCode: 400,
        });
      }
      const pack = resolveUnitsPerPack(product) || 0;
      const ordered = Math.max(0, Math.floor(Number(item.quantity) || 0));
      if (!(ordered > 0)) {
        throw Object.assign(new Error(`${product.name}: ordered qty must be > 0`), { statusCode: 400 });
      }
      const tradePrice = Math.max(0, Number(item.tradePrice) || 0);
      const entered = linePurchaseAmount(
        { receivedQty: ordered, looseQty: 0, tradePrice },
        pack
      );
      const taxRatePercent = Math.max(0, Math.min(100, Number(item.taxRatePercent) || 0));
      const inclusive = Boolean(item.taxInclusive) && taxRatePercent > 0;
      const split = lineTaxSplit(entered, taxRatePercent, {
        inclusive,
        explicitTax: taxRatePercent > 0 ? null : item.tax,
      });
      subtotal += split.net;
      taxAmt += split.tax;
      normalized.push({
        productId: product.id,
        productName: item.productName || product.name,
        sku: item.sku || product.sku,
        quantity: ordered,
        receivedQty: 0,
        tradePrice,
        total: split.net,
        taxRatePercent: taxRatePercent > 0 ? taxRatePercent : undefined,
        tax: split.tax,
        taxInclusive: inclusive || undefined,
        unitsPerPack: pack > 1 ? pack : undefined,
      });
    }

    // discount passed separately by callers
    return { normalized, subtotal, taxAmt };
  }

  app.get('/api/purchase-orders', attachUser, requirePage('purchases'), async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const status = String(req.query.status || '').trim().toLowerCase();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 100;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = String(req.query.paged || '1') !== '0';

      const { rows, total } = await commercialRepository.listPurchaseOrdersSearch({
        q,
        status: ['open', 'partial', 'closed', 'cancelled'].includes(status) ? status : '',
        limit,
        offset,
        paged,
      });
      const items = rows.map((r) => mapPurchaseOrder(r, req.perms));
      if (!paged) return res.json(items);
      res.json({ items, total, limit, offset });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/purchase-orders/projection', attachUser, requirePage('purchases'), async (req, res) => {
    try {
      const lookbackDays = Math.max(1, Math.min(365, Number(req.query.lookbackDays) || 15));
      const coverDays = Math.max(1, Math.min(365, Number(req.query.coverDays) || 15));
      const onlyWithSales = String(req.query.onlyWithSales ?? '1') !== '0';
      const tz =
        String(req.query.tz || '').trim() || getShopTimezone?.() || 'Asia/Karachi';
      const report = await buildPurchaseOrderProjection(stockService.client, {
        lookbackDays,
        coverDays,
        timeZone: tz,
        onlyWithSales,
      });
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      if (!canViewCost) {
        for (const row of report.rows) {
          delete row.tradePrice;
        }
        for (const g of report.groups) {
          g.subtotal = undefined;
          for (const row of g.items) delete row.tradePrice;
        }
      }
      res.json(report);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/purchase-orders/:id', attachUser, requirePage('purchases'), async (req, res) => {
    try {
      const row = await commercialRepository.getPurchaseOrder(req.params.id);
      if (!row) return res.status(404).json({ error: 'Purchase order not found' });
      const mapped = mapPurchaseOrder(row, req.perms);
      const receipts = await commercialRepository.listPurchasesForOrder(row.id);
      mapped.receipts = receipts.map((p) => ({
        id: p.id,
        purchaseNumber: p.purchase_number,
        total: Number(p.total) || 0,
        createdAt: p.created_at,
      }));
      res.json(mapped);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/purchase-orders', attachUser, requireAction('purchaseOrders.create'), async (req, res) => {
    try {
      const { supplierId, items, discount, notes, expectedDate } = req.body || {};
      if (!supplierId) {
        return res.status(400).json({ error: 'Supplier is required for a purchase order' });
      }
      const supplier = await suppliersRepository.getById(supplierId);
      if (!supplier) {
        return res.status(400).json({ error: 'Supplier not found — pick from Supplier Master' });
      }

      const { normalized, subtotal, taxAmt } = await normalizePoLines(items);
      const discountAmt = Math.min(Math.max(0, Number(discount) || 0), Math.max(0, subtotal));
      if (discountAmt > 0.001 && !canPerformAction(req.perms, 'discount.apply')) {
        return res.status(403).json({ error: 'Discount permission required' });
      }
      const taxable = Math.max(0, Math.round((subtotal - discountAmt) * 100) / 100);
      const tax = Math.max(0, Math.round(taxAmt * 100) / 100);
      const total = Math.max(0, Math.round((taxable + tax) * 100) / 100);
      const expected =
        typeof expectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expectedDate)
          ? expectedDate
          : null;

      const id = uuidv4();
      const poNumber = await commercialRepository.nextPurchaseOrderNumber('PO');
      const created = await commercialRepository.createPurchaseOrder({
        id,
        po_number: poNumber,
        supplier_id: supplier.id,
        supplier_name: supplier.name,
        items: JSON.stringify(normalized),
        subtotal,
        discount: discountAmt,
        tax,
        total,
        status: 'open',
        notes: notes || null,
        expected_date: expected,
        created_at: nowSqlText(),
        updated_at: nowSqlText(),
      });

      await writeAudit(req, {
        action: 'create',
        entity: 'purchase_order',
        entityId: id,
        summary: `PO ${poNumber}: ${supplier.name} ${total}`,
        meta: { poNumber, supplierName: supplier.name, total, itemCount: normalized.length },
      });

      res.status(201).json(mapPurchaseOrder(created, req.perms));
    } catch (error) {
      const status = error.statusCode || (String(error.message || '').includes('required') ? 400 : 500);
      res.status(status).json({ error: error.message });
    }
  });

  app.put('/api/purchase-orders/:id', attachUser, requireAction('purchaseOrders.edit'), async (req, res) => {
    try {
      const row = await commercialRepository.getPurchaseOrder(req.params.id);
      if (!row) return res.status(404).json({ error: 'Purchase order not found' });
      if (row.status === 'cancelled') {
        return res.status(400).json({ error: 'Cancelled purchase orders cannot be edited' });
      }
      if (row.status === 'closed') {
        return res.status(400).json({ error: 'Closed purchase orders cannot be edited' });
      }

      const existingItems = parsePoItems(row.items);
      const hasReceive = existingItems.some((it) => (Number(it.receivedQty) || 0) > 0);
      const { items, discount, notes, expectedDate, supplierId } = req.body || {};

      let nextItems = existingItems;
      let subtotal = Number(row.subtotal) || 0;
      let taxAmt = Number(row.tax) || 0;

      if (Array.isArray(items)) {
        if (hasReceive) {
          return res.status(400).json({
            error: 'Lines cannot change after partial receive — cancel leftover or create a new PO',
          });
        }
        const normalized = await normalizePoLines(items);
        nextItems = normalized.normalized;
        subtotal = normalized.subtotal;
        taxAmt = normalized.taxAmt;
      }

      let supplier_id = row.supplier_id;
      let supplier_name = row.supplier_name;
      if (supplierId && supplierId !== row.supplier_id) {
        if (hasReceive) {
          return res.status(400).json({ error: 'Supplier cannot change after receive' });
        }
        const supplier = await suppliersRepository.getById(supplierId);
        if (!supplier) return res.status(400).json({ error: 'Supplier not found' });
        supplier_id = supplier.id;
        supplier_name = supplier.name;
      }

      const discountAmt = Math.min(
        Math.max(0, discount != null ? Number(discount) || 0 : Number(row.discount) || 0),
        Math.max(0, subtotal)
      );
      if (
        discountAmt > (Number(row.discount) || 0) + 0.001 &&
        !canPerformAction(req.perms, 'discount.apply')
      ) {
        return res.status(403).json({ error: 'Discount permission required' });
      }
      const taxable = Math.max(0, Math.round((subtotal - discountAmt) * 100) / 100);
      const tax = Math.max(0, Math.round(taxAmt * 100) / 100);
      const total = Math.max(0, Math.round((taxable + tax) * 100) / 100);
      const expected =
        expectedDate === null || expectedDate === ''
          ? null
          : typeof expectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expectedDate)
            ? expectedDate
            : row.expected_date;

      const status = purchaseOrderStatusFromItems(nextItems, row.status);
      const updated = await commercialRepository.updatePurchaseOrder(row.id, {
        supplier_id,
        supplier_name,
        items: JSON.stringify(nextItems),
        subtotal,
        discount: discountAmt,
        tax,
        total,
        status,
        notes: notes !== undefined ? notes || null : row.notes,
        expected_date: expectedDate !== undefined ? expected : row.expected_date,
      });

      await writeAudit(req, {
        action: 'update',
        entity: 'purchase_order',
        entityId: row.id,
        summary: `PO ${row.po_number} updated`,
      });

      res.json(mapPurchaseOrder(updated, req.perms));
    } catch (error) {
      const status = error.statusCode || 500;
      res.status(status).json({ error: error.message });
    }
  });

  app.post(
    '/api/purchase-orders/:id/cancel',
    attachUser,
    requireAction('purchaseOrders.edit'),
    async (req, res) => {
      try {
        const row = await commercialRepository.getPurchaseOrder(req.params.id);
        if (!row) return res.status(404).json({ error: 'Purchase order not found' });
        if (row.status === 'cancelled') {
          return res.json(mapPurchaseOrder(row, req.perms));
        }
        if (row.status === 'closed') {
          return res.status(400).json({ error: 'Closed purchase orders cannot be cancelled' });
        }
        const items = parsePoItems(row.items);
        const hasReceive = items.some((it) => (Number(it.receivedQty) || 0) > 0);
        // Partial POs: cancel marks remaining as abandoned (status cancelled).
        const updated = await commercialRepository.updatePurchaseOrder(row.id, {
          status: 'cancelled',
          notes: hasReceive
            ? [row.notes, 'Cancelled with partial receive'].filter(Boolean).join(' · ')
            : row.notes,
        });
        await writeAudit(req, {
          action: 'update',
          entity: 'purchase_order',
          entityId: row.id,
          summary: `PO ${row.po_number} cancelled`,
        });
        res.json(mapPurchaseOrder(updated, req.perms));
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  app.delete(
    '/api/purchase-orders/:id',
    attachUser,
    requireAction('purchaseOrders.delete'),
    async (req, res) => {
      try {
        const row = await commercialRepository.getPurchaseOrder(req.params.id);
        if (!row) return res.status(404).json({ error: 'Purchase order not found' });
        const items = parsePoItems(row.items);
        const hasReceive = items.some((it) => (Number(it.receivedQty) || 0) > 0);
        const receipts = await commercialRepository.listPurchasesForOrder(row.id);
        if (hasReceive || receipts.length > 0) {
          return res.status(400).json({
            error: 'Cannot delete a PO that already has receives — cancel it instead',
          });
        }
        await commercialRepository.deletePurchaseOrder(row.id);
        await writeAudit(req, {
          action: 'delete',
          entity: 'purchase_order',
          entityId: row.id,
          summary: `PO ${row.po_number} deleted`,
        });
        res.json({ ok: true });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  /** Remaining lines for receive UI (qty = remaining). */
  app.get(
    '/api/purchase-orders/:id/remaining',
    attachUser,
    requirePage('purchases'),
    async (req, res) => {
      try {
        const row = await commercialRepository.getPurchaseOrder(req.params.id);
        if (!row) return res.status(404).json({ error: 'Purchase order not found' });
        if (row.status === 'cancelled' || row.status === 'closed') {
          return res.status(400).json({ error: `PO is ${row.status} — nothing left to receive` });
        }
        const items = parsePoItems(row.items)
          .map((it) => {
            const rem = remainingPoQty(it);
            if (!(rem > 0)) return null;
            return {
              productId: it.productId,
              productName: it.productName,
              sku: it.sku,
              quantity: rem,
              receivedQty: rem,
              tradePrice: Number(it.tradePrice) || 0,
              taxRatePercent: it.taxRatePercent,
              taxInclusive: it.taxInclusive,
              unitsPerPack: it.unitsPerPack,
              total: 0,
            };
          })
          .filter(Boolean);
        res.json({
          id: row.id,
          poNumber: row.po_number,
          supplierId: row.supplier_id,
          supplierName: row.supplier_name,
          items,
        });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );
}
