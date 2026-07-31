/**
 * Abuzar-style modules: purchase returns, payables, stock adjust,
 * expenses, quotations, price list, and computed reports.
 */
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
  shopRangeUtcSql,
  shopRangeWhereSql,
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
import { collectChanges, withChangesMeta, changesSummarySuffix } from './auditDiff.js';
import { dayCloseMetaFromRow } from './dayCloseAudit.js';
import {
  expenseAuditMeta,
  quotationAuditMeta,
  paymentAuditMeta,
  productAuditMeta,
  invoiceAuditMeta,
} from './auditMeta.js';
import {
  resolveUnitsPerPack,
  productTabletsAvailable,
  saleQtyToTablets,
  pickSaleUnit,
} from './looseStock.js';
import { createSaleWithStock } from './saleCreate.js';
import { validateSaleItemExpiry } from './saleExpiry.js';
import { attemptManagerPin } from './managerPin.js';
import {
  parsePaymentAllocations,
  normalizeSupplierPayMethod,
  linePurchaseAmount,
  purchasePayStatus,
  createSupplierPayablesService,
} from './supplierPayables.js';
import { createSuppliersRepository } from './repositories/suppliersRepository.js';
import { createCommercialRepository } from './repositories/commercialRepository.js';
import { queryRaw } from './rawSql.js';
/** App-generated UTC SQL text timestamp (YYYY-MM-DD HH:MM:SS) for Prisma updates. */
function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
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

export function registerAbuzarRoutes(app, {
  attachUser,
  requireAdmin,
  requirePage,
  requireAction,
  canPerformAction,
  uuidv4,
  toDateKeyInTz: toDateKeyInTzInjected,
  customerCredit = null,
  suppliersRepository = null,
  supplierPayables = null,
  commercialRepository = null,
  reportingRepository = null,
  stockRepository = null,
  salesRepository = null,
  stockService = null,
  productsRepository = null,
  writeAudit = async () => {},
  getTemplateConfig = async () => ({}),
  getShopTimezone = () => 'Asia/Karachi',
  mapInvoice = async (row) => row,
}) {
  const toDateKeyInTz = toDateKeyInTzInjected || toDateKeyInTzFromDateKey;

  function reportTz(req) {
    return resolveReportTz(req.query?.tz, getShopTimezone());
  }

  async function isDayCloseEnforced() {
    return (await getTemplateConfig()).enableDayClose !== false;
  }

  async function isBusinessDateClosed(dateKey) {
    if (!dateKey || !(await isDayCloseEnforced())) return false;
    return !!(await salesRepository.getDayCloseByBusinessDate(dateKey));
  }

  async function blockIfDateClosed(dateKey, req) {
    if ((await isBusinessDateClosed(dateKey)) && req.user?.role !== 'admin') {
      return `Cannot save: ${dateKey} is a closed business day. Ask an admin to reopen Day Close first.`;
    }
    return null;
  }

  async function blockIfTodayClosed(req) {
    return blockIfDateClosed(shopTodayKey(getShopTimezone()), req);
  }

  function inRangeAt(at, from, to, tz) {
    return inShopDateRange(at, from, to, tz);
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

  function shopTaxFromTaxable(taxable, tpl) {
    const taxEnabled = Boolean(tpl?.taxEnabled);
    const taxRatePercent = Number(tpl?.taxRatePercent) || 0;
    if (!taxEnabled || !(taxRatePercent > 0)) return 0;
    return Math.round(((taxable * Math.min(100, Math.max(0, taxRatePercent))) / 100) * 100) / 100;
  }

  async function assertQuotationTaxTotals({ sub, disc, clientTax, clientTotal }) {
    const tpl = await getTemplateConfig();
    const taxable = Math.max(0, Math.round((sub - disc) * 100) / 100);
    const serverTax = shopTaxFromTaxable(taxable, tpl);
    const taxEnabled = Boolean(tpl.taxEnabled);
    const taxAmt = taxEnabled ? serverTax : 0;
    const expectedTotal = Math.round((taxable + taxAmt) * 100) / 100;

    if (clientTax !== undefined && clientTax !== null) {
      const sentTax = Math.max(0, Number(clientTax) || 0);
      if (!taxEnabled && sentTax > 0.02) {
        throw Object.assign(new Error('Tax is disabled in Settings — send tax as 0'), {
          statusCode: 400,
        });
      }
      if (taxEnabled && Math.abs(sentTax - serverTax) > 0.05) {
        const rate = Number(tpl.taxRatePercent) || 0;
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
  app.get('/api/purchase-returns', attachUser, requirePage('purchaseReturns'), async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';
      const cap = Math.min(5000, Math.max(1, Number(req.query.limit) || 2000));
      const { rows, total } = await commercialRepository.listPurchaseReturnsSearch({
        q,
        limit: paged ? limit || 50 : cap,
        offset,
        paged,
        cap,
      });
      if (!paged) {
        return res.json(rows.map((r) => mapPurchaseReturn(r, req.perms)));
      }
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

  app.post('/api/purchase-returns', attachUser, requireAction('purchaseReturns.create'), async (req, res) => {
    try {
      const dayCloseError = await blockIfTodayClosed(req);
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

      if (!commercialRepository || !productsRepository || !stockService) {
        return res.status(500).json({ error: 'Stock service unavailable' });
      }

      let purchaseNumber = req.body.purchaseNumber || null;
      let resolvedSupplierId = supplierId || null;
      let resolvedSupplierName = supplierName || 'Supplier';
      let purchaseRow = null;
      let purchaseItems = [];

      purchaseRow = await commercialRepository.getPurchase(purchaseId);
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
      const priorReturns = purchaseId
        ? await commercialRepository.listPurchaseReturnsForPurchase(purchaseId)
        : [];
      if (purchaseId) {
        for (const pr of priorReturns) {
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
        const product = await productsRepository.getById(item.productId);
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
        const priorDisc = priorReturns.reduce((sum, r) => sum + (Number(r.discount) || 0), 0);
        discount = prorateBillDiscount(
          purchaseRow.subtotal,
          purchaseRow.discount,
          subtotal,
          priorDisc
        );
      }
      const total = Math.max(0, Math.round((subtotal - discount) * 1000) / 1000);

      const id = uuidv4();
      const batchMode = await stockService.isBatchInventoryEnabled();

      const { created, returnNumber } = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txCommercialRepository = createCommercialRepository(tx);

        // Re-check purchase return caps inside the TX (prevents concurrent over-return).
        if (purchaseId) {
          const freshPriors = await txCommercialRepository.listPurchaseReturnsForPurchase(purchaseId);
          const alreadyTx = new Map();
          for (const pr of freshPriors) {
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
                const alt = [...purchasedCaps.keys()].find(
                  (k) => k === productKey || k.startsWith(`${it.productId}|`)
                );
                if (alt) key = alt;
              }
              const prev = alreadyTx.get(key) || { qty: 0, loose: 0 };
              prev.qty += Number(it.quantity) || 0;
              prev.loose += Number(it.looseQty) || 0;
              alreadyTx.set(key, prev);
            }
          }
          for (const item of normalized) {
            const pack = Number(item.unitsPerPack) || 0;
            const qty = Number(item.quantity) || 0;
            const looseQty = Math.max(0, Number(item.looseQty) || 0);
            const batchKey = `${item.productId}|${item.batchId || ''}`;
            const productKey = `${item.productId}|`;
            const capKey = purchasedCaps.has(batchKey)
              ? batchKey
              : purchasedCaps.has(productKey)
                ? productKey
                : [...purchasedCaps.keys()].find(
                    (k) => k === productKey || k.startsWith(`${item.productId}|`)
                  );
            if (!capKey) {
              throw new Error(`${item.productName}: return exceeds purchased qty`);
            }
            const cap = purchasedCaps.get(capKey) || { qty: 0, loose: 0 };
            const used = alreadyTx.get(capKey) || { qty: 0, loose: 0 };
            const leftQty = Math.max(0, cap.qty - used.qty);
            const leftLoose = Math.max(0, cap.loose - used.loose);
            if (pack > 1) {
              const leftTabs = leftQty * pack + leftLoose;
              const needTabs = qty * pack + looseQty;
              if (needTabs > leftTabs + 0.001) {
                throw new Error(
                  `${item.productName}: return exceeds purchased (left ${leftQty} str + ${leftLoose} tab)`
                );
              }
            } else if (qty > leftQty + 0.001) {
              throw new Error(`${item.productName}: return exceeds purchased (left ${leftQty})`);
            }
            const cur = alreadyTx.get(capKey) || { qty: 0, loose: 0 };
            cur.qty += qty;
            cur.loose += looseQty;
            alreadyTx.set(capKey, cur);
          }
        }

        const returnNumber = await txCommercialRepository.nextPurchaseReturnNumber();
        const created = await txCommercialRepository.createPurchaseReturn({
          id,
          return_number: returnNumber,
          purchase_id: purchaseId || null,
          purchase_number: purchaseNumber,
          supplier_id: resolvedSupplierId,
          supplier_name: resolvedSupplierName,
          items: JSON.stringify(normalized),
          subtotal,
          discount,
          total,
          notes: notes || null,
        });

        // Refresh purchase status after return credit
        if (purchaseId && purchaseRow) {
          const paid = Number(purchaseRow.paid_amount) || 0;
          const billTotal = Number(purchaseRow.total) || 0;
          const retCredit = await txCommercialRepository.purchaseReturnCredit(purchaseId);
          const status = purchasePayStatus(paid, billTotal, retCredit);
          await txCommercialRepository.updatePurchaseStatus(purchaseId, status);
        }

        for (const item of normalized) {
          const qty = Number(item.quantity) || 0;
          const looseQty = Math.max(0, Number(item.looseQty) || 0);
          const product = await tx.products.findUnique({ where: { id: item.productId } });
          if (!product) throw new Error(`Item not found: ${item.productName || item.productId}`);
          const pack = resolveUnitsPerPack(product) || 0;
          const needTabs = pack > 1 ? qty * pack + looseQty : qty;
          const availTabs =
            pack > 1 ? productTabletsAvailable(product, pack) : Number(product.stock) || 0;
          if (availTabs < needTabs) {
            throw new Error(`Insufficient stock for ${product.name}`);
          }
          if (batchMode) {
            if (item.batchId) {
              const batch = await tx.product_batches.findFirst({
                where: { id: item.batchId, product_id: item.productId },
              });
              if (!batch) throw new Error(`Batch not found for ${product.name}`);
              if (pack > 1) {
                await ops.deductTabletsFromBatch(item.batchId, needTabs, pack);
                await ops.syncProductFromBatches(item.productId);
              } else {
                if ((Number(batch.quantity) || 0) < qty) {
                  throw new Error(
                    `Insufficient batch qty for ${product.name} (${batch.batch_no || 'batch'})`
                  );
                }
                await ops.deductFromBatch(item.batchId, qty);
              }
            } else if (pack > 1) {
              await ops.deductTabletsFefo(item.productId, needTabs, pack);
              await ops.syncProductFromBatches(item.productId);
            } else {
              await ops.deductFefo(item.productId, qty);
            }
          } else if (pack > 1) {
            await ops.deductTabletsFromProduct(product, needTabs, pack);
          } else {
            await tx.products.update({
              where: { id: item.productId },
              data: { stock: (Number(product.stock) || 0) - qty, updated_at: nowSqlText() },
            });
          }
        }

        return { created, returnNumber };
      });

      await writeAudit(req, {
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
      res.status(201).json(mapPurchaseReturn(created, req.perms));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete(
    '/api/purchase-returns/:id',
    attachUser,
    requireAction('purchaseReturns.delete'),
    async (req, res) => {
      try {
        if (!commercialRepository || !stockService) {
          return res.status(500).json({ error: 'Stock service unavailable' });
        }
        const row = await commercialRepository.getPurchaseReturn(req.params.id);
        if (!row) return res.status(404).json({ error: 'Purchase return not found' });
        const dayCloseError = await blockIfDateClosed(toDateKeyInTz(row.created_at, getShopTimezone()), req);
        if (dayCloseError) return res.status(400).json({ error: dayCloseError });
        const items = JSON.parse(row.items || '[]');
        const batchMode = await stockService.isBatchInventoryEnabled();

        await stockService.transaction(async (ops) => {
          const tx = ops.client;
          const txCommercialRepository = createCommercialRepository(tx);
          for (const item of items) {
            const qty = Number(item.quantity) || 0;
            const looseQty = Math.max(0, Number(item.looseQty) || 0);
            if ((qty <= 0 && looseQty <= 0) || !item.productId) continue;
            const product = await tx.products.findUnique({ where: { id: item.productId } });
            if (!product) {
              throw new Error(
                `Cannot reverse return: product missing (${item.productName || item.productId})`
              );
            }
            if (batchMode) {
              if (item.batchId) {
                const batch = await tx.product_batches.findUnique({ where: { id: item.batchId } });
                if (!batch) {
                  throw new Error(
                    `Cannot reverse return: batch missing for ${product.name} — recreate batch or adjust stock first`
                  );
                }
                const pack = resolveUnitsPerPack(product) || 0;
                if (pack > 1) {
                  await ops.restoreTabletsToBatch(item.batchId, qty * pack + looseQty, pack);
                  await ops.syncProductFromBatches(item.productId);
                } else {
                  await tx.product_batches.update({
                    where: { id: item.batchId },
                    data: { quantity: (Number(batch.quantity) || 0) + qty, updated_at: nowSqlText() },
                  });
                  await ops.syncProductFromBatches(item.productId);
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
                await ops.addBatchStock({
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
                await ops.restoreTabletsToProduct(item.productId, qty * pack + looseQty, pack);
              } else {
                await tx.products.update({
                  where: { id: item.productId },
                  data: { stock: (Number(product.stock) || 0) + qty, updated_at: nowSqlText() },
                });
              }
            }
          }
          await txCommercialRepository.deletePurchaseReturn(req.params.id);
          if (row.purchase_id) {
            const purchase = await tx.purchases.findUnique({ where: { id: row.purchase_id } });
            if (purchase) {
              const paid = Number(purchase.paid_amount) || 0;
              const billTotal = Number(purchase.total) || 0;
              const retCredit = await txCommercialRepository.purchaseReturnCredit(row.purchase_id);
              const status = purchasePayStatus(paid, billTotal, retCredit);
              await txCommercialRepository.updatePurchaseStatus(row.purchase_id, status);
            }
          }
        });

        await writeAudit(req, {
          action: 'delete',
          entity: 'purchase_return',
          entityId: req.params.id,
          summary: `Deleted purchase return ${row.return_number}`,
          meta: {
            returnNumber: row.return_number,
            supplierName: row.supplier_name,
            total: row.total,
          },
        });
        res.json({ message: 'Purchase return deleted and stock restored' });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  // ---------- Supplier payables ----------
  app.get('/api/payables/balances', attachUser, requirePage('payables'), async (req, res) => {
    try {
      if (!suppliersRepository || !supplierPayables) {
        return res.status(500).json({ error: 'Payables service unavailable' });
      }
      const withBalanceOnly = String(req.query.withBalance || '') === '1';
      const shopTz = getShopTimezone();
      const todayKey =
        typeof toDateKeyInTz === 'function'
          ? toDateKeyInTz(new Date(), shopTz)
          : new Date().toISOString().slice(0, 10);
      const suppliers = await suppliersRepository.listOrderedByName();
      const rows = [];
      for (const s of suppliers) {
        const purchasesGross = await suppliersRepository.sumPurchasesGross(s.id);
        const purchasesUnpaid = await suppliersRepository.sumPurchasesUnpaid(s.id);
        const returnsGross = await suppliersRepository.sumPurchaseReturns(s.id);
        const returnCredit = await supplierPayables.supplierReturnCredit(s.id);
        const payments = await suppliersRepository.sumPayments(s.id);
        const opening = Number(s.opening_balance) || 0;
        const balance = await supplierPayables.supplierPayableBalance(s.id);
        const aging = await supplierPayables.supplierAgingBuckets(s.id, todayKey, {
          shopTz,
          toDateKeyInTz,
        });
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

  app.get('/api/payables/ledger/:supplierId', attachUser, requirePage('payables'), async (req, res) => {
    try {
      if (!suppliersRepository || !supplierPayables) {
        return res.status(500).json({ error: 'Payables service unavailable' });
      }
      const supplier = await suppliersRepository.getById(req.params.supplierId);
      if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

      const purchases = await suppliersRepository.listPurchasesForSupplier(supplier.id);
      const returns = await suppliersRepository.listPurchaseReturns(supplier.id);
      const payments = await suppliersRepository.listPayments(supplier.id);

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

      const allocByPurchase = await supplierPayables.allocationsByPurchaseId(supplier.id);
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
        balance: await supplierPayables.supplierPayableBalance(supplier.id),
        entries,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/payables/payments', attachUser, requirePage('payables'), async (req, res) => {
    try {
      if (!suppliersRepository) {
        return res.status(500).json({ error: 'Payables service unavailable' });
      }
      const rows = await suppliersRepository.listRecentPayments(500);
      res.json(rows.map(mapSupplierPayment));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/payables/payments', attachUser, requireAction('payables.pay'), async (req, res) => {
    try {
      if (!suppliersRepository || !supplierPayables) {
        return res.status(500).json({ error: 'Payables service unavailable' });
      }
      const dayCloseError = await blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });

      const { supplierId, amount, method, notes } = req.body;
      const supplier = await suppliersRepository.getById(supplierId);
      if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
      const amt = Number(amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const payMethod = normalizeSupplierPayMethod(method);
      const id = uuidv4();

      let allocations = [];
      let paymentNumber;
      const payment = await suppliersRepository.transaction(async (tx) => {
        const txRepo = createSuppliersRepository(tx);
        const txPayables = createSupplierPayablesService(txRepo);
        // Re-check balance inside TX to avoid concurrent overpay
        const balance = await txPayables.supplierPayableBalance(supplierId);
        if (!(balance > 0.001)) {
          throw new Error('No outstanding payable balance');
        }
        if (amt > balance + 0.001) {
          throw new Error(`Amount exceeds payable balance (${balance})`);
        }
        paymentNumber = await txRepo.nextPaymentNumber('SPY');
        allocations = await txPayables.allocateSupplierPaymentToPurchases(supplier.id, amt);
        return txRepo.createPayment({
          id,
          payment_number: paymentNumber,
          supplier_id: supplier.id,
          supplier_name: supplier.name,
          amount: amt,
          method: payMethod,
          notes: notes || null,
          allocations: JSON.stringify(allocations),
        });
      });

      await writeAudit(req, {
        action: 'create',
        entity: 'supplier_payment',
        entityId: id,
        summary: `Supplier payment ${paymentNumber} to ${supplier.name}: ${amt} (${payMethod})`,
        meta: {
          ...paymentAuditMeta({
            paymentNumber,
            partyName: supplier.name,
            amount: amt,
            method: payMethod,
          }),
          allocations,
        },
      });
      res.status(201).json(mapSupplierPayment(payment));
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
    async (req, res) => {
      try {
        if (!suppliersRepository || !supplierPayables) {
          return res.status(500).json({ error: 'Payables service unavailable' });
        }
        const row = await suppliersRepository.getPayment(req.params.id);
        if (!row) return res.status(404).json({ error: 'Payment not found' });
        const dayCloseError = await blockIfDateClosed(toDateKeyInTz(row.created_at, getShopTimezone()), req);
        if (dayCloseError) return res.status(400).json({ error: dayCloseError });

        await suppliersRepository.transaction(async (tx) => {
          const txRepo = createSuppliersRepository(tx);
          const txPayables = createSupplierPayablesService(txRepo);
          await txPayables.reverseSupplierPaymentAllocations(row.allocations);
          await txRepo.deletePayment(req.params.id);
        });

        await writeAudit(req, {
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

  app.get('/api/expenses', attachUser, requirePage('expenses'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Expenses service unavailable' });
      }
      const from = String(req.query.from || '').trim() || null;
      const to = String(req.query.to || '').trim() || null;
      const category = String(req.query.category || '').trim().toLowerCase() || null;
      const method = String(req.query.method || '').trim().toLowerCase() || null;
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      const allRows = await commercialRepository.listExpenses({
        from,
        to,
        category,
        method,
      });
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

  app.post('/api/expenses', attachUser, requireAction('expenses.create'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Expenses service unavailable' });
      }
      const { category, description, amount, method, expenseDate, notes } = req.body;
      const amt = roundMoney2(amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const id = uuidv4();
      const expenseNumber = await commercialRepository.nextExpenseNumber('EXP');
      const date =
        typeof expenseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
          ? expenseDate
          : shopTodayKey(getShopTimezone());
      const dayCloseError = await blockIfDateClosed(date, req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      const cat = normalizeExpenseCategory(category);
      const payMethod = normalizeExpenseMethod(method);
      const created = await commercialRepository.createExpense({
        id,
        expense_number: expenseNumber,
        category: cat,
        description: String(description || '').trim(),
        amount: amt,
        method: payMethod,
        expense_date: date,
        notes: notes != null && String(notes).trim() ? String(notes).trim() : null,
      });
      await writeAudit(req, {
        action: 'create',
        entity: 'expense',
        entityId: id,
        summary: `Expense ${expenseNumber}: ${cat} ${amt}`,
        meta: expenseAuditMeta(created),
      });
      res.status(201).json(mapExpense(created));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/expenses/:id', attachUser, requireAction('expenses.create'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Expenses service unavailable' });
      }
      const existing = await commercialRepository.getExpense(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Expense not found' });
      const existingDateCloseError = await blockIfDateClosed(existing.expense_date, req);
      if (existingDateCloseError) return res.status(400).json({ error: existingDateCloseError });
      const { category, description, amount, method, expenseDate, notes } = req.body;
      const amt = roundMoney2(amount != null ? amount : existing.amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const date =
        typeof expenseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
          ? expenseDate
          : existing.expense_date;
      const newDateCloseError = await blockIfDateClosed(date, req);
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
      const updated = await commercialRepository.updateExpense(req.params.id, {
        category: cat,
        description: desc,
        amount: amt,
        method: payMethod,
        expense_date: date,
        notes: noteVal,
      });
      const expenseChanges = collectChanges(
        {
          category: existing.category,
          description: existing.description,
          amount: existing.amount,
          method: existing.method,
          expenseDate: existing.expense_date,
          notes: existing.notes,
        },
        {
          category: cat,
          description: desc,
          amount: amt,
          method: payMethod,
          expenseDate: date,
          notes: noteVal,
        }
      );
      await writeAudit(req, {
        action: 'update',
        entity: 'expense',
        entityId: req.params.id,
        summary: `Updated expense ${existing.expense_number}${changesSummarySuffix(expenseChanges)}`,
        meta: withChangesMeta(undefined, expenseChanges),
      });
      res.json(mapExpense(updated));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/expenses/:id', attachUser, requireAction('expenses.delete'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Expenses service unavailable' });
      }
      const row = await commercialRepository.getExpense(req.params.id);
      if (!row) return res.status(404).json({ error: 'Expense not found' });
      const dayCloseError = await blockIfDateClosed(row.expense_date, req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      await commercialRepository.deleteExpense(req.params.id);
      await writeAudit(req, {
        action: 'delete',
        entity: 'expense',
        entityId: req.params.id,
        summary: `Deleted expense ${row.expense_number}`,
        meta: expenseAuditMeta(row),
      });
      res.json({ message: 'Expense deleted', expenseDate: row.expense_date });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // ---------- Quotations ----------
  app.get('/api/quotations', attachUser, requirePage('quotations'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Quotations service unavailable' });
      }
      const q = String(req.query.q || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      if (!paged) {
        const rows = await commercialRepository.listQuotations({ q });
        return res.json(rows.map((row) => mapQuotation(row, req.perms)));
      }

      const pageLimit = limit || 50;
      const [total, rows] = await Promise.all([
        commercialRepository.countQuotations({ q }),
        commercialRepository.listQuotations({ q, limit: pageLimit, offset }),
      ]);
      res.json({
        items: rows.map((row) => mapQuotation(row, req.perms)),
        total,
        limit: pageLimit,
        offset,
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
      const items = await normalizeQuotationItems(rawItems, req);
      const sub = Number(subtotal) || items.reduce((s, i) => s + i.total, 0);
      let disc = Math.max(0, Number(discount) || 0);
      disc = Math.min(disc, Math.max(0, sub));
      if (disc > 0 && !canPerformAction(req.perms, 'discount.apply') && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Discount not allowed' });
      }
      let taxAmt;
      let tot;
      try {
        ({ taxAmt, tot } = await assertQuotationTaxTotals({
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

  app.put('/api/quotations/:id', attachUser, requireAction('quotations.edit'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Quotations service unavailable' });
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

      const { customerId, customerName, items: rawItems, subtotal, discount, tax, total, notes } =
        req.body;
      const items =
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
        ({ taxAmt, tot } = await assertQuotationTaxTotals({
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
      const taxEnabled = Boolean(tpl.taxEnabled);
      const taxRatePercent = Number(tpl.taxRatePercent) || 0;
      const taxable = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
      const tax =
        taxEnabled && taxRatePercent > 0
          ? Math.round(((taxable * Math.min(100, Math.max(0, taxRatePercent))) / 100) * 100) / 100
          : 0;
      const total = Math.round((taxable + tax) * 100) / 100;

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
      const paymentMethod = allowedMethods.includes(req.body?.paymentMethod)
        ? req.body.paymentMethod
        : 'cash';

      let cash = Math.max(0, Number(req.body?.cashAmount) || 0);
      let card = Math.max(0, Number(req.body?.cardAmount) || 0);
      let credit = Math.max(0, Number(req.body?.creditAmount) || 0);
      let bank = Math.max(0, Number(req.body?.bankAmount) || 0);
      let cheque = Math.max(0, Number(req.body?.chequeAmount) || 0);
      let jazzcash = Math.max(0, Number(req.body?.jazzcashAmount) || 0);
      let easypaisa = Math.max(0, Number(req.body?.easypaisaAmount) || 0);

      if (cash + card + credit + bank + cheque + jazzcash + easypaisa <= 0) {
        if (paymentMethod === 'card') card = total;
        else if (paymentMethod === 'credit') credit = total;
        else if (paymentMethod === 'bank') bank = total;
        else if (paymentMethod === 'cheque') cheque = total;
        else if (paymentMethod === 'jazzcash') jazzcash = total;
        else if (paymentMethod === 'easypaisa') easypaisa = total;
        else if (paymentMethod === 'mixed') {
          return res.status(400).json({
            error: 'Mixed payment requires cash/card/credit (etc.) amounts that sum to the bill total',
          });
        } else cash = total;
      }

      const allocated =
        (paymentMethod === 'cash' ? Math.min(cash, total) : cash) +
        card +
        credit +
        bank +
        cheque +
        jazzcash +
        easypaisa;
      if (paymentMethod === 'cash') {
        if (cash + 0.001 < total) {
          return res.status(400).json({ error: 'Cash received is less than bill total' });
        }
        const otherTenders = card + credit + bank + cheque + jazzcash + easypaisa;
        if (otherTenders > 0.001) {
          return res.status(400).json({
            error: 'Cash payment cannot include other tender amounts. Use Mixed payment.',
          });
        }
      } else if (Math.abs(allocated - total) > 0.02) {
        return res.status(400).json({
          error: `Payment split (${allocated.toFixed(2)}) must equal bill total (${total.toFixed(2)})`,
        });
      }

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

      for (const item of normalized) {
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
            return res.status(400).json({ error: check.error });
          }
          overrideLines.push(item);
        }
      }

      const quoteNotes = existing.notes ? String(existing.notes).trim() : '';
      const convertNote = `Converted from ${existing.quotation_number}`;
      const saleNotes = quoteNotes ? `${quoteNotes} · ${convertNote}` : convertNote;

      const { invoice, invoiceNumber, id } = await stockService.transaction(async (ops) => {
        const sale = await createSaleWithStock(ops, {
          uuidv4,
          items: normalized,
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

      res.status(201).json({
        invoice: await mapInvoice(invoice, req.perms),
        quotation: mapQuotation(refreshed, req.perms),
      });
    } catch (error) {
      const status = quotationHttpStatus(error.message, error);
      res.status(status).json({ error: error.message });
    }
  });

  // ---------- Price list bulk update ----------
  app.put('/api/price-list', attachUser, requireAction('priceList.update'), async (req, res) => {
    try {
      const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
      if (!updates.length) return res.status(400).json({ error: 'No price updates provided' });

      if (!stockService) {
        return res.status(500).json({ error: 'Stock service unavailable' });
      }

      const canSetCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');

      const changed = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        let count = 0;
        const priceChanges = [];
        for (const u of updates) {
          if (!u.productId) continue;
          const product = await tx.products.findUnique({ where: { id: u.productId } });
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

          const itemChanges = collectChanges(
            {
              costPrice: product.cost_price,
              sellingPrice: product.selling_price,
              wholesalePrice: product.wholesale_price,
            },
            {
              costPrice: cost,
              sellingPrice: sell,
              wholesalePrice: wholesale,
            }
          );
          if (!itemChanges.length) continue;

          await tx.products.update({
            where: { id: u.productId },
            data: { cost_price: cost, selling_price: sell, wholesale_price: wholesale, updated_at: nowSqlText() },
          });
          count += 1;
          for (const c of itemChanges) {
            priceChanges.push({
              field: `${product.sku || product.name}.${c.field}`,
              from: c.from,
              to: c.to,
            });
          }
        }
        return { count, priceChanges };
      });
      await writeAudit(req, {
        action: 'update',
        entity: 'price_list',
        entityId: null,
        summary: `Updated price list (${changed.count} item(s))${changesSummarySuffix(changed.priceChanges)}`,
        meta: withChangesMeta({ changed: changed.count }, changed.priceChanges),
      });
      res.json({ message: `Updated ${changed.count} item(s)`, changed: changed.count });
    } catch (error) {
      const status = /negative|Invalid price/i.test(error.message || '') ? 400 : 500;
      res.status(status).json({ error: error.message });
    }
  });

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

  // silence unused
  void requireAdmin;
}
