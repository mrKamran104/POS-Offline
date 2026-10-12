/**
 * Quotations and convert-to-sale.
 */
import { v4 as uuidv4 } from 'uuid';
import { canPerformAction } from '../permissions.js';
import { resolveUnitsPerPack, pickSaleUnit } from '../looseStock.js';
import { createSaleWithStock } from '../services/saleCreate.js';
import { validateSaleItemExpiry } from '../saleExpiry.js';
import { attemptManagerPin } from '../managerPin.js';
import { quotationAuditMeta, invoiceAuditMeta } from '../auditMeta.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';
import { nowSqlText } from '../utils/nowSqlText.js';
import { shopRangeUtcSql, shopTodayKey } from '../utils/dateKey.js';
import { applyShopSaleTax, productSaleTaxRate } from '../reportHelpers.js';
import { resolveAndValidatePaymentSplit } from '../services/paymentSplit.js';
import { createCustomersRepository } from '../repositories/customersRepository.js';
import { createCustomerCreditService } from '../services/customerCredit.js';
import {
  assertNonFefoBatchPins,
  pinRequiredResponse,
} from '../services/saleBatchOverride.js';
import { createFbrSubmitSale } from '../services/fbrSubmitSale.js';

export function registerQuotationRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  commercialRepository,
  productsRepository,
  stockService,
  salesRepository,
  writeAudit,
  getTemplateConfig,
  getShopTimezone,
  isBusinessDateClosed,
  mapInvoice,
  prisma,
  settingsRepository,
}) {
  const fbrSubmit =
    prisma && settingsRepository
      ? createFbrSubmitSale({
          prisma,
          getTemplateConfig,
          getInvoiceSettings: () => settingsRepository.getInvoiceSettings(),
        })
      : null;

  async function blockIfDateClosed(dateKey, req) {
    if ((await isBusinessDateClosed(dateKey)) && req.user?.role !== 'admin') {
      return `Cannot save: ${dateKey} is a closed business day. Ask an admin to reopen Day Close first.`;
    }
    return null;
  }

  async function blockIfTodayClosed(req) {
    return blockIfDateClosed(shopTodayKey(getShopTimezone()), req);
  }

  function mapQuotation(row, perms) {
    if (!row) return null;
    let items = [];
    try {
      items = JSON.parse(row.items || '[]');
      if (!Array.isArray(items)) items = [];
    } catch {
      items = [];
    }
    if (!canPerformAction(perms, 'view.costPrice') && Array.isArray(items)) {
      items = items.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const copy = { ...item };
        delete copy.costPrice;
        if (Array.isArray(copy.batchAllocations)) {
          copy.batchAllocations = copy.batchAllocations.map((a) => {
            if (!a || typeof a !== 'object') return a;
            const alloc = { ...a };
            delete alloc.costPrice;
            return alloc;
          });
        }
        return copy;
      });
    }
    const subtotal = row.subtotal || 0;
    const discount = row.discount || 0;
    const total = row.total || 0;
    let tax = Number(row.tax);
    if (!Number.isFinite(tax)) {
      const taxable = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
      tax = Math.max(0, Math.round((total - taxable) * 100) / 100);
    }
    return {
      id: row.id,
      quotationNumber: row.quotation_number,
      customerId: row.customer_id || undefined,
      customerName: row.customer_name || 'Walk-in',
      items,
      subtotal,
      discount,
      tax,
      total,
      notes: row.notes || undefined,
      status: row.status || 'open',
      convertedInvoiceId: row.converted_invoice_id || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async function assertQuotationTaxTotals({ items, disc, clientTax, clientTotal }) {
    const tpl = await getTemplateConfig();
    const taxResult = applyShopSaleTax(items || [], tpl, disc);
    const taxAmt = taxResult.tax;
    const expectedTotal = taxResult.total;

    if (clientTax !== undefined && clientTax !== null) {
      const sentTax = Math.max(0, Number(clientTax) || 0);
      if (!tpl.taxEnabled && sentTax > 0.02) {
        throw Object.assign(new Error('Tax is disabled in Settings — send tax as 0'), {
          statusCode: 400,
        });
      }
      if (tpl.taxEnabled && Math.abs(sentTax - taxAmt) > 0.05) {
        throw Object.assign(
          new Error(
            `Tax (${sentTax.toFixed(2)}) does not match line rates (${taxAmt.toFixed(2)})`
          ),
          { statusCode: 400 }
        );
      }
    }
    if (clientTotal != null && Number.isFinite(Number(clientTotal))) {
      if (Math.abs(expectedTotal - Number(clientTotal)) > 0.05) {
        throw Object.assign(
          new Error(
            `Bill total (${Number(clientTotal).toFixed(2)}) does not match subtotal - discount + tax (${expectedTotal.toFixed(2)})`
          ),
          { statusCode: 400 }
        );
      }
    }
    return { taxAmt, tot: expectedTotal, items: taxResult.items };
  }

  function assertQuotationCatalogPrice(product, raw, req) {
    const canOverridePrice =
      req.user?.role === 'admin' || canPerformAction(req.perms, 'discount.apply');
    const pack = resolveUnitsPerPack(product) || Number(raw?.unitsPerPack) || 0;
    const saleUnit = pickSaleUnit(raw, product);
    const toUnitPrice = (stripPrice) =>
      pack > 1 && saleUnit === 'loose' ? stripPrice / pack : stripPrice;
    const retailUnit = toUnitPrice(Number(product.selling_price) || 0);
    const wholesaleStrip = Number(product.wholesale_price) || 0;
    const candidates = [retailUnit];
    const canWholesale =
      req.user?.role === 'admin' || canPerformAction(req.perms, 'pos.wholesale');
    if (wholesaleStrip > 0 && canWholesale) candidates.push(toUnitPrice(wholesaleStrip));
    const sentPrice = Number(raw?.sellingPrice) || 0;
    const matchesCatalog = candidates.some(
      (c) => Math.abs(c - sentPrice) <= Math.max(0.02, c * 0.01)
    );
    if (!matchesCatalog && !canOverridePrice) {
      const err = new Error(
        `Price override not allowed for "${product.name || raw?.productName || 'item'}" on this account`
      );
      err.statusCode = 403;
      throw err;
    }
  }

  async function normalizeQuotationItems(rawItems, req) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new Error('Add at least one item');
    }
    const items = [];
    for (const raw of rawItems) {
      const productId = raw?.productId;
      if (!productId) throw new Error('Each line needs a product');
      const product = await productsRepository.getById(productId);
      if (!product) throw new Error(`Item not found: ${raw.productName || productId}`);
      const qty = Number(raw.quantity) || 0;
      if (qty <= 0) throw new Error(`Invalid qty for ${product.name}`);
      const sell = Number(raw.sellingPrice);
      if (!Number.isFinite(sell) || sell < 0) {
        throw new Error(`Invalid price for ${product.name}`);
      }
      assertQuotationCatalogPrice(product, raw, req);
      const pack = resolveUnitsPerPack(product) || 0;
      // Model B: default pack items to piece (loose) sale — match POS.
      let saleUnit =
        raw.saleUnit === 'loose' || raw.saleUnit === 'strip'
          ? raw.saleUnit
          : pack > 1
            ? 'loose'
            : 'strip';
      if (pack <= 1) saleUnit = 'strip';
      const stripCost = Number(product.cost_price) || 0;
      const cost = pack > 1 && saleUnit === 'loose' ? stripCost / pack : stripCost;
      const lineTotal =
        raw.total != null && Number.isFinite(Number(raw.total))
          ? Number(raw.total)
          : Math.round(qty * sell * 100) / 100;
      const lineDisc = Math.max(0, Number(raw.discount) || 0);
      const lineDiscPct = Math.max(0, Number(raw.discountPercent) || 0);
      // Tax rate is server-owned (product → shop default). Never trust client taxRatePercent.
      const lineRate = productSaleTaxRate(product);
      items.push({
        productId,
        productName: raw.productName || product.name,
        quantity: qty,
        sellingPrice: sell,
        costPrice: cost,
        total: lineTotal,
        saleUnit,
        unitsPerPack: pack > 1 ? pack : undefined,
        ...(raw.lineId ? { lineId: String(raw.lineId) } : {}),
        ...(lineDisc > 0 ? { discount: Math.round(lineDisc * 100) / 100 } : {}),
        ...(lineDiscPct > 0 ? { discountPercent: Math.round(lineDiscPct * 100) / 100 } : {}),
        ...(lineRate != null ? { taxRatePercent: lineRate } : {}),
        ...(raw.batchId ? { batchId: String(raw.batchId) } : {}),
        ...(raw.batchNo ? { batchNo: String(raw.batchNo) } : {}),
        ...(raw.expiryDate != null && String(raw.expiryDate).trim()
          ? { expiryDate: String(raw.expiryDate).slice(0, 10) }
          : {}),
        ...(raw.batchFefoBypass ? { batchFefoBypass: true } : {}),
      });
    }
    return items;
  }

  function quotationHttpStatus(message, err) {
    if (err?.statusCode) return err.statusCode;
    if (/Price override/i.test(message || '')) return 403;
    if (/Add at least|Item not found|Invalid|needs a product|cannot be edited/i.test(message || '')) {
      return 400;
    }
    return 500;
  }

  // ---------- Quotations ----------
  app.get('/api/quotations', attachUser, requirePage('quotations'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Quotations service unavailable' });
      }
      const q = String(req.query.q || '').trim();
      const from = String(req.query.from || '').trim();
      const to = String(req.query.to || '').trim();
      const statusRaw = String(req.query.status || '').trim().toLowerCase();
      const status =
        statusRaw === 'open' || statusRaw === 'converted' || statusRaw === 'cancelled'
          ? statusRaw
          : '';
      const timeZone =
        typeof req.query.tz === 'string' && req.query.tz.trim()
          ? req.query.tz.trim()
          : getShopTimezone();
      const { startSql, endSql } = shopRangeUtcSql(from, to, timeZone);
      const listStartSql = status === 'open' ? null : startSql;
      const listEndSql = status === 'open' ? null : endSql;
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      if (!paged) {
        const rows = await commercialRepository.listQuotations({
          q,
          startSql: listStartSql,
          endSql: listEndSql,
          status,
        });
        return res.json(rows.map((row) => mapQuotation(row, req.perms)));
      }

      const pageLimit = limit || 100;
      const listFilter = {
        q,
        startSql: listStartSql,
        endSql: listEndSql,
        status,
      };
      const [aggregates, rows, listTotal] = await Promise.all([
        commercialRepository.quotationAggregates({ q, startSql, endSql }),
        commercialRepository.listQuotations({ ...listFilter, limit: pageLimit, offset }),
        commercialRepository.countQuotations(listFilter),
      ]);
      res.json({
        items: rows.map((row) => mapQuotation(row, req.perms)),
        total: Number(listTotal) || 0,
        limit: pageLimit,
        offset,
        summary: {
          openCount: Number(aggregates.openCount) || 0,
          openValue: Number(aggregates.openValue) || 0,
          convertedCount: Number(aggregates.convertedCount) || 0,
          convertedValue: Number(aggregates.convertedValue) || 0,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/quotations/:id', attachUser, requirePage('quotations'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Quotations service unavailable' });
      }
      const row = await commercialRepository.getQuotation(req.params.id);
      if (!row) return res.status(404).json({ error: 'Quotation not found' });
      res.json(mapQuotation(row, req.perms));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/quotations', attachUser, requireAction('quotations.create'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Quotations service unavailable' });
      }
      const { customerId, customerName, items: rawItems, subtotal, discount, tax, total, notes } =
        req.body;
      let items = await normalizeQuotationItems(rawItems, req);
      const sub = Number(subtotal) || items.reduce((s, i) => s + i.total, 0);
      let disc = Math.max(0, Number(discount) || 0);
      disc = Math.min(disc, Math.max(0, sub));
      if (disc > 0 && !canPerformAction(req.perms, 'discount.apply') && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Discount not allowed' });
      }
      let taxAmt;
      let tot;
      try {
        ({ taxAmt, tot, items } = await assertQuotationTaxTotals({
          items,
          sub,
          disc,
          clientTax: tax,
          clientTotal: total,
        }));
      } catch (err) {
        return res.status(err.statusCode || 400).json({ error: err.message });
      }
      if (sub < 0 || tot < 0 || disc < 0 || taxAmt < 0) {
        return res.status(400).json({ error: 'Invalid totals' });
      }
      const id = uuidv4();
      const quotationNumber = await commercialRepository.nextQuotationNumber('QTN');
      const created = await commercialRepository.createQuotation({
        id,
        quotation_number: quotationNumber,
        customer_id: customerId || null,
        customer_name: customerName || 'Walk-in',
        items: JSON.stringify(items),
        subtotal: sub,
        discount: disc,
        tax: taxAmt,
        total: tot,
        notes: notes || null,
        status: 'open',
      });
      await writeAudit(req, {
        action: 'create',
        entity: 'quotation',
        entityId: id,
        summary: `Quotation ${quotationNumber}`,
        meta: quotationAuditMeta(created),
      });
      res.status(201).json(mapQuotation(created, req.perms));
    } catch (error) {
      res.status(quotationHttpStatus(error.message, error)).json({ error: error.message });
    }
  });

  app.put('/api/quotations/:id', attachUser, requirePage('quotations'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Quotations service unavailable' });
      }
      const linking =
        req.body?.status === 'converted' && req.body?.convertedInvoiceId;
      const canEdit =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'quotations.edit');
      const canConvert =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'quotations.convert');
      if (linking ? !canConvert && !canEdit : !canEdit) {
        return res.status(403).json({ error: 'Not allowed' });
      }
      const existing = await commercialRepository.getQuotation(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Quotation not found' });
      if (existing.status === 'converted') {
        return res.status(400).json({ error: 'Converted quotation cannot be edited' });
      }
      if (existing.status === 'cancelled') {
        return res.status(400).json({ error: 'Cancelled quotation cannot be edited' });
      }

      if (req.body?.status === 'cancelled') {
        const cancelled = await commercialRepository.updateQuotation(req.params.id, {
          status: 'cancelled',
        });
        await writeAudit(req, {
          action: 'update',
          entity: 'quotation',
          entityId: req.params.id,
          summary: `Cancelled quotation ${existing.quotation_number}`,
          meta: withChangesMeta(undefined, [
            { field: 'status', from: existing.status, to: 'cancelled' },
          ]),
        });
        return res.json(mapQuotation(cancelled, req.perms));
      }

      if (req.body?.status === 'converted' && req.body?.convertedInvoiceId) {
        const invoiceId = String(req.body.convertedInvoiceId);
        const inv = salesRepository?.getInvoice
          ? await salesRepository.getInvoice(invoiceId)
          : null;
        if (!inv) {
          return res.status(400).json({ error: 'Converted invoice not found' });
        }
        const linked = await commercialRepository.updateQuotation(req.params.id, {
          status: 'converted',
          converted_invoice_id: invoiceId,
        });
        await writeAudit(req, {
          action: 'update',
          entity: 'quotation',
          entityId: req.params.id,
          summary: `Quotation ${existing.quotation_number} linked to sale`,
          meta: withChangesMeta(undefined, [
            { field: 'status', from: existing.status, to: 'converted' },
            { field: 'convertedInvoiceId', from: existing.converted_invoice_id, to: invoiceId },
          ]),
        });
        return res.json(mapQuotation(linked, req.perms));
      }

      const { customerId, customerName, items: rawItems, subtotal, discount, tax, total, notes } =
        req.body;
      let items =
        rawItems != null ? await normalizeQuotationItems(rawItems, req) : JSON.parse(existing.items || '[]');
      const sub =
        subtotal != null ? Number(subtotal) || 0 : items.reduce((s, i) => s + (Number(i.total) || 0), 0);
      let disc = discount != null ? Math.max(0, Number(discount) || 0) : existing.discount;
      disc = Math.min(Math.max(0, Number(disc) || 0), Math.max(0, sub));
      if (
        disc > (existing.discount || 0) &&
        !canPerformAction(req.perms, 'discount.apply') &&
        req.user?.role !== 'admin'
      ) {
        return res.status(403).json({ error: 'Discount not allowed' });
      }
      let taxAmt;
      let tot;
      try {
        ({ taxAmt, tot, items } = await assertQuotationTaxTotals({
          items,
          sub,
          disc,
          clientTax: tax != null ? tax : existing.tax,
          clientTotal: total != null ? total : undefined,
        }));
      } catch (err) {
        return res.status(err.statusCode || 400).json({ error: err.message });
      }

      const updated = await commercialRepository.updateQuotation(req.params.id, {
        customer_id: customerId !== undefined ? customerId || null : existing.customer_id,
        customer_name: customerName || existing.customer_name,
        items: JSON.stringify(items),
        subtotal: sub,
        discount: disc,
        tax: taxAmt,
        total: tot,
        notes: notes !== undefined ? notes || null : existing.notes,
      });
      const quotationChanges = collectChanges(
        {
          customerName: existing.customer_name,
          subtotal: existing.subtotal,
          discount: existing.discount,
          tax: existing.tax,
          total: existing.total,
          notes: existing.notes,
          itemCount: JSON.parse(existing.items || '[]').length,
        },
        {
          customerName: updated.customer_name,
          subtotal: updated.subtotal,
          discount: updated.discount,
          tax: updated.tax,
          total: updated.total,
          notes: updated.notes,
          itemCount: items.length,
        }
      );
      await writeAudit(req, {
        action: 'update',
        entity: 'quotation',
        entityId: req.params.id,
        summary: `Updated quotation ${existing.quotation_number}${changesSummarySuffix(quotationChanges)}`,
        meta: withChangesMeta(undefined, quotationChanges),
      });
      res.json(mapQuotation(updated, req.perms));
    } catch (error) {
      res.status(quotationHttpStatus(error.message, error)).json({ error: error.message });
    }
  });

  app.delete('/api/quotations/:id', attachUser, requireAction('quotations.delete'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Quotations service unavailable' });
      }
      const existing = await commercialRepository.getQuotation(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Quotation not found' });
      if (existing.status === 'converted') {
        return res.status(400).json({
          error: 'Converted quotation cannot be deleted — keep for audit trail',
        });
      }
      await commercialRepository.deleteQuotation(req.params.id);
      await writeAudit(req, {
        action: 'delete',
        entity: 'quotation',
        entityId: req.params.id,
        summary: `Deleted quotation ${existing.quotation_number}`,
        meta: quotationAuditMeta(existing),
      });
      res.json({ message: 'Quotation deleted' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * Convert an open quotation into a sale (deduct stock + create invoice).
   * Body: { paymentMethod, cashAmount?, …, managerOverridePin? }
   */
  app.post('/api/quotations/:id/convert', attachUser, requireAction('quotations.convert'), async (req, res) => {
    try {
      if (!commercialRepository || !stockService || !productsRepository) {
        return res.status(500).json({ error: 'Quotations service unavailable' });
      }
      const existing = await commercialRepository.getQuotation(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Quotation not found' });
      if (existing.status === 'converted') {
        return res.status(400).json({ error: 'Quotation already converted to a sale' });
      }
      if (existing.status === 'cancelled') {
        return res.status(400).json({ error: 'Cancelled quotation cannot be converted' });
      }

      const closedMsg = await blockIfTodayClosed(req);
      if (closedMsg) return res.status(400).json({ error: closedMsg });

      let items = [];
      try {
        items = JSON.parse(existing.items || '[]');
      } catch {
        items = [];
      }
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Quotation has no items to convert' });
      }

      // Re-normalize against current catalog (cost + pack) before sale.
      const normalized = await normalizeQuotationItems(items, req);
      const subtotal = Math.round(
        normalized.reduce((s, it) => s + (Number(it.total) || 0), 0) * 100
      ) / 100;
      const discount = Math.max(0, Number(existing.discount) || 0);
      if (discount > subtotal + 0.02) {
        return res.status(400).json({ error: 'Discount cannot exceed bill subtotal' });
      }

      const tpl = await getTemplateConfig();
      const taxResult = applyShopSaleTax(normalized, tpl, discount);
      const tax = taxResult.tax;
      const total = taxResult.total;
      const billedItems = taxResult.items;

      const allowedMethods = [
        'cash',
        'card',
        'credit',
        'bank',
        'cheque',
        'jazzcash',
        'easypaisa',
        'mixed',
      ];
      let paymentMethod = allowedMethods.includes(req.body?.paymentMethod)
        ? req.body.paymentMethod
        : 'cash';

      const pay = resolveAndValidatePaymentSplit({
        paymentMethod,
        billTotal: total,
        cashAmount: req.body?.cashAmount,
        cardAmount: req.body?.cardAmount,
        creditAmount: req.body?.creditAmount,
        bankAmount: req.body?.bankAmount,
        chequeAmount: req.body?.chequeAmount,
        jazzcashAmount: req.body?.jazzcashAmount,
        easypaisaAmount: req.body?.easypaisaAmount,
      });
      if (!pay.ok) {
        return res.status(400).json({ error: pay.error });
      }
      paymentMethod = pay.method;
      let cash = pay.cash;
      let card = pay.card;
      let credit = pay.credit;
      let bank = pay.bank;
      let cheque = pay.cheque;
      let jazzcash = pay.jazzcash;
      let easypaisa = pay.easypaisa;

      const customerId = existing.customer_id || null;
      if ((paymentMethod === 'credit' || credit > 0) && !customerId) {
        return res.status(400).json({ error: 'Select a customer for credit sales' });
      }

      const batchMode = Boolean(tpl.showBatchExpiry);
      const managerOverridePin = req.body?.managerOverridePin;
      let overrideAuthorized = false;
      const overrideLines = [];
      const isAdminUser = req.user?.role === 'admin';
      const pinUserId = req.user?.id || 'anon';

      const authorizeManagerOverride = async () => {
        if (overrideAuthorized) return { ok: true };
        if (!managerOverridePin) return { ok: false, needsPin: true };
        const pinResult = attemptManagerPin(tpl, managerOverridePin, pinUserId);
        if (!pinResult.ok) return pinResult;
        overrideAuthorized = true;
        return { ok: true };
      };

      for (const item of billedItems) {
        const product = await productsRepository.getById(item.productId);
        const check = await validateSaleItemExpiry(
          stockService,
          item,
          product?.name || item.productName,
          { batchMode, allowExpired: false }
        );
        if (!check.ok) {
          if (isAdminUser) {
            overrideAuthorized = true;
          } else {
            const auth = await authorizeManagerOverride();
            if (!auth.ok && !auth.needsPin) {
              return res.status(auth.status || 403).json({ error: auth.error });
            }
          }
          if (!overrideAuthorized) {
            return res.status(400).json(pinRequiredResponse(check.error));
          }
          overrideLines.push(item);
        }
      }

      {
        const fefo = await assertNonFefoBatchPins({
          items: billedItems,
          batchMode,
          isAdminUser,
          stockService,
          productsRepository,
          authorizeManagerOverride,
        });
        if (!fefo.ok) {
          return res.status(fefo.status || 400).json(
            pinRequiredResponse(fefo.error, { needsPin: Boolean(fefo.needsPin), code: fefo.code })
          );
        }
      }

      const quoteNotes = existing.notes ? String(existing.notes).trim() : '';
      const convertNote = `Converted from ${existing.quotation_number}`;
      const saleNotes = quoteNotes ? `${quoteNotes} · ${convertNote}` : convertNote;

      const { invoice, invoiceNumber, id } = await stockService.transaction(async (ops) => {
        if (credit > 0.001 && customerId) {
          const txCredit = createCustomerCreditService(createCustomersRepository(ops.client));
          const limitCheck = await txCredit.assertCreditLimit(customerId, credit);
          if (!limitCheck.ok) {
            const err = new Error(limitCheck.error || 'Credit limit exceeded');
            err.statusCode = limitCheck.status || 400;
            throw err;
          }
        }
        const sale = await createSaleWithStock(ops, {
          uuidv4,
          items: billedItems,
          customerId,
          customerName: existing.customer_name || 'Walk-in',
          subtotal,
          discount,
          tax,
          total,
          paymentMethod,
          cash,
          card,
          credit,
          bank,
          cheque,
          jazzcash,
          easypaisa,
          notes: saleNotes,
          salesman: req.user?.full_name || req.user?.email || '',
          createdBy: req.user?.id || null,
          batchMode,
          overrideLines,
        });

        const stillOpen = await ops.client.quotations.findUnique({
          where: { id: existing.id },
          select: { status: true },
        });
        if (!stillOpen || stillOpen.status === 'converted') {
          throw new Error('Quotation already converted to a sale');
        }

        await ops.client.quotations.update({
          where: { id: existing.id },
          data: {
            status: 'converted',
            converted_invoice_id: sale.id,
            updated_at: nowSqlText(),
          },
        });

        return sale;
      });

      const refreshed = await commercialRepository.getQuotation(existing.id);
      await writeAudit(req, {
        action: 'create',
        entity: 'invoice',
        entityId: id,
        summary: `Sale ${invoiceNumber} (from quote ${existing.quotation_number})`,
        meta: {
          ...invoiceAuditMeta({
            invoiceNumber,
            customerName: invoice.customer_name,
            paymentMethod: invoice.payment_method,
            subtotal: invoice.subtotal,
            discount: invoice.discount,
            tax: invoice.tax,
            total: invoice.total,
            profit: invoice.profit,
            notes: invoice.notes,
          }),
          quotationId: existing.id,
          quotationNumber: existing.quotation_number,
        },
      });

      let invoiceRow = invoice;
      if (fbrSubmit) {
        try {
          const submitted = await fbrSubmit.submitInvoiceToFbr(invoice);
          invoiceRow = submitted.invoice || invoice;
        } catch (fbrErr) {
          console.warn('FBR submit after quote convert:', fbrErr?.message || fbrErr);
        }
      }

      res.status(201).json({
        invoice: await mapInvoice(invoiceRow, req.perms),
        quotation: mapQuotation(refreshed, req.perms),
      });
    } catch (error) {
      const status = quotationHttpStatus(error.message, error);
      res.status(status).json({ error: error.message });
    }
  });

}
