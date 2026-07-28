/**
 * Abuzar-style modules: purchase returns, payables, stock adjust,
 * expenses, quotations, price list, and computed reports.
 */
import { writeAudit } from './audit.js';
import { getDefaultExpiryWarnDays, getDefaultReorderLevel, isProductLowStock } from './stockAlerts.js';
import { canAccessPage, stripInvoice } from './permissions.js';
import { computeStockInsights } from './stockInsights.js';
import { buildStockReport } from './stockReport.js';
import { buildExpiryLossReport } from './expiryLossReport.js';
import { isMissingExpiry } from './expiry.js';
import {
  shopTodayKey,
  resolveReportTz,
  inShopDateRange,
  toDateKeyInTz as toDateKeyInTzFromDateKey,
  shopRangeWhereSql,
  readShopTimezone,
} from './dateKey.js';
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
} from './reportHelpers.js';
import {
  isBatchInventoryEnabled,
  readTemplateConfig,
  addBatchStock,
  deductFefo,
  deductFromBatch,
  applyStockDeltaBatchMode,
  validateFefoSaleItem,
  reduceBatchStock,
  restoreBatchAllocations,
  getFefoHeadBatch,
  syncProductFromBatches,
  consolidateSyntheticBatches,
} from './batchInventory.js';
import {
  resolveUnitsPerPack,
  productTabletsAvailable,
  saleQtyToTablets,
  pickSaleUnit,
  deductTabletsFromBatch,
  deductTabletsFefo,
  deductTabletsFromProduct,
  restoreTabletsToBatch,
  restoreTabletsToProduct,
} from './looseStock.js';
import {
  supplierPayableBalance as calcSupplierPayableBalance,
  supplierReturnCredit,
  allocateSupplierPaymentToPurchases,
  reverseSupplierPaymentAllocations,
  parsePaymentAllocations,
  allocatedToPurchase,
  allocationsByPurchaseId,
  normalizeSupplierPayMethod,
  supplierAgingBuckets,
  linePurchaseAmount,
  purchasePayStatus,
} from './supplierPayables.js';
import { buildCustomerAgingReport } from './customerCredit.js';
import { nextPrefixedNumber } from './phoneNormalize.js';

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

export function registerAbuzarRoutes(app, db, {
  attachUser,
  requireAdmin,
  requirePage,
  requireAction,
  canPerformAction,
  uuidv4,
  toDateKeyInTz: toDateKeyInTzInjected,
}) {
  const toDateKeyInTz = toDateKeyInTzInjected || toDateKeyInTzFromDateKey;

  function reportTz(req) {
    return resolveReportTz(db, req.query?.tz);
  }

  // Same shop-calendar Day Close gate used for invoice/return delete in server.js —
  // blocks money/stock-moving creates against an already-closed business day so closed
  // day totals can't silently drift after the day is "locked". Admins can bypass.
  // When Settings.enableDayClose is false, gates are off (matches FE hide of Day Close).
  function isDayCloseEnforced() {
    return readTemplateConfig(db).enableDayClose !== false;
  }

  function isBusinessDateClosed(dateKey) {
    if (!dateKey || !isDayCloseEnforced()) return false;
    return !!db.prepare('SELECT id FROM day_closes WHERE business_date = ?').get(dateKey);
  }

  function blockIfDateClosed(dateKey, req) {
    if (isBusinessDateClosed(dateKey) && req.user?.role !== 'admin') {
      return `Cannot save: ${dateKey} is a closed business day. Ask an admin to reopen Day Close first.`;
    }
    return null;
  }

  function blockIfTodayClosed(req) {
    return blockIfDateClosed(shopTodayKey(db), req);
  }

  function inRangeAt(at, from, to, tz) {
    return inShopDateRange(at, from, to, tz);
  }

  function nextNumber(table, prefix) {
    const column =
      table === 'supplier_payments'
        ? 'payment_number'
        : table === 'purchase_returns'
          ? 'return_number'
          : table === 'expenses'
            ? 'expense_number'
            : table === 'stock_adjustments'
              ? 'adjustment_number'
              : table === 'quotations'
                ? 'quotation_number'
                : 'payment_number';
    return nextPrefixedNumber(db, table, column, prefix);
  }

  function mapPurchaseReturn(row, perms) {
    if (!row) return null;
    let items = JSON.parse(row.items || '[]');
    if (perms && !canPerformAction(perms, 'view.costPrice')) {
      items = items.map((it) => {
        if (!it || typeof it !== 'object') return it;
        const out = { ...it };
        delete out.tradePrice;
        delete out.total;
        return out;
      });
    }
    return {
      id: row.id,
      returnNumber: row.return_number,
      purchaseId: row.purchase_id || undefined,
      purchaseNumber: row.purchase_number || undefined,
      supplierId: row.supplier_id || undefined,
      supplierName: row.supplier_name,
      items,
      subtotal: row.subtotal || 0,
      discount: row.discount || 0,
      total: row.total || 0,
      notes: row.notes || undefined,
      createdAt: row.created_at,
    };
  }

  function mapSupplierPayment(row) {
    if (!row) return null;
    return {
      id: row.id,
      paymentNumber: row.payment_number,
      supplierId: row.supplier_id,
      supplierName: row.supplier_name,
      amount: row.amount || 0,
      method: row.method || 'cash',
      notes: row.notes || undefined,
      allocations: parsePaymentAllocations(row.allocations),
      createdAt: row.created_at,
    };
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

  /** Strip trade/cost price and line money fields from purchase report line items. */
  function stripPurchaseReportItem(item, canViewCost) {
    if (canViewCost || !item || typeof item !== 'object') return item;
    const out = { ...item };
    delete out.tradePrice;
    delete out.costPrice;
    delete out.total;
    return out;
  }

  /** Redact purchase/return document money fields when caller lacks view.costPrice. */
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

  function mapExpense(row) {
    if (!row) return null;
    return {
      id: row.id,
      expenseNumber: row.expense_number,
      category: row.category || 'misc',
      description: row.description || '',
      amount: row.amount || 0,
      method: row.method || 'cash',
      expenseDate: row.expense_date,
      notes: row.notes || undefined,
      createdAt: row.created_at,
    };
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

  function shopTaxFromTaxable(taxable) {
    const tpl = readTemplateConfig(db);
    const taxEnabled = Boolean(tpl.taxEnabled);
    const taxRatePercent = Number(tpl.taxRatePercent) || 0;
    if (!taxEnabled || !(taxRatePercent > 0)) return 0;
    return Math.round(((taxable * Math.min(100, Math.max(0, taxRatePercent))) / 100) * 100) / 100;
  }

  function assertQuotationTaxTotals({ sub, disc, clientTax, clientTotal }) {
    const taxable = Math.max(0, Math.round((sub - disc) * 100) / 100);
    const serverTax = shopTaxFromTaxable(taxable);
    const taxEnabled = Boolean(readTemplateConfig(db).taxEnabled);
    const taxAmt = taxEnabled ? serverTax : 0;
    const expectedTotal = Math.round((taxable + taxAmt) * 100) / 100;

    // When clientTax is provided, validate against shop rate; when omitted (convert), just use shop.
    if (clientTax !== undefined && clientTax !== null) {
      const sentTax = Math.max(0, Number(clientTax) || 0);
      if (!taxEnabled && sentTax > 0.02) {
        throw Object.assign(new Error('Tax is disabled in Settings — send tax as 0'), {
          statusCode: 400,
        });
      }
      if (taxEnabled && Math.abs(sentTax - serverTax) > 0.05) {
        const rate = Number(readTemplateConfig(db).taxRatePercent) || 0;
        throw Object.assign(
          new Error(
            `Tax (${sentTax.toFixed(2)}) does not match shop rate ${rate}% (${serverTax.toFixed(2)})`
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
    return { taxable, taxAmt, tot: expectedTotal };
  }

  /** Same catalog-price gate as POST /api/invoices — reject non-retail/wholesale unless discount.apply. */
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

  function normalizeQuotationItems(rawItems, req) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new Error('Add at least one item');
    }
    const items = [];
    for (const raw of rawItems) {
      const productId = raw?.productId;
      if (!productId) throw new Error('Each line needs a product');
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!product) throw new Error(`Item not found: ${raw.productName || productId}`);
      const qty = Number(raw.quantity) || 0;
      if (qty <= 0) throw new Error(`Invalid qty for ${product.name}`);
      const sell = Number(raw.sellingPrice);
      if (!Number.isFinite(sell) || sell < 0) {
        throw new Error(`Invalid price for ${product.name}`);
      }
      assertQuotationCatalogPrice(product, raw, req);
      const pack = resolveUnitsPerPack(product) || 0;
      let saleUnit = raw.saleUnit === 'loose' || raw.saleUnit === 'strip' ? raw.saleUnit : 'strip';
      if (pack <= 1) saleUnit = 'strip';
      // Never trust client cost — always products.cost_price (+ pack/loose)
      const stripCost = Number(product.cost_price) || 0;
      const cost = pack > 1 && saleUnit === 'loose' ? stripCost / pack : stripCost;
      const lineTotal =
        raw.total != null && Number.isFinite(Number(raw.total))
          ? Number(raw.total)
          : Math.round(qty * sell * 100) / 100;
      items.push({
        productId,
        productName: raw.productName || product.name,
        quantity: qty,
        sellingPrice: sell,
        costPrice: cost,
        total: lineTotal,
        saleUnit,
        unitsPerPack: pack > 1 ? pack : undefined,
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

  // ---------- Purchase returns ----------
  app.get('/api/purchase-returns', attachUser, requirePage('purchaseReturns'), (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      const where = [];
      const params = [];
      if (q) {
        where.push(
          `(return_number LIKE ? COLLATE NOCASE OR IFNULL(purchase_number,'') LIKE ? COLLATE NOCASE OR supplier_name LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
        );
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const orderSql = 'ORDER BY created_at DESC';

      if (!paged) {
        const UNPAGED_CAP = Math.min(5000, Math.max(1, Number(req.query.limit) || 2000));
        const rows = db
          .prepare(`SELECT * FROM purchase_returns ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
          .all(...params, UNPAGED_CAP, offset);
        return res.json(rows.map((r) => mapPurchaseReturn(r, req.perms)));
      }

      const total =
        Number(db.prepare(`SELECT COUNT(*) AS c FROM purchase_returns ${whereSql}`).get(...params)?.c) ||
        0;
      const rows = db
        .prepare(`SELECT * FROM purchase_returns ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
        .all(...params, limit || 50, offset);
      res.json({
        items: rows.map((r) => mapPurchaseReturn(r, req.perms)),
        total,
        limit: limit || 50,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/purchase-returns', attachUser, requireAction('purchaseReturns.create'), (req, res) => {
    try {
      const dayCloseError = blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });

      const { purchaseId, supplierId, supplierName, items, notes } = req.body;
      if (!purchaseId) {
        return res.status(400).json({
          error: 'Select a purchase bill — standalone returns without a bill are not allowed',
        });
      }
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Add at least one item' });
      }

      let purchaseNumber = req.body.purchaseNumber || null;
      let resolvedSupplierId = supplierId || null;
      let resolvedSupplierName = supplierName || 'Supplier';
      let purchaseRow = null;
      let purchaseItems = [];

      purchaseRow = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId);
      if (!purchaseRow) return res.status(404).json({ error: 'Purchase not found' });
      purchaseNumber = purchaseRow.purchase_number;
      resolvedSupplierId = purchaseRow.supplier_id;
      resolvedSupplierName = purchaseRow.supplier_name;
      try {
        purchaseItems = JSON.parse(purchaseRow.items || '[]');
      } catch {
        purchaseItems = [];
      }

      const purchasedCaps = new Map();
      for (const it of purchaseItems) {
        // Cap key is productId|batchId when purchase stored a batch; otherwise productId|
        const key = `${it.productId}|${it.batchId || ''}`;
        const prev = purchasedCaps.get(key) || { qty: 0, loose: 0 };
        prev.qty += Number(it.receivedQty != null ? it.receivedQty : it.quantity) || 0;
        prev.loose += Number(it.looseQty) || 0;
        purchasedCaps.set(key, prev);
      }

      // Already returned — key against purchase caps (ignore client batchId when purchase had none)
      const already = new Map();
      if (purchaseId) {
        const prior = db
          .prepare('SELECT items FROM purchase_returns WHERE purchase_id = ?')
          .all(purchaseId);
        for (const pr of prior) {
          let list = [];
          try {
            list = JSON.parse(pr.items || '[]');
          } catch {
            list = [];
          }
          for (const it of list) {
            const batchKey = `${it.productId}|${it.batchId || ''}`;
            const productKey = `${it.productId}|`;
            let key = purchasedCaps.has(batchKey) ? batchKey : productKey;
            if (!purchasedCaps.has(key)) {
              const alt = [...purchasedCaps.keys()].find((k) =>
                k === productKey || k.startsWith(`${it.productId}|`)
              );
              if (alt) key = alt;
            }
            const prev = already.get(key) || { qty: 0, loose: 0 };
            prev.qty += Number(it.quantity) || 0;
            prev.loose += Number(it.looseQty) || 0;
            already.set(key, prev);
          }
        }
      }

      const normalized = [];
      let subtotal = 0;
      for (const item of items) {
        if (!item?.productId) throw new Error('Each line needs a product');
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
        if (!product) throw new Error(`Item not found: ${item.productName || item.productId}`);
        const pack = resolveUnitsPerPack(product) || 0;
        let qty = Math.max(0, Number(item.quantity) || 0);
        let looseQty = Math.max(0, Number(item.looseQty) || 0);
        if (!(pack > 1)) looseQty = 0;
        if (pack > 1 && looseQty >= pack) {
          throw new Error(
            `${product.name}: tablets must be less than pack size (${pack})`
          );
        }
        if (!Number.isInteger(qty) || (looseQty && !Number.isInteger(looseQty))) {
          throw new Error(`${product.name}: use whole numbers for qty`);
        }
        if (qty <= 0 && looseQty <= 0) continue;

        // Cap keys are productId|batchId (or productId| when purchase had no batch).
        // Resolve client batchId against purchase caps — missing/wrong batchId used to
        // fall through to productId| with qty 0 and falsely "exceed" a valid 1-strip return.
        const clientBatchId = item.batchId ? String(item.batchId) : '';
        const batchKey = `${item.productId}|${clientBatchId}`;
        const productKey = `${item.productId}|`;
        const productCapKeys = [...purchasedCaps.keys()].filter(
          (k) => k === productKey || k.startsWith(`${item.productId}|`)
        );

        let capKey = null;
        if (clientBatchId && purchasedCaps.has(batchKey)) {
          capKey = batchKey;
        } else if (productCapKeys.length === 1) {
          capKey = productCapKeys[0];
        } else if (purchasedCaps.has(productKey) && productCapKeys.length <= 1) {
          capKey = productKey;
        } else if (productCapKeys.length > 1) {
          // Prefer a purchase line batch that still has enough remaining capacity.
          for (const pit of purchaseItems) {
            if (pit.productId !== item.productId) continue;
            const k = `${pit.productId}|${pit.batchId || ''}`;
            if (!purchasedCaps.has(k)) continue;
            const capTry = purchasedCaps.get(k) || { qty: 0, loose: 0 };
            const usedTry = already.get(k) || { qty: 0, loose: 0 };
            const leftQ = Math.max(0, capTry.qty - usedTry.qty);
            const leftL = Math.max(0, capTry.loose - usedTry.loose);
            if (pack > 1) {
              if (leftQ * pack + leftL + 0.001 >= qty * pack + looseQty) {
                capKey = k;
                break;
              }
            } else if (leftQ + 0.001 >= qty) {
              capKey = k;
              break;
            }
          }
        }

        const capBid = capKey ? capKey.slice(item.productId.length + 1) : '';
        const effectiveBatchId = capBid || undefined;

        if (purchaseId) {
          let leftQty = 0;
          let leftLoose = 0;
          if (capKey) {
            const cap = purchasedCaps.get(capKey) || { qty: 0, loose: 0 };
            const used = already.get(capKey) || { qty: 0, loose: 0 };
            leftQty = Math.max(0, cap.qty - used.qty);
            leftLoose = Math.max(0, cap.loose - used.loose);
          } else {
            for (const k of productCapKeys) {
              const cap = purchasedCaps.get(k) || { qty: 0, loose: 0 };
              const used = already.get(k) || { qty: 0, loose: 0 };
              leftQty += Math.max(0, cap.qty - used.qty);
              leftLoose += Math.max(0, cap.loose - used.loose);
            }
          }
          if (pack > 1) {
            const leftTabs = leftQty * pack + leftLoose;
            const needTabs = qty * pack + looseQty;
            if (!capKey || needTabs > leftTabs + 0.001) {
              throw new Error(
                `${product.name}: return exceeds purchased (left ${leftQty} str + ${leftLoose} tab)`
              );
            }
          } else if (!capKey || qty > leftQty + 0.001) {
            throw new Error(`${product.name}: return exceeds purchased (left ${leftQty})`);
          }
          const cur = already.get(capKey) || { qty: 0, loose: 0 };
          cur.qty += qty;
          cur.loose += looseQty;
          already.set(capKey, cur);
        }

        // Never trust client tradePrice — resolve from matching purchase line (AP credit integrity).
        let tradePrice = 0;
        if (purchaseId && purchaseItems.length) {
          const match =
            purchaseItems.find(
              (it) =>
                it.productId === item.productId &&
                (effectiveBatchId
                  ? String(it.batchId || '') === String(effectiveBatchId)
                  : true)
            ) || purchaseItems.find((it) => it.productId === item.productId);
          if (match) {
            tradePrice = Number(match.tradePrice);
          }
        }
        if (!Number.isFinite(tradePrice) || tradePrice < 0) {
          // Fallback only when purchase line missing TP — still reject client spoof by ignoring body
          tradePrice = Number(product.cost_price) || 0;
        }
        if (!Number.isFinite(tradePrice) || tradePrice < 0) {
          throw new Error(`Invalid trade price for ${product.name}`);
        }
        const lineTotal = linePurchaseAmount(
          { receivedQty: qty, looseQty, tradePrice },
          pack
        );
        subtotal += lineTotal;
        normalized.push({
          productId: product.id,
          productName: item.productName || product.name,
          sku: item.sku || product.sku,
          quantity: qty,
          looseQty,
          tradePrice,
          total: lineTotal,
          batchId: effectiveBatchId || undefined,
          batchNo: effectiveBatchId ? item.batchNo || undefined : undefined,
          expiryDate: item.expiryDate || undefined,
          unitsPerPack: pack > 1 ? pack : undefined,
        });
      }

      if (normalized.length === 0) {
        return res.status(400).json({ error: 'Enter strips or tablets to return' });
      }
      if (!resolvedSupplierId) {
        return res.status(400).json({ error: 'Supplier required for purchase return (payables credit)' });
      }
      subtotal = Math.round(subtotal * 1000) / 1000;

      // Prorate bill discount so return credit matches net paid/payable
      let discount = 0;
      if (purchaseRow) {
        const priorDisc =
          db
            .prepare(
              `SELECT COALESCE(SUM(discount), 0) AS t FROM purchase_returns WHERE purchase_id = ?`
            )
            .get(purchaseId)?.t || 0;
        discount = prorateBillDiscount(
          purchaseRow.subtotal,
          purchaseRow.discount,
          subtotal,
          priorDisc
        );
      }
      const total = Math.max(0, Math.round((subtotal - discount) * 1000) / 1000);

      const id = uuidv4();
      const returnNumber = nextNumber('purchase_returns', 'PRT');

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO purchase_returns (
            id, return_number, purchase_id, purchase_number, supplier_id, supplier_name,
            items, subtotal, discount, total, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          returnNumber,
          purchaseId || null,
          purchaseNumber,
          resolvedSupplierId,
          resolvedSupplierName,
          JSON.stringify(normalized),
          subtotal,
          discount,
          total,
          notes || null
        );
        // Refresh purchase status after return credit
        if (purchaseId && purchaseRow) {
          const paid = Number(purchaseRow.paid_amount) || 0;
          const billTotal = Number(purchaseRow.total) || 0;
          const retCredit =
            db
              .prepare(
                `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns WHERE purchase_id = ?`
              )
              .get(purchaseId)?.t || 0;
          const status = purchasePayStatus(paid, billTotal, retCredit);
          db.prepare(`UPDATE purchases SET status = ? WHERE id = ?`).run(status, purchaseId);
        }

        for (const item of normalized) {
          const qty = Number(item.quantity) || 0;
          const looseQty = Math.max(0, Number(item.looseQty) || 0);
          const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
          if (!product) throw new Error(`Item not found: ${item.productName || item.productId}`);
          const pack = resolveUnitsPerPack(product) || 0;
          const needTabs = pack > 1 ? qty * pack + looseQty : qty;
          const availTabs =
            pack > 1 ? productTabletsAvailable(product, pack) : Number(product.stock) || 0;
          if (availTabs < needTabs) {
            throw new Error(`Insufficient stock for ${product.name}`);
          }
          if (isBatchInventoryEnabled(db)) {
            if (item.batchId) {
              const batch = db
                .prepare('SELECT * FROM product_batches WHERE id = ? AND product_id = ?')
                .get(item.batchId, item.productId);
              if (!batch) throw new Error(`Batch not found for ${product.name}`);
              if (pack > 1) {
                deductTabletsFromBatch(db, item.batchId, needTabs, pack);
                syncProductFromBatches(db, item.productId);
              } else {
                if ((Number(batch.quantity) || 0) < qty) {
                  throw new Error(
                    `Insufficient batch qty for ${product.name} (${batch.batch_no || 'batch'})`
                  );
                }
                deductFromBatch(db, item.batchId, qty);
              }
            } else if (pack > 1) {
              deductTabletsFefo(db, item.productId, needTabs, pack);
              syncProductFromBatches(db, item.productId);
            } else {
              deductFefo(db, item.productId, qty);
            }
          } else if (pack > 1) {
            deductTabletsFromProduct(db, product, needTabs, pack);
          } else {
            db.prepare(
              `UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?`
            ).run(qty, item.productId);
          }
        }
      });
      tx();
      writeAudit(db, req, {
        action: 'create',
        entity: 'purchase_return',
        entityId: id,
        summary: `Purchase return ${returnNumber}`,
        meta: {
          supplierId: resolvedSupplierId,
          items: normalized.map((item) => ({
            productId: item.productId,
            batchId: item.batchId || null,
            batchNo: item.batchNo || null,
            qty: item.quantity,
            looseQty: item.looseQty,
          })),
        },
      });
      res.status(201).json(
        mapPurchaseReturn(db.prepare('SELECT * FROM purchase_returns WHERE id = ?').get(id), req.perms)
      );
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete(
    '/api/purchase-returns/:id',
    attachUser,
    requireAction('purchaseReturns.delete'),
    (req, res) => {
      try {
        const row = db.prepare('SELECT * FROM purchase_returns WHERE id = ?').get(req.params.id);
        if (!row) return res.status(404).json({ error: 'Purchase return not found' });
        const dayCloseError = blockIfDateClosed(toDateKeyInTz(row.created_at, readShopTimezone(db)), req);
        if (dayCloseError) return res.status(400).json({ error: dayCloseError });
        const items = JSON.parse(row.items || '[]');
        const tx = db.transaction(() => {
          for (const item of items) {
            const qty = Number(item.quantity) || 0;
            const looseQty = Math.max(0, Number(item.looseQty) || 0);
            if ((qty <= 0 && looseQty <= 0) || !item.productId) continue;
            const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
            if (!product) {
              throw new Error(
                `Cannot reverse return: product missing (${item.productName || item.productId})`
              );
            }
            if (isBatchInventoryEnabled(db)) {
              if (item.batchId) {
                const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(item.batchId);
                if (!batch) {
                  throw new Error(
                    `Cannot reverse return: batch missing for ${product.name} — recreate batch or adjust stock first`
                  );
                }
                const pack = resolveUnitsPerPack(product) || 0;
                if (pack > 1) {
                  restoreTabletsToBatch(db, item.batchId, qty * pack + looseQty, pack);
                  syncProductFromBatches(db, item.productId);
                } else {
                  db.prepare(
                    `UPDATE product_batches SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`
                  ).run(qty, item.batchId);
                  syncProductFromBatches(db, item.productId);
                }
              } else {
                // Restore without stored batchId: use return line expiry if present;
                // never create a null-expiry batch in batch mode.
                const exp =
                  typeof item.expiryDate === 'string' && item.expiryDate.trim()
                    ? item.expiryDate.trim()
                    : null;
                if (isMissingExpiry(exp)) {
                  throw new Error(
                    `Cannot reverse return for ${product.name}: no expiry on return line — adjust stock first`
                  );
                }
                addBatchStock(db, {
                  productId: item.productId,
                  batchNo: item.batchNo || 'RTN',
                  expiryDate: exp,
                  quantity: qty,
                  looseQty,
                  costPrice: Number(item.tradePrice) || 0,
                });
              }
            } else {
              const pack = resolveUnitsPerPack(product) || 0;
              if (pack > 1) {
                restoreTabletsToProduct(db, item.productId, qty * pack + looseQty, pack);
              } else {
                db.prepare(
                  `UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?`
                ).run(qty, item.productId);
              }
            }
          }
          db.prepare('DELETE FROM purchase_returns WHERE id = ?').run(req.params.id);
          if (row.purchase_id) {
            const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(row.purchase_id);
            if (purchase) {
              const paid = Number(purchase.paid_amount) || 0;
              const billTotal = Number(purchase.total) || 0;
              const retCredit =
                db
                  .prepare(
                    `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns WHERE purchase_id = ?`
                  )
                  .get(row.purchase_id)?.t || 0;
              const status = purchasePayStatus(paid, billTotal, retCredit);
              db.prepare(`UPDATE purchases SET status = ? WHERE id = ?`).run(status, row.purchase_id);
            }
          }
        });
        tx();
        writeAudit(db, req, {
          action: 'delete',
          entity: 'purchase_return',
          entityId: req.params.id,
          summary: `Deleted purchase return ${row.return_number}`,
        });
        res.json({ message: 'Purchase return deleted and stock restored' });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  // ---------- Supplier payables ----------
  app.get('/api/payables/balances', attachUser, requirePage('payables'), (req, res) => {
    try {
      const withBalanceOnly = String(req.query.withBalance || '') === '1';
      const shopTz = readShopTimezone(db);
      const todayKey =
        typeof toDateKeyInTz === 'function'
          ? toDateKeyInTz(new Date(), shopTz)
          : new Date().toISOString().slice(0, 10);
      const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY name').all();
      const rows = [];
      for (const s of suppliers) {
        const purchasesGross =
          db.prepare('SELECT COALESCE(SUM(total), 0) as t FROM purchases WHERE supplier_id = ?').get(s.id)
            ?.t || 0;
        const purchasesUnpaid =
          db
            .prepare(
              `SELECT COALESCE(SUM(total - COALESCE(paid_amount, 0)), 0) as t
               FROM purchases WHERE supplier_id = ?`
            )
            .get(s.id)?.t || 0;
        const returnsGross =
          db
            .prepare('SELECT COALESCE(SUM(total), 0) as t FROM purchase_returns WHERE supplier_id = ?')
            .get(s.id)?.t || 0;
        const returnCredit = supplierReturnCredit(db, s.id);
        const payments =
          db
            .prepare('SELECT COALESCE(SUM(amount), 0) as t FROM supplier_payments WHERE supplier_id = ?')
            .get(s.id)?.t || 0;
        const opening = Number(s.opening_balance) || 0;
        const balance = calcSupplierPayableBalance(db, s.id);
        const aging = supplierAgingBuckets(db, s.id, todayKey);
        if (
          purchasesGross > 0 ||
          returnsGross > 0 ||
          payments > 0 ||
          opening > 0 ||
          Math.abs(balance) > 0.001
        ) {
          // Keep supplier credits (negative) visible when "with balance" is on
          if (withBalanceOnly && Math.abs(balance) <= 0.001) continue;
          rows.push({
            supplierId: s.id,
            supplierName: s.name,
            phone: s.phone || '',
            purchases: purchasesGross,
            purchasesUnpaid,
            returns: returnsGross,
            returnCredit,
            payments,
            openingBalance: opening,
            balance,
            overdue: aging.overdue,
            aging,
          });
        }
      }
      rows.sort((a, b) => b.balance - a.balance);
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/payables/ledger/:supplierId', attachUser, requirePage('payables'), (req, res) => {
    try {
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.supplierId);
      if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

      const purchases = db
        .prepare('SELECT * FROM purchases WHERE supplier_id = ? ORDER BY created_at')
        .all(supplier.id);
      const returns = db
        .prepare('SELECT * FROM purchase_returns WHERE supplier_id = ? ORDER BY created_at')
        .all(supplier.id);
      const payments = db
        .prepare('SELECT * FROM supplier_payments WHERE supplier_id = ? ORDER BY created_at')
        .all(supplier.id);

      const events = [];
      const opening = Number(supplier.opening_balance) || 0;
      if (opening > 0) {
        events.push({
          id: `open-${supplier.id}`,
          type: 'opening',
          ref: 'OPEN',
          description: 'Opening balance',
          debit: opening,
          credit: 0,
          createdAt: supplier.created_at || '1970-01-01',
        });
      }

      const allocByPurchase = allocationsByPurchaseId(db, supplier.id);
      for (const p of purchases) {
        const allocated = allocByPurchase.get(p.id) || 0;
        const billPaid = Math.max(0, (Number(p.paid_amount) || 0) - allocated);
        events.push({
          id: `pur-${p.id}`,
          type: 'purchase',
          ref: p.purchase_number,
          description: 'Purchase',
          debit: p.total || 0,
          credit: 0,
          createdAt: p.created_at,
        });
        if (billPaid > 0.001) {
          events.push({
            id: `purpay-${p.id}`,
            type: 'payment',
            ref: p.purchase_number,
            description: 'Paid with purchase',
            debit: 0,
            credit: billPaid,
            createdAt: p.created_at,
          });
        }
      }
      for (const r of returns) {
        const creditAmt = Number(r.total) || 0;
        events.push({
          id: `prt-${r.id}`,
          type: 'return',
          ref: r.return_number,
          description: 'Purchase return',
          debit: 0,
          credit: Math.round(creditAmt * 1000) / 1000,
          createdAt: r.created_at,
        });
      }
      for (const pay of payments) {
        events.push({
          id: `pay-${pay.id}`,
          type: 'payment',
          ref: pay.payment_number,
          description: `Payment (${pay.method || 'cash'})`,
          debit: 0,
          credit: pay.amount || 0,
          createdAt: pay.created_at,
          paymentId: pay.id,
        });
      }
      events.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      let running = 0;
      const entries = events.map((e) => {
        running += (e.debit || 0) - (e.credit || 0);
        return { ...e, balance: Math.round(running * 1000) / 1000 };
      });

      res.json({
        supplierId: supplier.id,
        supplierName: supplier.name,
        phone: supplier.phone || '',
        openingBalance: opening,
        balance: calcSupplierPayableBalance(db, supplier.id),
        entries,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/payables/payments', attachUser, requirePage('payables'), (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM supplier_payments ORDER BY created_at DESC LIMIT 500').all();
      res.json(rows.map(mapSupplierPayment));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/payables/payments', attachUser, requireAction('payables.pay'), (req, res) => {
    try {
      const dayCloseError = blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });

      const { supplierId, amount, method, notes } = req.body;
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId);
      if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
      const amt = Number(amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const payMethod = normalizeSupplierPayMethod(method);
      const id = uuidv4();
      const paymentNumber = nextNumber('supplier_payments', 'SPY');

      let allocations = [];
      const tx = db.transaction(() => {
        // Re-check balance inside TX to avoid concurrent overpay
        const balance = calcSupplierPayableBalance(db, supplierId);
        if (!(balance > 0.001)) {
          throw new Error('No outstanding payable balance');
        }
        if (amt > balance + 0.001) {
          throw new Error(`Amount exceeds payable balance (${balance})`);
        }
        allocations = allocateSupplierPaymentToPurchases(db, supplier.id, amt);
        db.prepare(
          `INSERT INTO supplier_payments (
            id, payment_number, supplier_id, supplier_name, amount, method, notes, allocations
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          paymentNumber,
          supplier.id,
          supplier.name,
          amt,
          payMethod,
          notes || null,
          JSON.stringify(allocations)
        );
      });
      tx();

      writeAudit(db, req, {
        action: 'create',
        entity: 'supplier_payment',
        entityId: id,
        summary: `Supplier payment ${paymentNumber} to ${supplier.name}: ${amt} (${payMethod})`,
        meta: { amount: amt, method: payMethod, allocations },
      });
      res.status(201).json(mapSupplierPayment(db.prepare('SELECT * FROM supplier_payments WHERE id = ?').get(id)));
    } catch (error) {
      const msg = String(error.message || '');
      const status =
        msg.includes('exceeds') || msg.includes('No outstanding') || msg.includes('greater than')
          ? 400
          : 500;
      res.status(status).json({ error: error.message });
    }
  });

  app.delete(
    '/api/payables/payments/:id',
    attachUser,
    requireAction('payables.deletePayment'),
    (req, res) => {
      try {
        const row = db.prepare('SELECT * FROM supplier_payments WHERE id = ?').get(req.params.id);
        if (!row) return res.status(404).json({ error: 'Payment not found' });
        const dayCloseError = blockIfDateClosed(toDateKeyInTz(row.created_at, readShopTimezone(db)), req);
        if (dayCloseError) return res.status(400).json({ error: dayCloseError });

        const tx = db.transaction(() => {
          reverseSupplierPaymentAllocations(db, row.allocations);
          db.prepare('DELETE FROM supplier_payments WHERE id = ?').run(req.params.id);
        });
        tx();

        writeAudit(db, req, {
          action: 'delete',
          entity: 'supplier_payment',
          entityId: req.params.id,
          summary: `Deleted supplier payment ${row.payment_number}: ${row.amount} (${row.method || 'cash'})`,
          meta: { amount: row.amount, method: row.method },
        });
        res.json({ message: 'Supplier payment deleted' });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  // ---------- Stock adjustments ----------
  function productStockSnapshot(productId) {
    const p = db.prepare('SELECT id, stock, loose_qty FROM products WHERE id = ?').get(productId);
    if (!p) return null;
    return { id: p.id, stock: p.stock || 0, looseQty: Number(p.loose_qty) || 0 };
  }

  function assertWholeNumber(n, label) {
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      throw new Error(`${label} must be a whole number`);
    }
  }

  function restorePackStripsToBatch(productId, batchId, stripQty, pack, product) {
    const tabs = Math.abs(stripQty) * pack;
    if (batchId) {
      restoreTabletsToBatch(db, batchId, tabs, pack);
      syncProductFromBatches(db, productId);
      return;
    }
    const targetId = getFefoHeadBatch(db, productId)?.id || null;
    if (targetId) {
      restoreTabletsToBatch(db, targetId, tabs, pack);
      syncProductFromBatches(db, productId);
    } else {
      restoreTabletsToProduct(db, productId, tabs, pack);
    }
  }

  function deductPackStripsFromBatch(productId, batchId, stripQty, pack) {
    const tabs = Math.abs(stripQty) * pack;
    if (batchId) {
      deductTabletsFromBatch(db, batchId, tabs, pack);
    } else {
      deductTabletsFefo(db, productId, tabs, pack);
    }
    syncProductFromBatches(db, productId);
  }

  function createStockAdjustmentRecord(body) {
    const {
      productId,
      quantityDelta,
      looseQtyDelta,
      reason: rawReason,
      notes,
      batchId: rawBatchId,
      fromDisposal,
      allowUndirectedDeduct,
      expiryDate: newStockExpiryDate,
      batchNo: newStockBatchNo,
    } = body || {};

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    if (!product) throw new Error('Product not found');

    const stripDelta = Number(quantityDelta) || 0;
    const looseDelta = Number(looseQtyDelta) || 0;
    if ((!stripDelta && !looseDelta) || Number.isNaN(stripDelta) || Number.isNaN(looseDelta)) {
      throw new Error('Enter strips and/or tablets delta (+/−)');
    }
    assertWholeNumber(stripDelta, 'Strips');
    assertWholeNumber(looseDelta, 'Tablets');

    const reason = String(rawReason || 'adjustment').trim() || 'adjustment';
    if (!STOCK_ADJUST_REASONS.has(reason)) {
      throw new Error('Invalid adjustment reason');
    }
    if (reason === 'expired' && !fromDisposal) {
      throw new Error('Use Expired Disposal panel for expired stock');
    }

    const pack = resolveUnitsPerPack(product) || 0;
    const useLoose = pack > 1;
    const effectiveLoose = useLoose ? looseDelta : 0;
    if (!useLoose && looseDelta) {
      throw new Error('This item does not use loose tablet stock');
    }

    if (useLoose) {
      const nowTabs = productTabletsAvailable(product, pack);
      const deltaTabs = stripDelta * pack + effectiveLoose;
      if (nowTabs + deltaTabs < 0) {
        throw new Error('Stock cannot go below zero');
      }
    } else {
      const nextStock = (product.stock || 0) + stripDelta;
      if (nextStock < 0) throw new Error('Stock cannot go below zero');
    }

    const batchMode = isBatchInventoryEnabled(db);
    const batchId = rawBatchId ? String(rawBatchId) : null;
    if (batchId) {
      const batch = db
        .prepare('SELECT * FROM product_batches WHERE id = ? AND product_id = ?')
        .get(batchId, product.id);
      if (!batch) throw new Error('Batch not found for this product');
    }
    if (
      batchMode &&
      (stripDelta < 0 || effectiveLoose < 0) &&
      !allowUndirectedDeduct &&
      !batchId
    ) {
      const hasBatches = db
        .prepare(
          `SELECT 1 FROM product_batches
           WHERE product_id = ? AND (quantity > 0 OR COALESCE(loose_qty, 0) > 0) LIMIT 1`
        )
        .get(product.id);
      if (hasBatches) {
        throw new Error('Select batch to deduct from');
      }
    }

    const id = uuidv4();
    const adjustmentNumber = nextNumber('stock_adjustments', 'ADJ');
    let storedNotes = typeof notes === 'string' && notes.trim() ? notes.trim() : null;
    if (batchId) {
      storedNotes = storedNotes ? `${storedNotes} [batch:${batchId}]` : `[batch:${batchId}]`;
    }

    let batchMeta = {
      batchId: batchId || null,
      batchNo: null,
      expiryDate: null,
      unitCost: Number(product.cost_price) || 0,
      lossValue: 0,
    };
    if (batchId) {
      const batch = db
        .prepare('SELECT * FROM product_batches WHERE id = ? AND product_id = ?')
        .get(batchId, product.id);
      batchMeta = {
        batchId,
        batchNo: batch.batch_no || null,
        expiryDate: batch.expiry_date || null,
        unitCost: Number(batch.cost_price) || Number(product.cost_price) || 0,
        lossValue: 0,
      };
    }

    if (stripDelta < 0 || effectiveLoose < 0) {
      const unitCost = batchMeta.unitCost || Number(product.cost_price) || 0;
      batchMeta.unitCost = unitCost;
      const stripLoss = stripDelta < 0 ? Math.abs(stripDelta) * unitCost : 0;
      const tabCost = useLoose && pack > 1 ? unitCost / pack : unitCost;
      const looseLoss = effectiveLoose < 0 ? Math.abs(effectiveLoose) * tabCost : 0;
      batchMeta.lossValue = stripLoss + looseLoss;
    }

    const adjBatchNo =
      reason === 'expired'
        ? 'EXP-DIS'
        : String(product.batch_no || '').trim() &&
            !/^(ADJ|EXP-DIS|RTN)$/i.test(String(product.batch_no).trim())
          ? product.batch_no
          : '';

    db.prepare(
      `INSERT INTO stock_adjustments (
        id, adjustment_number, product_id, product_name, quantity_delta, loose_qty_delta, reason, notes,
        batch_id, batch_no, expiry_date, unit_cost, loss_value
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      adjustmentNumber,
      product.id,
      product.name,
      stripDelta,
      effectiveLoose,
      reason,
      storedNotes,
      batchMeta.batchId,
      batchMeta.batchNo,
      batchMeta.expiryDate,
      batchMeta.unitCost,
      batchMeta.lossValue
    );

    if (batchMode) {
      if (stripDelta > 0) {
        if (batchId && !allowUndirectedDeduct) {
          db.prepare(
            `UPDATE product_batches SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`
          ).run(stripDelta, batchId);
          syncProductFromBatches(db, product.id);
        } else {
          // Count surplus / untargeted add: new batch — never inflate FEFO head.
          // Always require an explicit expiry — do not inherit product.expiry_date
          // (stale master expiry would create a misleading batch).
          const explicitExp =
            typeof newStockExpiryDate === 'string' && newStockExpiryDate.trim()
              ? newStockExpiryDate.trim()
              : '';
          if (!explicitExp) {
            throw new Error(`Expiry date required to add stock for ${product.name}`);
          }
          const exp = explicitExp;
          if (isMissingExpiry(exp)) {
            throw new Error(`Expiry date required to add stock for ${product.name}`);
          }
          const newBatchId = addBatchStock(db, {
            productId: product.id,
            batchNo: (typeof newStockBatchNo === 'string' && newStockBatchNo.trim()) || adjBatchNo || product.batch_no || '',
            expiryDate: exp,
            quantity: stripDelta,
            costPrice: product.cost_price,
          });
          if (newBatchId) {
            batchMeta.batchId = newBatchId;
            batchMeta.batchNo = adjBatchNo || product.batch_no || '';
            batchMeta.expiryDate = exp;
            db.prepare(
              `UPDATE stock_adjustments SET batch_id = ?, batch_no = ?, expiry_date = ? WHERE id = ?`
            ).run(newBatchId, batchMeta.batchNo, exp, id);
          }
        }
      } else if (stripDelta < 0) {
        if (useLoose) {
          deductPackStripsFromBatch(product.id, batchId, stripDelta, pack);
        } else if (batchId) {
          const taken = reduceBatchStock(db, batchId, Math.abs(stripDelta));
          if (taken !== Math.abs(stripDelta)) {
            throw new Error(
              `Insufficient batch qty (available ${taken}, need ${Math.abs(stripDelta)})`
            );
          }
        } else {
          applyStockDeltaBatchMode(db, product.id, stripDelta, {
            costPrice: product.cost_price,
            batchNo: adjBatchNo,
            expiryDate: product.expiry_date,
            preferExpiredFirst: Boolean(allowUndirectedDeduct),
          });
        }
      }

      if (effectiveLoose !== 0 && useLoose) {
        if (effectiveLoose > 0) {
          if (batchId && !allowUndirectedDeduct) {
            restoreTabletsToBatch(db, batchId, effectiveLoose, pack);
            syncProductFromBatches(db, product.id);
          } else {
            // Loose surplus without targeted batch — require explicit expiry (same as strip path).
            const explicitExp =
              typeof newStockExpiryDate === 'string' && newStockExpiryDate.trim()
                ? newStockExpiryDate.trim()
                : '';
            if (!explicitExp) {
              throw new Error(`Expiry date required to add stock for ${product.name}`);
            }
            const exp = explicitExp;
            if (isMissingExpiry(exp)) {
              throw new Error(`Expiry date required to add stock for ${product.name}`);
            }
            const newBatchId = addBatchStock(db, {
              productId: product.id,
              batchNo: (typeof newStockBatchNo === 'string' && newStockBatchNo.trim()) || adjBatchNo || product.batch_no || '',
              expiryDate: exp,
              quantity: 0,
              looseQty: effectiveLoose,
              costPrice: product.cost_price,
            });
            if (newBatchId) {
              batchMeta.batchId = newBatchId;
              batchMeta.batchNo = adjBatchNo || product.batch_no || '';
              batchMeta.expiryDate = exp;
              db.prepare(
                `UPDATE stock_adjustments SET batch_id = ?, batch_no = ?, expiry_date = ? WHERE id = ?`
              ).run(newBatchId, batchMeta.batchNo, exp, id);
            }
          }
        } else {
          const need = Math.abs(effectiveLoose);
          if (batchId) {
            deductTabletsFromBatch(db, batchId, need, pack);
          } else {
            deductTabletsFefo(db, product.id, need, pack);
          }
          syncProductFromBatches(db, product.id);
        }
      }

      consolidateSyntheticBatches(db, product.id);
    } else if (useLoose) {
      if (stripDelta !== 0) {
        const nextStock = (product.stock || 0) + stripDelta;
        if (nextStock < 0) throw new Error('Stock cannot go below zero');
        db.prepare(`UPDATE products SET stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
          nextStock,
          product.id
        );
      }
      if (effectiveLoose > 0) {
        restoreTabletsToProduct(db, product.id, effectiveLoose, pack);
      } else if (effectiveLoose < 0) {
        const fresh = db.prepare('SELECT * FROM products WHERE id = ?').get(product.id);
        deductTabletsFromProduct(db, fresh, Math.abs(effectiveLoose), pack);
      }
    } else {
      const nextStock = (product.stock || 0) + stripDelta;
      if (nextStock < 0) throw new Error('Stock cannot go below zero');
      db.prepare(`UPDATE products SET stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
        nextStock,
        product.id
      );
    }

    const row = db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(id);
    return {
      adjustment: mapStockAdjustment(row),
      product: productStockSnapshot(product.id),
      summaryParts: {
        stripDelta,
        effectiveLoose,
        reason,
        batchMeta,
        productName: product.name,
        adjustmentNumber,
        id,
      },
    };
  }

  function reverseStockAdjustmentRow(row) {
    const delta = Number(row.quantity_delta) || 0;
    const looseDelta = Number(row.loose_qty_delta) || 0;
    const batchNote = String(row.notes || '').match(/\[batch:([^\]]+)\]/);
    const batchId = row.batch_id || (batchNote ? batchNote[1] : null);
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(row.product_id);
    if (!product) throw new Error('Product not found');
    const pack = resolveUnitsPerPack(product) || 0;
    const useLoose = pack > 1;

    if (isBatchInventoryEnabled(db)) {
      if (delta !== 0) {
        if (useLoose) {
          if (delta < 0) {
            restorePackStripsToBatch(row.product_id, batchId, delta, pack, product);
          } else {
            deductPackStripsFromBatch(row.product_id, batchId, delta, pack);
          }
        } else if (batchId && delta < 0) {
          db.prepare(
            `UPDATE product_batches SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`
          ).run(Math.abs(delta), batchId);
          syncProductFromBatches(db, row.product_id);
        } else if (batchId && delta > 0) {
          const taken = reduceBatchStock(db, batchId, delta);
          if (taken !== delta) {
            throw new Error(`Insufficient batch qty to reverse (available ${taken}, need ${delta})`);
          }
        } else {
          applyStockDeltaBatchMode(db, row.product_id, -delta, {
            batchNo: product.batch_no || '',
            expiryDate: product.expiry_date || null,
            costPrice: product.cost_price || 0,
          });
        }
      }

      if (useLoose && looseDelta !== 0) {
        if (looseDelta > 0) {
          if (batchId) {
            deductTabletsFromBatch(db, batchId, looseDelta, pack);
          } else {
            deductTabletsFefo(db, row.product_id, looseDelta, pack);
          }
          syncProductFromBatches(db, row.product_id);
        } else {
          const tabs = Math.abs(looseDelta);
          let targetId = batchId || getFefoHeadBatch(db, row.product_id)?.id || null;
          if (!targetId) {
            addBatchStock(db, {
              productId: row.product_id,
              batchNo: product.batch_no || '',
              expiryDate: product.expiry_date || null,
              quantity: 0,
              looseQty: tabs,
              costPrice: product.cost_price || 0,
            });
          } else {
            restoreTabletsToBatch(db, targetId, tabs, pack);
            syncProductFromBatches(db, row.product_id);
          }
        }
      }

      consolidateSyntheticBatches(db, row.product_id);
    } else if (useLoose) {
      if (delta !== 0) {
        const stock = Number(product.stock) || 0;
        if (delta > 0 && stock + 0.001 < delta) {
          throw new Error(
            `Cannot reverse ${product.name}: stock short (need ${delta}, have ${stock})`
          );
        }
        db.prepare(
          `UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?`
        ).run(delta, row.product_id);
      }
      const fresh = db.prepare('SELECT * FROM products WHERE id = ?').get(row.product_id);
      if (looseDelta > 0) {
        const avail = productTabletsAvailable(fresh, pack);
        if (avail + 0.001 < looseDelta) {
          throw new Error(
            `Cannot reverse ${product.name}: tablets short (need ${looseDelta}, have ${avail})`
          );
        }
        deductTabletsFromProduct(db, fresh, looseDelta, pack);
      } else if (looseDelta < 0) {
        restoreTabletsToProduct(db, row.product_id, Math.abs(looseDelta), pack);
      }
    } else {
      const stock = Number(product.stock) || 0;
      if (delta > 0 && stock + 0.001 < delta) {
        throw new Error(
          `Cannot reverse ${product.name}: stock short (need ${delta}, have ${stock})`
        );
      }
      db.prepare(
        `UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?`
      ).run(delta, row.product_id);
    }

    db.prepare('DELETE FROM stock_adjustments WHERE id = ?').run(row.id);
    return productStockSnapshot(row.product_id);
  }

  app.get('/api/stock-adjustments', attachUser, requirePage('stockAdjust'), (req, res) => {
    try {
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

      let rows = db.prepare('SELECT * FROM stock_adjustments ORDER BY created_at DESC').all();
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

  app.post('/api/stock-adjustments', attachUser, requireAction('stockAdjust.create'), (req, res) => {
    try {
      const dayCloseError = blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      let result;
      const tx = db.transaction(() => {
        // Ignore client bypass flags — only bulk/disposal routes may set them
        const { allowUndirectedDeduct: _a, fromDisposal: _f, ...safe } = req.body || {};
        result = createStockAdjustmentRecord({
          ...safe,
          fromDisposal: false,
          allowUndirectedDeduct: false,
        });
      });
      tx();

      const { stripDelta, effectiveLoose, reason, batchMeta, productName, adjustmentNumber, id } =
        result.summaryParts;
      const parts = [];
      if (stripDelta) parts.push(`${stripDelta > 0 ? '+' : ''}${stripDelta} Str`);
      if (effectiveLoose) parts.push(`${effectiveLoose > 0 ? '+' : ''}${effectiveLoose} Tab`);
      writeAudit(db, req, {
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
        ...stripStockAdjustCost(result.adjustment, canViewCostPrice(req)),
        product: result.product,
      });
    } catch (error) {
      res.status(stockAdjustHttpStatus(error.message)).json({ error: error.message });
    }
  });

  app.post('/api/stock-adjustments/bulk', attachUser, requireAction('stockAdjust.create'), (req, res) => {
    try {
      const dayCloseError = blockIfTodayClosed(req);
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
      const tx = db.transaction(() => {
        for (const item of items) {
          const result = createStockAdjustmentRecord({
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
          created.push(result.adjustment);
          if (result.product) products.push(result.product);
        }
      });
      tx();

      writeAudit(db, req, {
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
  app.post('/api/stock-adjustments/disposal', attachUser, requireAction('stockAdjust.create'), (req, res) => {
    try {
      const dayCloseError = blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      let result;
      const tx = db.transaction(() => {
        result = createStockAdjustmentRecord({
          productId: req.body?.productId,
          quantityDelta: req.body?.quantityDelta,
          looseQtyDelta: req.body?.looseQtyDelta,
          reason: 'expired',
          notes: req.body?.notes,
          batchId: req.body?.batchId,
          fromDisposal: true,
          allowUndirectedDeduct: false,
        });
      });
      tx();
      const { stripDelta, effectiveLoose, batchMeta, productName, adjustmentNumber, id } =
        result.summaryParts;
      const parts = [];
      if (stripDelta) parts.push(`${stripDelta} Str`);
      if (effectiveLoose) parts.push(`${effectiveLoose} Tab`);
      writeAudit(db, req, {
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
        ...stripStockAdjustCost(result.adjustment, canViewCostPrice(req)),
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
    (req, res) => {
      try {
        const row = db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(req.params.id);
        if (!row) return res.status(404).json({ error: 'Adjustment not found' });

        const dayCloseError = blockIfDateClosed(toDateKeyInTz(row.created_at, readShopTimezone(db)), req);
        if (dayCloseError) return res.status(400).json({ error: dayCloseError });

        let product;
        const tx = db.transaction(() => {
          product = reverseStockAdjustmentRow(row);
        });
        tx();

        writeAudit(db, req, {
          action: 'delete',
          entity: 'stock_adjustment',
          entityId: req.params.id,
          summary: `Deleted stock adjust ${row.adjustment_number}`,
        });
        res.json({ message: 'Adjustment deleted and stock reversed', product });
      } catch (error) {
        res.status(stockAdjustHttpStatus(error.message)).json({ error: error.message });
      }
    }
  );

  // ---------- Expenses ----------
  const EXPENSE_METHODS = new Set(['cash', 'card', 'bank']);
  const EXPENSE_CATEGORIES = new Set([
    'rent',
    'utilities',
    'salary',
    'transport',
    'misc',
    'other',
  ]);

  function normalizeExpenseMethod(raw) {
    const m = String(raw || 'cash')
      .trim()
      .toLowerCase();
    return EXPENSE_METHODS.has(m) ? m : 'cash';
  }

  function normalizeExpenseCategory(raw) {
    const c = String(raw || 'misc')
      .trim()
      .toLowerCase();
    return EXPENSE_CATEGORIES.has(c) ? c : 'misc';
  }

  function roundMoney2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  app.get('/api/expenses', attachUser, requirePage('expenses'), (req, res) => {
    try {
      const from = String(req.query.from || '').trim() || null;
      const to = String(req.query.to || '').trim() || null;
      const category = String(req.query.category || '').trim().toLowerCase() || null;
      const method = String(req.query.method || '').trim().toLowerCase() || null;
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      const where = [];
      const params = [];
      if (from) {
        where.push(`expense_date >= ?`);
        params.push(from);
      }
      if (to) {
        where.push(`expense_date <= ?`);
        params.push(to);
      }
      if (category && category !== 'all') {
        where.push(`lower(category) = ?`);
        params.push(category);
      }
      if (method && method !== 'all') {
        where.push(`lower(IFNULL(method, 'cash')) = ?`);
        params.push(method);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const orderSql = 'ORDER BY expense_date DESC, created_at DESC';

      const allRows = db.prepare(`SELECT * FROM expenses ${whereSql} ${orderSql}`).all(...params);
      const mappedAll = allRows.map(mapExpense);
      const byMethod = { cash: 0, card: 0, bank: 0, other: 0 };
      const byCategory = {};
      let totalAmt = 0;
      for (const r of mappedAll) {
        const amt = Number(r.amount) || 0;
        totalAmt += amt;
        const m = String(r.method || 'cash').toLowerCase();
        if (m === 'cash' || m === 'card' || m === 'bank') byMethod[m] += amt;
        else byMethod.other += amt;
        const cat = r.category || 'misc';
        byCategory[cat] = (byCategory[cat] || 0) + amt;
      }
      const totals = {
        count: mappedAll.length,
        total: roundMoney2(totalAmt),
        cashTotal: roundMoney2(byMethod.cash),
        cardTotal: roundMoney2(byMethod.card),
        bankTotal: roundMoney2(byMethod.bank),
        byMethod,
        byCategory: Object.entries(byCategory)
          .map(([category, amount]) => ({ category, amount: roundMoney2(amount) }))
          .sort((a, b) => b.amount - a.amount),
      };

      if (!paged) {
        return res.json({ from, to, rows: mappedAll, totals });
      }

      const pageLimit = limit || 50;
      const pageRows = mappedAll.slice(offset, offset + pageLimit);
      res.json({
        from,
        to,
        rows: pageRows,
        total: mappedAll.length,
        limit: pageLimit,
        offset,
        totals,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/expenses', attachUser, requireAction('expenses.create'), (req, res) => {
    try {
      const { category, description, amount, method, expenseDate, notes } = req.body;
      const amt = roundMoney2(amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const id = uuidv4();
      const expenseNumber = nextNumber('expenses', 'EXP');
      const date =
        typeof expenseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
          ? expenseDate
          : shopTodayKey(db);
      const dayCloseError = blockIfDateClosed(date, req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      const cat = normalizeExpenseCategory(category);
      const payMethod = normalizeExpenseMethod(method);
      db.prepare(
        `INSERT INTO expenses (
          id, expense_number, category, description, amount, method, expense_date, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        expenseNumber,
        cat,
        String(description || '').trim(),
        amt,
        payMethod,
        date,
        notes != null && String(notes).trim() ? String(notes).trim() : null
      );
      writeAudit(db, req, {
        action: 'create',
        entity: 'expense',
        entityId: id,
        summary: `Expense ${expenseNumber}: ${cat} ${amt}`,
      });
      res.status(201).json(mapExpense(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id)));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/expenses/:id', attachUser, requireAction('expenses.create'), (req, res) => {
    try {
      const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Expense not found' });
      const existingDateCloseError = blockIfDateClosed(existing.expense_date, req);
      if (existingDateCloseError) return res.status(400).json({ error: existingDateCloseError });
      const { category, description, amount, method, expenseDate, notes } = req.body;
      const amt = roundMoney2(amount != null ? amount : existing.amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const date =
        typeof expenseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
          ? expenseDate
          : existing.expense_date;
      const newDateCloseError = blockIfDateClosed(date, req);
      if (newDateCloseError) return res.status(400).json({ error: newDateCloseError });
      const cat =
        category != null ? normalizeExpenseCategory(category) : existing.category || 'misc';
      const payMethod =
        method != null ? normalizeExpenseMethod(method) : normalizeExpenseMethod(existing.method);
      const desc =
        description != null ? String(description).trim() : existing.description || '';
      const noteVal =
        notes !== undefined
          ? notes != null && String(notes).trim()
            ? String(notes).trim()
            : null
          : existing.notes;
      db.prepare(
        `UPDATE expenses SET category = ?, description = ?, amount = ?, method = ?, expense_date = ?, notes = ?
         WHERE id = ?`
      ).run(cat, desc, amt, payMethod, date, noteVal, req.params.id);
      writeAudit(db, req, {
        action: 'update',
        entity: 'expense',
        entityId: req.params.id,
        summary: `Updated expense ${existing.expense_number}`,
      });
      res.json(mapExpense(db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id)));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/expenses/:id', attachUser, requireAction('expenses.delete'), (req, res) => {
    try {
      const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id);
      if (!row) return res.status(404).json({ error: 'Expense not found' });
      const dayCloseError = blockIfDateClosed(row.expense_date, req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      db.prepare('DELETE FROM expenses WHERE id = ?').run(req.params.id);
      writeAudit(db, req, {
        action: 'delete',
        entity: 'expense',
        entityId: req.params.id,
        summary: `Deleted expense ${row.expense_number}`,
      });
      res.json({ message: 'Expense deleted', expenseDate: row.expense_date });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // ---------- Quotations ----------
  app.get('/api/quotations', attachUser, requirePage('quotations'), (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      const where = [];
      const params = [];
      if (q) {
        where.push(
          `(quotation_number LIKE ? COLLATE NOCASE OR customer_name LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE OR IFNULL(status,'') LIKE ? COLLATE NOCASE)`
        );
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const orderSql = 'ORDER BY created_at DESC';

      if (!paged) {
        const rows = db
          .prepare(`SELECT * FROM quotations ${whereSql} ${orderSql} LIMIT 5000`)
          .all(...params);
        return res.json(rows.map((row) => mapQuotation(row, req.perms)));
      }

      const total =
        Number(db.prepare(`SELECT COUNT(*) AS c FROM quotations ${whereSql}`).get(...params)?.c) || 0;
      const rows = db
        .prepare(`SELECT * FROM quotations ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
        .all(...params, limit || 50, offset);
      res.json({
        items: rows.map((row) => mapQuotation(row, req.perms)),
        total,
        limit: limit || 50,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/quotations/:id', attachUser, requirePage('quotations'), (req, res) => {
    try {
      const row = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
      if (!row) return res.status(404).json({ error: 'Quotation not found' });
      res.json(mapQuotation(row, req.perms));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/quotations', attachUser, requireAction('quotations.create'), (req, res) => {
    try {
      const { customerId, customerName, items: rawItems, subtotal, discount, tax, total, notes } =
        req.body;
      const items = normalizeQuotationItems(rawItems, req);
      const sub = Number(subtotal) || items.reduce((s, i) => s + i.total, 0);
      let disc = Math.max(0, Number(discount) || 0);
      disc = Math.min(disc, Math.max(0, sub));
      if (disc > 0 && !canPerformAction(req.perms, 'discount.apply') && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Discount not allowed' });
      }
      let taxAmt;
      let tot;
      try {
        ({ taxAmt, tot } = assertQuotationTaxTotals({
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
      const quotationNumber = nextNumber('quotations', 'QTN');
      db.prepare(
        `INSERT INTO quotations (
          id, quotation_number, customer_id, customer_name, items, subtotal, discount, tax, total, notes, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`
      ).run(
        id,
        quotationNumber,
        customerId || null,
        customerName || 'Walk-in',
        JSON.stringify(items),
        sub,
        disc,
        taxAmt,
        tot,
        notes || null
      );
      writeAudit(db, req, {
        action: 'create',
        entity: 'quotation',
        entityId: id,
        summary: `Quotation ${quotationNumber}`,
      });
      res
        .status(201)
        .json(mapQuotation(db.prepare('SELECT * FROM quotations WHERE id = ?').get(id), req.perms));
    } catch (error) {
      res.status(quotationHttpStatus(error.message, error)).json({ error: error.message });
    }
  });

  app.put('/api/quotations/:id', attachUser, requireAction('quotations.edit'), (req, res) => {
    try {
      const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Quotation not found' });
      if (existing.status === 'converted') {
        return res.status(400).json({ error: 'Converted quotation cannot be edited' });
      }
      if (existing.status === 'cancelled') {
        return res.status(400).json({ error: 'Cancelled quotation cannot be edited' });
      }

      // Soft-cancel
      if (req.body?.status === 'cancelled') {
        db.prepare(
          `UPDATE quotations SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?`
        ).run(req.params.id);
        writeAudit(db, req, {
          action: 'update',
          entity: 'quotation',
          entityId: req.params.id,
          summary: `Cancelled quotation ${existing.quotation_number}`,
        });
        return res.json(
          mapQuotation(db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id), req.perms)
        );
      }

      const { customerId, customerName, items: rawItems, subtotal, discount, tax, total, notes } =
        req.body;
      const items =
        rawItems != null ? normalizeQuotationItems(rawItems, req) : JSON.parse(existing.items || '[]');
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
        ({ taxAmt, tot } = assertQuotationTaxTotals({
          sub,
          disc,
          clientTax: tax != null ? tax : existing.tax,
          clientTotal: total != null ? total : undefined,
        }));
      } catch (err) {
        return res.status(err.statusCode || 400).json({ error: err.message });
      }

      db.prepare(
        `UPDATE quotations SET
          customer_id = ?, customer_name = ?, items = ?, subtotal = ?, discount = ?, tax = ?, total = ?,
          notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        customerId !== undefined ? customerId || null : existing.customer_id,
        customerName || existing.customer_name,
        JSON.stringify(items),
        sub,
        disc,
        taxAmt,
        tot,
        notes !== undefined ? notes || null : existing.notes,
        req.params.id
      );
      writeAudit(db, req, {
        action: 'update',
        entity: 'quotation',
        entityId: req.params.id,
        summary: `Updated quotation ${existing.quotation_number}`,
      });
      res.json(
        mapQuotation(db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id), req.perms)
      );
    } catch (error) {
      res.status(quotationHttpStatus(error.message, error)).json({ error: error.message });
    }
  });

  app.delete('/api/quotations/:id', attachUser, requireAction('quotations.delete'), (req, res) => {
    try {
      const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Quotation not found' });
      if (existing.status === 'converted') {
        return res.status(400).json({
          error: 'Converted quotation cannot be deleted — keep for audit trail',
        });
      }
      db.prepare('DELETE FROM quotations WHERE id = ?').run(req.params.id);
      writeAudit(db, req, {
        action: 'delete',
        entity: 'quotation',
        entityId: req.params.id,
        summary: `Deleted quotation ${existing.quotation_number}`,
      });
      res.json({ message: 'Quotation deleted' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post(
    '/api/quotations/:id/convert',
    attachUser,
    requireAction('quotations.convert'),
    (req, res) => {
      try {
        const dayCloseError = blockIfTodayClosed(req);
        if (dayCloseError) return res.status(400).json({ error: dayCloseError });

        const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
        if (!q) return res.status(404).json({ error: 'Quotation not found' });
        if (q.status === 'converted') {
          return res.status(400).json({ error: 'Already converted' });
        }
        if (q.status === 'cancelled') {
          return res.status(400).json({ error: 'Cancelled quotation cannot be converted' });
        }
        let items = [];
        try {
          items = JSON.parse(q.items || '[]');
        } catch {
          items = [];
        }
        if (!items.length) return res.status(400).json({ error: 'Quotation has no items' });

        // Re-check catalog prices on convert (same gate as invoice create)
        for (const raw of items) {
          const product = db.prepare('SELECT * FROM products WHERE id = ?').get(raw.productId);
          if (!product) {
            return res.status(400).json({ error: `Item not found: ${raw.productName || raw.productId}` });
          }
          assertQuotationCatalogPrice(product, raw, req);
        }

        const paymentMethod = String(req.body?.paymentMethod || 'cash').toLowerCase();
        const allowedPay = new Set([
          'cash',
          'card',
          'credit',
          'bank',
          'cheque',
          'jazzcash',
          'easypaisa',
          'mixed',
        ]);
        if (!allowedPay.has(paymentMethod)) {
          return res.status(400).json({ error: 'Invalid payment method' });
        }
        if (paymentMethod === 'credit' && !q.customer_id) {
          return res.status(400).json({ error: 'Credit convert needs a customer on the quote' });
        }

        // Honor quoted totals so convert matches what customer was shown
        const discount = Math.min(
          Math.max(0, Number(q.discount) || 0),
          Math.max(
            0,
            Number(q.subtotal) ||
              items.reduce(
                (s, i) => s + (Number(i.total) || Number(i.sellingPrice) * Number(i.quantity) || 0),
                0
              )
          )
        );
        const subtotal =
          Number(q.subtotal) ||
          items.reduce((s, i) => s + (Number(i.total) || Number(i.sellingPrice) * Number(i.quantity) || 0), 0);
        // Always recompute tax from shop Settings (never trust stored quote tax/total).
        const { taxAmt: tax, tot: total } = assertQuotationTaxTotals({
          sub: subtotal,
          disc: discount,
          clientTax: undefined,
          clientTotal: undefined,
        });

        let cashAmount = Math.max(0, Number(req.body?.cashAmount) || 0);
        let cardAmount = Math.max(0, Number(req.body?.cardAmount) || 0);
        let creditAmount = Math.max(0, Number(req.body?.creditAmount) || 0);
        let bankAmount = Math.max(0, Number(req.body?.bankAmount) || 0);
        let chequeAmount = Math.max(0, Number(req.body?.chequeAmount) || 0);
        let jazzcashAmount = Math.max(0, Number(req.body?.jazzcashAmount) || 0);
        let easypaisaAmount = Math.max(0, Number(req.body?.easypaisaAmount) || 0);

        if (
          cashAmount +
            cardAmount +
            creditAmount +
            bankAmount +
            chequeAmount +
            jazzcashAmount +
            easypaisaAmount <=
          0
        ) {
          if (paymentMethod === 'card') cardAmount = total;
          else if (paymentMethod === 'credit') creditAmount = total;
          else if (paymentMethod === 'bank') bankAmount = total;
          else if (paymentMethod === 'cheque') chequeAmount = total;
          else if (paymentMethod === 'jazzcash') jazzcashAmount = total;
          else if (paymentMethod === 'easypaisa') easypaisaAmount = total;
          else if (paymentMethod === 'mixed') {
            return res.status(400).json({
              error: 'Mixed payment requires cash/card/credit (etc.) amounts that sum to the bill total',
            });
          } else cashAmount = total;
        }

        const allocated =
          cashAmount +
          cardAmount +
          creditAmount +
          bankAmount +
          chequeAmount +
          jazzcashAmount +
          easypaisaAmount;
        if (paymentMethod === 'cash') {
          if (cashAmount + 0.001 < total) {
            return res.status(400).json({ error: 'Cash received is less than bill total' });
          }
        } else if (Math.abs(allocated - total) > 0.02) {
          return res.status(400).json({
            error: `Payment split (${allocated.toFixed(2)}) must equal bill total (${total.toFixed(2)})`,
          });
        }

        if ((paymentMethod === 'credit' || creditAmount > 0) && !q.customer_id) {
          return res.status(400).json({ error: 'Credit convert needs a customer on the quote' });
        }

        const invoiceId = uuidv4();
        let invoiceNumber = '';

        const tx = db.transaction(() => {
          const fresh = db.prepare('SELECT status FROM quotations WHERE id = ?').get(q.id);
          if (!fresh || fresh.status !== 'open') {
            throw new Error('Quotation already converted or not open');
          }

          invoiceNumber = nextPrefixedNumber(db, 'invoices', 'invoice_number', 'INV');

          const batchMode = isBatchInventoryEnabled(db);
          const storedItems = [];
          let profit = 0;

          for (const raw of items) {
            const product = db.prepare('SELECT * FROM products WHERE id = ?').get(raw.productId);
            if (!product) throw new Error(`Item not found: ${raw.productName}`);
            const pack = resolveUnitsPerPack(product) || Number(raw.unitsPerPack) || 0;
            const saleUnit = pickSaleUnit(raw, product);
            const qty = Number(raw.quantity) || 0;
            const sell = Number(raw.sellingPrice) || 0;
            const lineTotal = Number(raw.total) || sell * qty;
            const need = pack > 1 ? saleQtyToTablets(qty, saleUnit, pack) : qty;
            const available =
              pack > 1 ? productTabletsAvailable(product, pack) : Number(product.stock) || 0;
            if (available < need) {
              throw new Error(`Insufficient stock for ${product.name}`);
            }

            // Never trust client/quote cost for non-batch — always products.cost_price (+ pack/loose)
            const stripCost = Number(product.cost_price) || 0;
            let unitCost = pack > 1 && saleUnit === 'loose' ? stripCost / pack : stripCost;
            let lineCogs = unitCost * qty;
            let batchAllocations;

            if (batchMode) {
              const check = validateFefoSaleItem(db, raw.productId, product.name);
              if (!check.ok) throw new Error(check.error);
              if (pack > 1) {
                const allocations = deductTabletsFefo(db, raw.productId, need, pack);
                syncProductFromBatches(db, raw.productId);
                // batch.cost_price is strip cost; allocations.qty is tablets
                lineCogs = allocations.reduce(
                  (sum, a) => sum + (a.qty / pack) * (Number(a.costPrice) || 0),
                  0
                );
                unitCost = qty > 0 ? lineCogs / qty : unitCost;
                batchAllocations = allocations;
              } else {
                const allocations = deductFefo(db, raw.productId, qty);
                lineCogs = allocations.reduce(
                  (sum, a) => sum + a.qty * (Number(a.costPrice) || 0),
                  0
                );
                unitCost = qty > 0 ? lineCogs / qty : unitCost;
                batchAllocations = allocations;
              }
            } else if (pack > 1) {
              deductTabletsFromProduct(db, product, need, pack);
            } else {
              const stockResult = db
                .prepare(
                  `UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ? AND stock >= ?`
                )
                .run(qty, raw.productId, qty);
              if (!stockResult.changes) {
                throw new Error(`Insufficient stock for ${product.name}`);
              }
            }

            profit += lineTotal - lineCogs;

            storedItems.push({
              productId: raw.productId,
              productName: raw.productName || product.name,
              lineId: raw.lineId || uuidv4(),
              quantity: qty,
              sellingPrice: sell,
              costPrice: Math.round(unitCost * 10000) / 10000,
              total: lineTotal,
              saleUnit,
              unitsPerPack: pack > 1 ? pack : undefined,
              ...(batchAllocations ? { batchAllocations } : {}),
            });
          }

          profit = Math.round((profit - discount) * 100) / 100;

          db.prepare(
            `INSERT INTO invoices (
              id, invoice_number, customer_id, customer_name, items, subtotal, discount, tax, total, profit,
              payment_method, cash_amount, card_amount, credit_amount,
              bank_amount, cheque_amount, jazzcash_amount, easypaisa_amount, notes, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            invoiceId,
            invoiceNumber,
            q.customer_id,
            q.customer_name,
            JSON.stringify(storedItems),
            subtotal,
            discount,
            tax,
            total,
            profit,
            paymentMethod,
            cashAmount,
            cardAmount,
            creditAmount,
            bankAmount,
            chequeAmount,
            jazzcashAmount,
            easypaisaAmount,
            q.notes || `From quotation ${q.quotation_number}`,
            req.user?.id || null
          );
          const claimed = db
            .prepare(
              `UPDATE quotations SET status = 'converted', converted_invoice_id = ?, updated_at = datetime('now')
               WHERE id = ? AND status = 'open'`
            )
            .run(invoiceId, q.id);
          if (claimed.changes !== 1) {
            throw new Error('Quotation already converted or not open');
          }
        });
        tx();

        const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
        writeAudit(db, req, {
          action: 'convert',
          entity: 'quotation',
          entityId: q.id,
          summary: `Converted quotation ${q.quotation_number} to ${invoiceNumber}`,
          meta: { invoiceId, paymentMethod },
        });
        let invoiceItems = [];
        try {
          invoiceItems = JSON.parse(invoice.items || '[]');
          if (!Array.isArray(invoiceItems)) invoiceItems = [];
        } catch {
          invoiceItems = [];
        }
        res.status(201).json({
          quotation: mapQuotation(
            db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id),
            req.perms
          ),
          invoice: stripInvoice(
            {
              id: invoice.id,
              invoiceNumber: invoice.invoice_number,
              customerId: invoice.customer_id || undefined,
              customerName: invoice.customer_name,
              items: invoiceItems,
              subtotal: invoice.subtotal,
              discount: invoice.discount,
              tax: invoice.tax ?? 0,
              total: invoice.total,
              profit: invoice.profit,
              paymentMethod: invoice.payment_method,
              cashAmount: invoice.cash_amount,
              cardAmount: invoice.card_amount,
              creditAmount: invoice.credit_amount,
              bankAmount: invoice.bank_amount ?? 0,
              chequeAmount: invoice.cheque_amount ?? 0,
              jazzcashAmount: invoice.jazzcash_amount ?? 0,
              easypaisaAmount: invoice.easypaisa_amount ?? 0,
              createdAt: invoice.created_at,
              notes: invoice.notes || undefined,
            },
            req.perms
          ),
        });
      } catch (error) {
        const status = error?.statusCode || (/Price override/i.test(error.message || '') ? 403 : 400);
        res.status(status).json({ error: error.message });
      }
    }
  );

  // ---------- Price list bulk update ----------
  app.put('/api/price-list', attachUser, requireAction('priceList.update'), (req, res) => {
    try {
      const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
      if (!updates.length) return res.status(400).json({ error: 'No price updates provided' });

      const canSetCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');

      const tx = db.transaction(() => {
        let changed = 0;
        for (const u of updates) {
          if (!u.productId) continue;
          const product = db.prepare('SELECT * FROM products WHERE id = ?').get(u.productId);
          if (!product) continue;

          let cost = product.cost_price;
          if (canSetCost && u.costPrice != null && u.costPrice !== '') {
            cost = Number(u.costPrice);
          }
          const sell =
            u.sellingPrice != null && u.sellingPrice !== ''
              ? Number(u.sellingPrice)
              : product.selling_price;
          const wholesale =
            u.wholesalePrice != null && u.wholesalePrice !== ''
              ? Number(u.wholesalePrice)
              : product.wholesale_price;

          if ([cost, sell, wholesale].some((n) => Number.isNaN(n))) {
            throw new Error('Invalid price value');
          }
          if (cost < 0 || sell < 0 || wholesale < 0) {
            throw new Error('Prices cannot be negative');
          }

          db.prepare(
            `UPDATE products SET cost_price = ?, selling_price = ?, wholesale_price = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(cost, sell, wholesale, u.productId);
          changed += 1;
        }
        return changed;
      });
      const changed = tx();
      writeAudit(db, req, {
        action: 'update',
        entity: 'price_list',
        entityId: null,
        summary: `Updated price list (${changed} item(s))`,
        meta: { changed },
      });
      res.json({ message: `Updated ${changed} item(s)`, changed });
    } catch (error) {
      const status = /negative|Invalid price/i.test(error.message || '') ? 400 : 500;
      res.status(status).json({ error: error.message });
    }
  });

  // ---------- Reports (computed) ----------
  app.get('/api/reports/stock-insights', attachUser, (req, res) => {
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
      res.json(computeStockInsights(db, { suggestionLimit: limit }));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/stock', attachUser, requirePage('stockReport'), (req, res) => {
    try {
      const filter = req.query.filter || 'all';
      const deadDays = Math.max(1, Math.min(3650, Number(req.query.deadDays) || 90));
      const defaultExpiryDays = getDefaultExpiryWarnDays(db);
      const expiryDays = Math.max(
        1,
        Math.min(3650, Number(req.query.expiryDays) || defaultExpiryDays)
      );
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      res.json(buildStockReport(db, { filter, deadDays, expiryDays, canViewCost }));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/expiry-loss', attachUser, requirePage('stockReport'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const productId = req.query.productId || null;
      const source = req.query.source || null;
      const tz = reportTz(req);
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      const report = buildExpiryLossReport(db, { from, to, productId, source, timeZone: tz });
      res.json(stripExpiryLossCostFields(report, canViewCost));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/stock-ledger', attachUser, requirePage('stockReport'), (req, res) => {
    try {
      const productId = req.query.productId;
      if (!productId) return res.status(400).json({ error: 'productId required' });
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!product) return res.status(404).json({ error: 'Product not found' });
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      const pack = resolveUnitsPerPack(product) || 0;
      const allMovements = [];

      const pushAdjQty = (delta, looseDelta) => {
        if (pack > 1) {
          return (Number(delta) || 0) + (Number(looseDelta) || 0) / pack;
        }
        return Number(delta) || 0;
      };

      // Load full history for this product so opening can be derived from on-hand
      // (movements after `to` are still excluded from the visible range below).
      const productNeedle = `"productId":"${String(productId)}"`;
      const loadDocsTouchingProduct = (table) => {
        return db
          .prepare(`SELECT * FROM ${table} WHERE instr(items, ?) > 0`)
          .all(productNeedle);
      };

      for (const p of loadDocsTouchingProduct('purchases')) {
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
      for (const r of loadDocsTouchingProduct('purchase_returns')) {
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
      for (const inv of loadDocsTouchingProduct('invoices')) {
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
      for (const r of loadDocsTouchingProduct('returns')) {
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
        for (const a of db
          .prepare(`SELECT * FROM stock_adjustments WHERE product_id = ?`)
          .all(productId)) {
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

  app.get('/api/reports/purchases', attachUser, requirePage('purchaseReport'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const supplierId = req.query.supplierId || null;
      const tz = reportTz(req);
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      const { clauses, params } = shopRangeWhereSql(from, to, tz, 'created_at');
      let whereParts = [...clauses];
      const queryParams = [...params];
      if (supplierId) {
        whereParts.push('supplier_id = ?');
        queryParams.push(supplierId);
      }
      const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';
      const purchases = db
        .prepare(`SELECT * FROM purchases ${whereSql} ORDER BY created_at DESC`)
        .all(...queryParams);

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
      const { clauses: prClauses, params: prParams } = shopRangeWhereSql(from, to, tz, 'created_at');
      let prWhere = [...prClauses];
      const prQueryParams = [...prParams];
      if (supplierId) {
        prWhere.push('supplier_id = ?');
        prQueryParams.push(supplierId);
      }
      const prWhereSql = prWhere.length ? `WHERE ${prWhere.join(' AND ')}` : '';
      const purchaseReturns = db
        .prepare(`SELECT * FROM purchase_returns ${prWhereSql}`)
        .all(...prQueryParams);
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

  app.get('/api/reports/purchase-returns', attachUser, requirePage('purchaseReport'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const supplierId = req.query.supplierId || null;
      const tz = reportTz(req);
      const canViewCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      const { clauses, params } = shopRangeWhereSql(from, to, tz, 'created_at');
      let whereParts = [...clauses];
      const queryParams = [...params];
      if (supplierId) {
        whereParts.push('supplier_id = ?');
        queryParams.push(supplierId);
      }
      const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';
      const rowsDb = db
        .prepare(`SELECT * FROM purchase_returns ${whereSql} ORDER BY created_at DESC`)
        .all(...queryParams);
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

  app.get('/api/reports/sale-returns', attachUser, requirePage('analytics', 'salePurchaseReport'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      const { clauses, params } = shopRangeWhereSql(from, to, tz, 'created_at');
      const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const rowsDb = db
        .prepare(`SELECT * FROM returns ${whereSql} ORDER BY created_at DESC`)
        .all(...params);
      const rows = rowsDb.map((r) => {
        const items = JSON.parse(r.items || '[]');
        const gross = saleReturnGross(db, r);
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

  app.get('/api/reports/sale-purchase', attachUser, requirePage('analytics', 'salePurchaseReport'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      const { clauses, params } = shopRangeWhereSql(from, to, tz, 'created_at');
      const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const invoices = db.prepare(`SELECT * FROM invoices ${whereSql}`).all(...params);
      const saleReturns = db.prepare(`SELECT * FROM returns ${whereSql}`).all(...params);
      const purchases = db.prepare(`SELECT * FROM purchases ${whereSql}`).all(...params);
      const purchaseReturns = db
        .prepare(`SELECT * FROM purchase_returns ${whereSql}`)
        .all(...params);

      const salesTotal = invoices.reduce((s, i) => s + (i.total || 0), 0);
      const discountsTotal = Math.round(
        invoices.reduce((s, i) => s + (Number(i.discount) || 0), 0) * 100
      ) / 100;
      const saleReturnsTotal = saleReturns.reduce((s, r) => s + saleReturnGross(db, r), 0);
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
        bump(toDateKeyInTz(r.created_at, tz), 'saleReturns', saleReturnGross(db, r));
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

  app.get('/api/reports/profit-loss', attachUser, requirePage('profitLoss'), (req, res) => {
    try {
      const showProfit = canPerformAction(req.perms, 'view.profit');
      const showCost = canPerformAction(req.perms, 'view.costPrice');
      const showExpiryLoss = showProfit || showCost;
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      // Push the date range into SQL so large historical tables aren't fully paged
      // into memory (with all their line-item JSON) just to filter most rows out.
      const { clauses: plClauses, params: plParams } = shopRangeWhereSql(from, to, tz, 'created_at');
      const plWhereSql = plClauses.length ? `WHERE ${plClauses.join(' AND ')}` : '';
      const invoices = db.prepare(`SELECT * FROM invoices ${plWhereSql}`).all(...plParams);
      const saleReturns = db.prepare(`SELECT * FROM returns ${plWhereSql}`).all(...plParams);
      const purchases = db.prepare(`SELECT * FROM purchases ${plWhereSql}`).all(...plParams);
      const purchaseReturns = db
        .prepare(`SELECT * FROM purchase_returns ${plWhereSql}`)
        .all(...plParams);
      const expenses = db.prepare('SELECT * FROM expenses').all().filter((e) => {
        const dayKey = e.expense_date
          ? String(e.expense_date).slice(0, 10)
          : toDateKeyInTz(e.created_at, tz);
        if (from && dayKey < from) return false;
        if (to && dayKey > to) return false;
        return true;
      });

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
      const expiryLoss = buildExpiryLossReport(db, { from, to, timeZone: tz });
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

  app.get('/api/reports/audit', attachUser, requirePage('auditReport'), (req, res) => {
    try {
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

      const { clauses, params } = shopRangeWhereSql(from, to, tz, 'created_at');
      let sql = 'SELECT * FROM audit_log WHERE 1=1';
      const queryParams = [...params];
      for (const c of clauses) sql += ` AND ${c}`;
      if (entity) {
        sql += ' AND entity = ?';
        queryParams.push(entity);
      }
      if (action) {
        sql += ' AND action = ?';
        queryParams.push(action);
      }
      if (userId) {
        sql += ' AND user_id = ?';
        queryParams.push(userId);
      }
      if (q) {
        sql += ` AND (
          lower(COALESCE(summary, '')) LIKE ? OR
          lower(COALESCE(user_name, '')) LIKE ? OR
          lower(COALESCE(entity_id, '')) LIKE ?
        )`;
        const like = `%${q}%`;
        queryParams.push(like, like, like);
      }

      const countSql = sql.replace('SELECT *', 'SELECT COUNT(*) AS c');
      const total = Number(db.prepare(countSql).get(...queryParams)?.c) || 0;

      sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
      queryParams.push(limit, offset);

      const rows = db.prepare(sql).all(...queryParams);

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

      res.json({
        from,
        to,
        rows: rows.map((r) => {
          let meta = null;
          try {
            meta = r.meta ? JSON.parse(r.meta) : null;
          } catch {
            meta = null;
          }
          return {
            id: r.id,
            createdAt: r.created_at,
            userId: r.user_id,
            userName: r.user_name || '',
            action: r.action,
            entity: r.entity,
            entityId: r.entity_id,
            summary: r.summary,
            meta: redactMeta(meta),
          };
        }),
        count: rows.length,
        total,
        limit,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/item-profit', attachUser, requirePage('itemProfit'), (req, res) => {
    try {
      const showProfit = canPerformAction(req.perms, 'view.profit');
      const from = req.query.from || null;
      const to = req.query.to || null;
      const tz = reportTz(req);
      const { clauses: ipClauses, params: ipParams } = shopRangeWhereSql(from, to, tz, 'created_at');
      const ipWhereSql = ipClauses.length ? `WHERE ${ipClauses.join(' AND ')}` : '';
      const invoices = db.prepare(`SELECT * FROM invoices ${ipWhereSql}`).all(...ipParams);
      const returns = db.prepare(`SELECT * FROM returns ${ipWhereSql}`).all(...ipParams);

      const products = db.prepare('SELECT * FROM products').all();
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
        const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(ret.invoice_id);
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

  app.get('/api/reports/analytics-summary', attachUser, requirePage('analytics', 'salePurchaseReport'), (req, res) => {
    try {
      const from = String(req.query.from || '').trim() || null;
      const to = String(req.query.to || '').trim() || null;
      const prevFrom = String(req.query.prevFrom || '').trim() || null;
      const prevTo = String(req.query.prevTo || '').trim() || null;
      const billLimit = Math.min(5000, Math.max(50, Number(req.query.billLimit) || 2000));
      const showProfit =
        canPerformAction(req.perms, 'view.profit') || req.user?.role === 'admin';
      const tz = reportTz(req);

      const loadInvoices = (f, t) => {
        const { clauses, params } = shopRangeWhereSql(f, t, tz, 'created_at');
        const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
        return db
          .prepare(`SELECT * FROM invoices ${whereSql} ORDER BY created_at DESC`)
          .all(...params);
      };

      const loadReturns = (f, t) => {
        const { clauses, params } = shopRangeWhereSql(f, t, tz, 'created_at');
        const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
        return db
          .prepare(`SELECT * FROM returns ${whereSql} ORDER BY created_at DESC`)
          .all(...params);
      };

      const parseItems = (row) => {
        try {
          return JSON.parse(row.items || '[]');
        } catch {
          return [];
        }
      };

      const analyticsProducts = db.prepare('SELECT * FROM products').all();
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
          totalRefunds += saleReturnGross(db, ret);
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

      const invoices = loadInvoices(from, to);
      const returns = loadReturns(from, to);
      const metrics = summarize(invoices, returns);

      let revenueChange = 0;
      if (prevFrom || prevTo) {
        const prevInv = loadInvoices(prevFrom, prevTo);
        const prevRet = loadReturns(prevFrom, prevTo);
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
        trendMap[key].revenue -= saleReturnGross(db, ret);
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
        const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(ret.invoice_id);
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

      const defaultReorder = getDefaultReorderLevel(db);
      const lowStock = db
        .prepare(
          `SELECT id, name, sku, stock, loose_qty AS looseQty, units_per_pack AS unitsPerPack,
                  reorder_level AS reorderLevel
           FROM products
           ORDER BY stock ASC, name ASC`
        )
        .all()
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

  app.get('/api/reports/aging', attachUser, (req, res) => {
    try {
      // Full aging report: agingReport page or credit (overdue chips / AR)
      if (!canAccessPage(req.perms, 'agingReport') && !canAccessPage(req.perms, 'credit')) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const shopTz = readShopTimezone(db);

      const report = buildCustomerAgingReport(db, {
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

  // silence unused
  void requireAdmin;
}
