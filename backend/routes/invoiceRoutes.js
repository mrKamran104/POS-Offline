/**
 * POS sales invoices.
 */
import { v4 as uuidv4 } from 'uuid';
import { validateSaleItemExpiry, describeExpiryOverrideItem } from '../saleExpiry.js';
import {
  canReadInvoices,
  canPerformAction,
  stripProduct,
} from '../permissions.js';
import {
  invoicePaymentSplit,
  invoiceCreditPortion,
} from '../services/customerCredit.js';
import { shopRangeUtcSql } from '../utils/dateKey.js';
import { invoiceLineCogs, invoiceLineNetRevenue } from '../reportHelpers.js';
import { resolveLineDiscount, sumLineDiscounts } from '../lineDiscount.js';
import {
  resolveUnitsPerPack,
  saleQtyToTablets,
  pickSaleUnit,
} from '../looseStock.js';
import { attemptManagerPin } from '../managerPin.js';
import { invoiceAuditMeta, linesAuditMeta } from '../auditMeta.js';
import { createSalesRepository } from '../repositories/salesRepository.js';
import { nowSqlText } from '../utils/nowSqlText.js';
import { createInvoiceMapper } from '../mappers/invoiceMapper.js';
import { mapProduct } from '../mappers/productMapper.js';

export function registerInvoiceRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  authRepository,
  salesRepository,
  productsRepository,
  stockService,
  customerCredit,
  customersRepository,
  writeAudit,
  getTemplateConfig,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
}) {
  const mapInvoice = createInvoiceMapper(authRepository);

  /** Batch return counts for a page of invoices (avoids N+1). */
  function returnCountsByInvoiceIds(ids) {
      return salesRepository.returnCountsByInvoiceIds(ids);
    }

  /** Resolve payment portions for an invoice row (legacy-safe). */
  // invoicePaymentSplit / invoiceCreditPortion imported from customerCredit.js

  // Get invoices — optional q / from / to / limit / offset
  app.get('/api/invoices', attachUser, async (req, res) => {
    try {
      if (!canReadInvoices(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const q = String(req.query.q || '').trim();
      const from = String(req.query.from || '').trim();
      const to = String(req.query.to || '').trim();
      const pay = String(req.query.pay || '').trim().toLowerCase();
      const timeZone =
        typeof req.query.tz === 'string' && req.query.tz.trim()
          ? req.query.tz.trim()
          : getShopTimezone();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      // Shop-TZ business dates (same calendar as Day Close) — not SQLite date(created_at) UTC
      const { startSql, endSql } = shopRangeUtcSql(from, to, timeZone);

      if (!paged) {
        // Defensive cap even for the legacy "give me everything" shape — a shop with
        // years of history could otherwise load its entire invoice table (and every
        // line-item JSON blob) into memory on a single unbounded request.
        const UNPAGED_CAP = 5000;
        const invoices = await salesRepository.listInvoices({
          q,
          startSql,
          endSql,
          pay,
          limit: UNPAGED_CAP,
        });
        const counts = await returnCountsByInvoiceIds(invoices.map((i) => i.id));
        return res.json(
          await Promise.all(
            invoices.map((i) => mapInvoice(i, req.perms, { returnCount: counts[i.id] || 0 }))
          )
        );
      }

      const [aggregates, invoices] = await Promise.all([
        salesRepository.invoiceAggregates({ q, startSql, endSql, pay }),
        salesRepository.listInvoices({
          q,
          startSql,
          endSql,
          pay,
          limit: limit || 100,
          offset,
        }),
      ]);
      const counts = await returnCountsByInvoiceIds(invoices.map((i) => i.id));
      const items = await Promise.all(
        invoices.map((i) => mapInvoice(i, req.perms, { returnCount: counts[i.id] || 0 }))
      );
      let itemsSold = 0;
      for (const inv of items) {
        for (const line of inv.items || []) itemsSold += Number(line.quantity) || 0;
      }
      res.json({
        items,
        total: Number(aggregates.count) || 0,
        limit: limit || 100,
        offset,
        summary: {
          count: Number(aggregates.count) || 0,
          sales: Number(aggregates.sales) || 0,
          discount: Number(aggregates.discount) || 0,
          returnTotal: Number(aggregates.returnTotal) || 0,
          ...(canPerformAction(req.perms, 'view.profit')
            ? { profit: Number(aggregates.profit) || 0 }
            : {}),
          /** Qty sold on the current page only (full-period qty would require scanning all item JSON). */
          itemsPage: itemsSold,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get invoice count
  app.get('/api/invoices/count', attachUser, async (req, res) => {
    try {
      if (!canReadInvoices(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      res.json({ count: await salesRepository.countInvoices() });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  function escapeCsvCell(value) {
    const s = value == null ? '' : String(value);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  /** CSV export — all invoices matching current Sale Register filters (not just one page). */
  app.get('/api/invoices/export', attachUser, async (req, res) => {
    try {
      if (!canReadInvoices(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const q = String(req.query.q || '').trim();
      const from = String(req.query.from || '').trim();
      const to = String(req.query.to || '').trim();
      const pay = String(req.query.pay || '').trim().toLowerCase();
      const timeZone =
        typeof req.query.tz === 'string' && req.query.tz.trim()
          ? req.query.tz.trim()
          : getShopTimezone();

      const { startSql, endSql } = shopRangeUtcSql(from, to, timeZone);
      // Cap unbounded exports so a full-history dump cannot OOM the process.
      const EXPORT_CAP = 10000;
      const invoiceRows = await salesRepository.listInvoices({
        q,
        startSql,
        endSql,
        pay,
        limit: EXPORT_CAP,
      });
      const rows = await Promise.all(invoiceRows.map((i) => mapInvoice(i, req.perms)));
      if (rows.length >= EXPORT_CAP && !from && !to) {
        // Prefer a date range for large histories — still return the newest N rows.
      }

      const includeProfit = canPerformAction(req.perms, 'view.profit');
      const headers = [
        'invoiceNumber',
        'businessDate',
        'createdAt',
        'customer',
        'subtotal',
        'discount',
        'total',
        ...(includeProfit ? ['profit'] : []),
        'tax',
        'paymentMethod',
        'cash',
        'card',
        'bank',
        'cheque',
        'jazzcash',
        'easypaisa',
        'credit',
        'salesman',
        'remarks',
      ];

      const lines = [headers.join(',')];
      for (const inv of rows) {
        const cells = [
          escapeCsvCell(inv.invoiceNumber),
          escapeCsvCell(toDateKeyInTz(inv.createdAt, timeZone)),
          escapeCsvCell(inv.createdAt),
          escapeCsvCell(inv.customerName),
          escapeCsvCell(inv.subtotal),
          escapeCsvCell(inv.discount),
          escapeCsvCell(inv.total),
        ];
        if (includeProfit) cells.push(escapeCsvCell(inv.profit));
        const paySplit = invoicePaymentSplit({
          total: inv.total,
          cash_amount: inv.cashAmount,
          card_amount: inv.cardAmount,
          bank_amount: inv.bankAmount,
          cheque_amount: inv.chequeAmount,
          jazzcash_amount: inv.jazzcashAmount,
          easypaisa_amount: inv.easypaisaAmount,
          credit_amount: inv.creditAmount,
          payment_method: inv.paymentMethod,
        });
        cells.push(
          escapeCsvCell(inv.tax ?? 0),
          escapeCsvCell(inv.paymentMethod || ''),
          escapeCsvCell(paySplit.cash),
          escapeCsvCell(paySplit.card),
          escapeCsvCell(paySplit.bank),
          escapeCsvCell(paySplit.cheque),
          escapeCsvCell(paySplit.jazzcash),
          escapeCsvCell(paySplit.easypaisa),
          escapeCsvCell(paySplit.credit),
          escapeCsvCell(inv.salesman || ''),
          escapeCsvCell(inv.notes || '')
        );
        lines.push(cells.join(','));
      }

      const rangeHint =
        from && to ? `${from}_to_${to}` : from ? `from_${from}` : to ? `to_${to}` : 'all';
      const filename = `sale-register-${rangeHint}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Export-Count', String(rows.length));
      res.setHeader('X-Export-Filename', filename);
      res.send('\uFEFF' + lines.join('\n'));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/invoices/:id', attachUser, async (req, res) => {
    try {
      if (!canReadInvoices(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const row = await salesRepository.getInvoice(req.params.id);
      if (!row) return res.status(404).json({ error: 'Invoice not found' });
      const counts = await returnCountsByInvoiceIds([row.id]);
      res.json(await mapInvoice(row, req.perms, { returnCount: counts[row.id] || 0 }));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create invoice
  app.post('/api/invoices', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const {
        customerId,
        customerName,
        items,
        subtotal,
        discount,
        tax,
        total,
        notes,
        paymentMethod,
        cashAmount,
        cardAmount,
        creditAmount,
        bankAmount,
        chequeAmount,
        jazzcashAmount,
        easypaisaAmount,
        salesman,
      } = req.body;

      const shopTzForClose = getShopTimezone();
      const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
      if (await isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'At least one item is required' });
      }
      const badItem = items.find((it) => !it.productId || !(Number(it.quantity) > 0));
      if (badItem) {
        return res.status(400).json({ error: `Invalid quantity for ${badItem.productName || 'item'}` });
      }

      // Defense-in-depth: don't just trust the client's line prices / subtotal / total.
      // Verify each line price matches the product's retail or wholesale catalog price
      // (converted for loose/tablet sales), unless the account is allowed manual price
      // overrides — then verify subtotal/total are internally consistent with the lines.
      const canOverridePrice = req.user.role === 'admin' || req.perms.actions.includes('discount.apply');
      let expectedSubtotal = 0;
      const normalizedItems = [];
      for (const item of items) {
        const qty = Number(item.quantity) || 0;
        if (qty <= 0 || !item.productId) continue;
        const productRow = await productsRepository.getById(item.productId);
        if (!productRow) continue;
        const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
        const saleUnit = pickSaleUnit(item, productRow);
        const toUnitPrice = (stripPrice) => (pack > 1 && saleUnit === 'loose' ? stripPrice / pack : stripPrice);
        const retailUnit = toUnitPrice(Number(productRow.selling_price) || 0);
        const wholesaleStrip = Number(productRow.wholesale_price) || 0;
        const candidates = [retailUnit];
        const canWholesale =
          req.user.role === 'admin' || req.perms.actions.includes('pos.wholesale');
        if (wholesaleStrip > 0 && canWholesale) candidates.push(toUnitPrice(wholesaleStrip));
        const sentPrice = Number(item.sellingPrice) || 0;
        const matchesCatalog = candidates.some((c) => Math.abs(c - sentPrice) <= Math.max(0.02, c * 0.01));
        if (!matchesCatalog && !canOverridePrice) {
          return res.status(403).json({
            error: `Price override not allowed for "${productRow.name || item.productName || 'item'}" on this account`,
          });
        }
        const lineGross = Math.round(qty * sentPrice * 100) / 100;
        const { discount: lineDisc, discountPercent } = resolveLineDiscount(lineGross, {
          discountPercent: item.discountPercent,
          discount: item.discount,
        });
        if (lineDisc > 0.001 && !canOverridePrice) {
          return res.status(403).json({ error: 'Discount not allowed for this account' });
        }
        expectedSubtotal += lineGross;
        normalizedItems.push({
          ...item,
          sellingPrice: sentPrice,
          total: lineGross,
          discount: lineDisc,
          ...(discountPercent != null && discountPercent > 0 ? { discountPercent } : {}),
        });
      }
      const clientSubtotal = Number(subtotal) || 0;
      if (Math.abs(expectedSubtotal - clientSubtotal) > Math.max(0.05, expectedSubtotal * 0.01)) {
        return res.status(400).json({
          error: `Bill subtotal (${clientSubtotal.toFixed(2)}) does not match item lines (${expectedSubtotal.toFixed(2)})`,
        });
      }
      expectedSubtotal = Math.round(expectedSubtotal * 100) / 100;
      const clientDiscount = Math.max(0, Number(discount) || 0);
      // Prefer sum of line discounts; allow legacy bill-only discount when lines have none.
      const lineDiscSum = sumLineDiscounts(normalizedItems);
      const discountNum =
        lineDiscSum > 0.001
          ? lineDiscSum
          : Math.min(clientDiscount, Math.max(0, clientSubtotal));
      if (lineDiscSum > 0.001 && Math.abs(clientDiscount - lineDiscSum) > 0.05) {
        return res.status(400).json({
          error: `Bill discount (${clientDiscount.toFixed(2)}) does not match line discounts (${lineDiscSum.toFixed(2)})`,
        });
      }
      if (discountNum > clientSubtotal + 0.02) {
        return res.status(400).json({ error: 'Discount cannot exceed bill subtotal' });
      }
      if (discountNum > 0.001 && !canOverridePrice) {
        return res.status(403).json({ error: 'Discount not allowed for this account' });
      }

      // Use normalized lines (with server-resolved discounts) for stock + persistence
      items.splice(0, items.length, ...normalizedItems);

      const tplForTax = await getTemplateConfig();
      const taxEnabled = Boolean(tplForTax.taxEnabled);
      const taxRatePercent = Number(tplForTax.taxRatePercent) || 0;
      const taxable = Math.max(0, Math.round((clientSubtotal - discountNum) * 100) / 100);
      const serverTax =
        taxEnabled && taxRatePercent > 0
          ? Math.round(((taxable * Math.min(100, Math.max(0, taxRatePercent))) / 100) * 100) / 100
          : 0;
      const clientTax = Math.max(0, Number(tax) || 0);
      if (!taxEnabled && clientTax > 0.02) {
        return res.status(400).json({ error: 'Tax is disabled in Settings — send tax as 0' });
      }
      if (taxEnabled && Math.abs(clientTax - serverTax) > 0.05) {
        return res.status(400).json({
          error: `Tax (${clientTax.toFixed(2)}) does not match shop rate ${taxRatePercent}% (${serverTax.toFixed(2)})`,
        });
      }
      const taxAmount = taxEnabled ? serverTax : 0;
      const expectedTotal = Math.round((clientSubtotal - discountNum + taxAmount) * 100) / 100;
      const clientTotal = Number(total) || 0;
      if (Math.abs(expectedTotal - clientTotal) > 0.05) {
        return res.status(400).json({
          error: `Bill total (${clientTotal.toFixed(2)}) does not match subtotal - discount + tax (${expectedTotal.toFixed(2)})`,
        });
      }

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
      const method = allowedMethods.includes(paymentMethod) ? paymentMethod : 'cash';

      const billTotal = Number(total) || 0;
      let cash = Math.max(0, Number(cashAmount) || 0);
      let card = Math.max(0, Number(cardAmount) || 0);
      let credit = Math.max(0, Number(creditAmount) || 0);
      let bank = Math.max(0, Number(bankAmount) || 0);
      let cheque = Math.max(0, Number(chequeAmount) || 0);
      let jazzcash = Math.max(0, Number(jazzcashAmount) || 0);
      let easypaisa = Math.max(0, Number(easypaisaAmount) || 0);

      if (cash + card + credit + bank + cheque + jazzcash + easypaisa <= 0) {
        if (method === 'card') card = billTotal;
        else if (method === 'credit') credit = billTotal;
        else if (method === 'bank') bank = billTotal;
        else if (method === 'cheque') cheque = billTotal;
        else if (method === 'jazzcash') jazzcash = billTotal;
        else if (method === 'easypaisa') easypaisa = billTotal;
        else if (method === 'mixed') {
          return res.status(400).json({
            error: 'Mixed payment requires cash/card/credit (etc.) amounts that sum to the bill total',
          });
        }
        else cash = billTotal;
      }

      const allocated =
        (method === 'cash' ? Math.min(cash, billTotal) : cash) +
        card +
        credit +
        bank +
        cheque +
        jazzcash +
        easypaisa;
      if (method === 'cash') {
        if (cash + 0.001 < billTotal) {
          return res.status(400).json({ error: 'Cash received is less than bill total' });
        }
        // Cash bills must not sneak credit/card/etc. amounts onto the invoice (fake AR).
        const otherTenders = card + credit + bank + cheque + jazzcash + easypaisa;
        if (otherTenders > 0.001) {
          return res.status(400).json({
            error: 'Cash payment cannot include other tender amounts. Use Mixed payment.',
          });
        }
      } else if (Math.abs(allocated - billTotal) > 0.02) {
        return res.status(400).json({
          error: `Payment split (${allocated.toFixed(2)}) must equal bill total (${billTotal.toFixed(2)})`,
        });
      }

      if ((method === 'credit' || credit > 0) && !customerId) {
        return res.status(400).json({ error: 'Select a customer for credit sales' });
      }

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Bill must have at least one item' });
      }

      const tpl = await getTemplateConfig();
      const batchMode = Boolean(tpl.showBatchExpiry);
      const managerOverridePin = req.body.managerOverridePin;
      let overrideAuthorized = false;
      const overrideLines = [];

      const isAdminUser = req.user?.role === 'admin';
      const pinUserId = req.user?.id || 'anon';

      const authorizeManagerOverride = async () => {
        if (overrideAuthorized) return { ok: true };
        if (!managerOverridePin) return { ok: false, needsPin: true };
        const pinResult = attemptManagerPin(tpl, managerOverridePin, pinUserId);
        if (!pinResult.ok) {
          if (pinResult.locked && pinResult.fails) {
            await writeAudit(req, {
              action: 'auth.manager_pin_lock',
              entity: 'auth',
              entityId: pinUserId,
              summary: 'Manager PIN locked after repeated failures',
              meta: { fails: pinResult.fails, source: 'invoice' },
            });
          } else if (pinResult.status === 403) {
            await writeAudit(req, {
              action: 'auth.manager_pin_fail',
              entity: 'auth',
              entityId: pinUserId,
              summary: 'Failed manager PIN verification',
              meta: { fails: pinResult.fails, source: 'invoice' },
            });
          }
          return pinResult;
        }
        overrideAuthorized = true;
        return { ok: true };
      };

      // Expiry enforcement applies whenever product/batch has dates — not only in batch mode.
      for (const item of items) {
        const pid = item?.productId;
        if (!pid) continue;
        const product = await productsRepository.getById(pid);
        const check = await validateSaleItemExpiry(stockService, item, product?.name || item.productName, {
          batchMode,
          allowExpired: false,
        });
        if (!check.ok) {
          if (isAdminUser) {
            overrideAuthorized = true;
          } else {
            const auth = await authorizeManagerOverride();
            if (!auth.ok && !auth.needsPin) {
              return res.status(auth.status).json({ error: auth.error });
            }
          }
          if (!overrideAuthorized) {
            return res.status(400).json({ error: check.error });
          }
          overrideLines.push(item);
        }
      }

      // Manual batch pick that skips FEFO/sellable head requires manager PIN (or admin).
      if (batchMode) {
        for (const item of items) {
          const pid = item?.productId;
          const pickedId = item?.batchId ? String(item.batchId) : '';
          if (!pid || !pickedId) continue;
          const head =
            (await stockService.getSellableHeadBatch(pid)) || (await stockService.getFefoHeadBatch(pid));
          if (!head?.id || head.id === pickedId) continue;
          if (isAdminUser) {
            overrideAuthorized = true;
            continue;
          }
          const auth = await authorizeManagerOverride();
          if (!auth.ok && !auth.needsPin) {
            return res.status(auth.status).json({ error: auth.error });
          }
          if (!overrideAuthorized) {
            const product = await productsRepository.getById(pid);
            const name = product?.name || item.productName || 'item';
            return res.status(400).json({
              error: `Non-FEFO batch for ${name}: manager PIN required to sell a later batch`,
            });
          }
        }
      }

      const id = uuidv4();
      const storedItems = [];

      const { invoice, invoiceNumber } = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txSalesRepository = createSalesRepository(tx);
        const invoiceNumber = await txSalesRepository.nextInvoiceNumber();

        for (const item of items) {
          const qty = Number(item.quantity) || 0;
          if (qty <= 0 || !item.productId) {
            storedItems.push(item);
            continue;
          }

          if (batchMode) {
            const productRow = await tx.products.findUnique({ where: { id: item.productId } });
            const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
            const saleUnit = pickSaleUnit(item, productRow);
            const storedLine = {
              ...item,
              lineId: item.lineId || uuidv4(),
              saleUnit,
              unitsPerPack: pack > 0 ? pack : undefined,
            };

            if (pack > 1) {
              const tablets = saleQtyToTablets(qty, saleUnit, pack);
              const allocations = item.batchId
                ? await ops.deductTabletsFromBatch(item.batchId, tablets, pack)
                : await ops.deductTabletsFefo(item.productId, tablets, pack, {
                    // Never trust client expiryOverride — only PIN/admin-gated overrideLines.
                    allowExpired: overrideLines.includes(item),
                  });
              await ops.syncProductFromBatches(item.productId);
              const lineCost = allocations.reduce(
                (sum, a) => sum + (Number(a.qty) || 0) * ((Number(a.costPrice) || 0) / pack),
                0
              );
              const avgCost = qty > 0 ? lineCost / qty : Number(item.costPrice) || 0;
              storedItems.push({
                ...storedLine,
                costPrice: avgCost,
                batchAllocations: allocations,
              });
            } else {
              const allocations = item.batchId
                ? await ops.deductFromBatch(item.batchId, qty)
                : await ops.deductFefo(item.productId, qty, {
                    // Never trust client expiryOverride — only PIN/admin-gated overrideLines.
                    allowExpired: overrideLines.includes(item),
                  });
              const lineCost = allocations.reduce((sum, a) => sum + a.qty * a.costPrice, 0);
              const avgCost = qty > 0 ? lineCost / qty : Number(item.costPrice) || 0;
              storedItems.push({
                ...storedLine,
                costPrice: avgCost,
                batchAllocations: allocations,
              });
            }
          } else {
            const productRow = await tx.products.findUnique({ where: { id: item.productId } });
            const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
            const saleUnit = pickSaleUnit(item, productRow);
            const storedLine = {
              ...item,
              lineId: item.lineId || uuidv4(),
              saleUnit,
              unitsPerPack: pack > 0 ? pack : undefined,
            };
            if (pack > 1) {
              const tablets = saleQtyToTablets(qty, saleUnit, pack);
              await ops.deductTabletsFromProduct(productRow, tablets, pack);
            } else {
              const currentStock = Number(productRow?.stock) || 0;
              if (currentStock < qty) {
                throw new Error(`Insufficient stock for ${productRow?.name || item.productName || 'item'}`);
              }
              const stockResult = await tx.products.updateMany({
                where: { id: item.productId, stock: { gte: qty } },
                data: { stock: { decrement: qty }, updated_at: nowSqlText() },
              });
              if (!stockResult.count) {
                throw new Error(
                  `Insufficient stock for ${productRow?.name || item.productName || 'item'}`
                );
              }
            }
            // Never trust client cost for COGS — cashiers without view.costPrice send 0,
            // which would inflate serverProfit. Batch path already overwrites from allocations.
            // Loose tablet lines must use per-tablet cost (strip cost / pack), same as quote convert.
            {
              const stripCost = Number(productRow?.cost_price) || 0;
              const packForCost = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
              const saleUnitForCost = pickSaleUnit(item, productRow);
              storedLine.costPrice =
                packForCost > 1 && saleUnitForCost === 'loose'
                  ? stripCost / packForCost
                  : stripCost;
            }
            storedItems.push(storedLine);
          }
        }

        const invForProfit = { subtotal: clientSubtotal, discount: discountNum };
        let serverProfit = 0;
        for (const line of storedItems) {
          const netRev = invoiceLineNetRevenue(line, invForProfit);
          serverProfit += netRev - invoiceLineCogs(line);
        }
        serverProfit = Math.round(serverProfit * 100) / 100;

        const invoice = await txSalesRepository.createInvoice({
          id,
          invoice_number: invoiceNumber,
          customer_id: customerId || null,
          customer_name: customerName,
          items: JSON.stringify(storedItems),
          subtotal,
          discount: discountNum,
          tax: Math.max(0, taxAmount),
          total,
          profit: serverProfit,
          payment_method: method,
          cash_amount: cash,
          card_amount: card,
          credit_amount: credit,
          bank_amount: bank,
          cheque_amount: cheque,
          jazzcash_amount: jazzcash,
          easypaisa_amount: easypaisa,
          notes: notes || null,
          salesman: typeof salesman === 'string' ? salesman.trim() : '',
          created_by: req.user?.id || null,
        });

        return { invoice, invoiceNumber };
      });

      await writeAudit(req, {
        action: 'create',
        entity: 'invoice',
        entityId: id,
        summary: `Sale ${invoiceNumber}`,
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
            itemCount: (() => {
              try {
                return JSON.parse(invoice.items || '[]').length;
              } catch {
                return undefined;
              }
            })(),
            cash: invoice.cash_amount,
            card: invoice.card_amount,
            credit: invoice.credit_amount,
            notes: invoice.notes,
          }),
          items: linesAuditMeta(
            (() => {
              try {
                return JSON.parse(invoice.items || '[]');
              } catch {
                return [];
              }
            })()
          ),
        },
      });
      if (overrideLines.length > 0) {
        const overrideDescriptions = await Promise.all(
          overrideLines.map((item) => describeExpiryOverrideItem(stockService, item, batchMode))
        );
        await writeAudit(req, {
          action: 'override',
          entity: 'invoice',
          entityId: id,
          summary: `Manager expiry override on ${invoiceNumber}: ${overrideDescriptions.join('; ')}`,
          meta: {
            invoiceNumber,
            items: overrideLines.map((item) => ({
              productName: item.productName,
              quantity: item.quantity,
              batchNo: item.batchNo,
              expiryDate: item.expiryDate,
            })),
          },
        });
      }
      res.status(201).json(await mapInvoice(invoice, req.perms));
    } catch (error) {
      const status = /insufficient stock|expired|not found|does not match|cannot exceed|closed business day/i.test(
        error.message
      )
        ? 400
        : 500;
      res.status(status).json({ error: error.message });
    }
  });

  // Delete invoice
  app.delete('/api/invoices/:id', attachUser, requireAction('invoices.delete'), async (req, res) => {
    try {
      const { id } = req.params;

      const invoice = await salesRepository.getInvoice(id);
      if (!invoice) {
        return res.status(404).json({ error: 'Invoice not found' });
      }

      const shopTz = getShopTimezone();
      const businessDate = toDateKeyInTz(invoice.created_at, shopTz);
      if (await isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      const linkedReturns = await salesRepository.countReturnsForInvoice(id);
      if (linkedReturns > 0) {
        return res.status(400).json({
          error: `Cannot delete: this sale has ${linkedReturns} return(s) against it. Delete the return(s) first, then delete the sale.`,
        });
      }

      const creditPortion = invoiceCreditPortion(invoice);
      if (creditPortion > 0.001 && invoice.customer_id) {
        const paymentsTotal = await customersRepository.sumCreditPayments(invoice.customer_id);
        if (paymentsTotal > 0.001) {
          const balance = await customerCredit.customerCreditBalance(invoice.customer_id);
          const after = Math.round((balance - creditPortion) * 100) / 100;
          if (after < -0.001) {
            return res.status(400).json({
              error:
                'Cannot delete: reversing this credit sale would leave customer AR negative. Reverse credit collections first.',
            });
          }
        }
      }

      const items = JSON.parse(invoice.items || '[]');
      const batchMode = await stockService.isBatchInventoryEnabled();
      const productIds = [];
      await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txSalesRepository = createSalesRepository(tx);
        for (const item of items) {
          if (!item.productId || !item.quantity) continue;
          if (batchMode && Array.isArray(item.batchAllocations) && item.batchAllocations.length > 0) {
            await ops.restoreBatchAllocations(item.batchAllocations, item.productId);
          } else if (batchMode) {
            await ops.restoreSaleReturn(item, item.quantity);
          } else {
            const productRow = await tx.products.findUnique({ where: { id: item.productId } });
            const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
            const saleUnit = pickSaleUnit(item, productRow);
            if (pack > 1) {
              const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
              await ops.restoreTabletsToProduct(item.productId, tablets, pack);
            } else {
              await tx.products.update({
                where: { id: item.productId },
                data: { stock: { increment: item.quantity }, updated_at: nowSqlText() },
              });
            }
          }
          productIds.push(item.productId);
        }
        await txSalesRepository.deleteInvoice(id);
      });

      const uniqueIds = [...new Set(productIds)];
      const products = (await Promise.all(uniqueIds.map((pid) => productsRepository.getById(pid))))
        .filter(Boolean)
        .map((p) => stripProduct(mapProduct(p), req.perms));

      await writeAudit(req, {
        action: 'delete',
        entity: 'invoice',
        entityId: id,
        summary: `Deleted sale ${invoice.invoice_number}`,
        meta: invoiceAuditMeta({
          invoiceNumber: invoice.invoice_number,
          customerName: invoice.customer_name,
          paymentMethod: invoice.payment_method,
          subtotal: invoice.subtotal,
          discount: invoice.discount,
          tax: invoice.tax,
          total: invoice.total,
          profit: invoice.profit,
          notes: invoice.notes,
        }),
      });
      res.json({ message: 'Invoice deleted successfully', products });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  return { mapInvoice, returnCountsByInvoiceIds };
}
