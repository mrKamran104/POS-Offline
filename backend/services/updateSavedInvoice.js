/**
 * Modify a saved invoice (printed bill edit).
 * Restores old stock, applies new lines, keeps invoice # and created_at.
 */
import { stripProduct } from '../permissions.js';
import { invoiceCreditPortion } from '../services/customerCredit.js';
import { invoiceLineCogs, invoiceLineNetRevenue, applyShopSaleTax, productSaleTaxRate } from '../reportHelpers.js';
import { resolveLineDiscount, sumLineDiscounts } from '../lineDiscount.js';
import { resolveUnitsPerPack, pickSaleUnit } from '../looseStock.js';
import { validateSaleItemExpiry, describeExpiryOverrideItem } from '../saleExpiry.js';
import { attemptManagerPin } from '../managerPin.js';
import { invoiceAuditMeta, linesAuditMeta } from '../auditMeta.js';
import { createSalesRepository } from '../repositories/salesRepository.js';
import { createInvoiceMapper } from '../mappers/invoiceMapper.js';
import { mapProduct } from '../mappers/productMapper.js';
import {
  restoreInvoiceItemsStock,
  deductAndStoreInvoiceItems,
} from './invoiceStockOps.js';
import { resolveAndValidatePaymentSplit } from './paymentSplit.js';
import { createCustomersRepository } from '../repositories/customersRepository.js';
import { createCustomerCreditService } from './customerCredit.js';
import {
  assertNonFefoBatchPins,
  pinRequiredResponse,
} from './saleBatchOverride.js';

export function registerInvoiceUpdateRoute(app, deps) {
  const {
    attachUser,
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
  } = deps;

  const mapInvoice = createInvoiceMapper(authRepository);

  app.put('/api/invoices/:id', attachUser, requireAction('invoices.edit'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await salesRepository.getInvoice(id);
      if (!existing) return res.status(404).json({ error: 'Invoice not found' });

      const shopTz = getShopTimezone();
      const businessDate = toDateKeyInTz(existing.created_at, shopTz);
      if (await isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot modify: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      const linkedReturns = await salesRepository.countReturnsForInvoice(id);
      if (linkedReturns > 0) {
        return res.status(400).json({
          error: `Cannot modify: this sale has ${linkedReturns} return(s). Delete return(s) first.`,
        });
      }

      const creditPortion = invoiceCreditPortion(existing);
      if (creditPortion > 0.001 && existing.customer_id) {
        const paymentsTotal = await customersRepository.sumCreditPayments(existing.customer_id);
        if (paymentsTotal > 0.001) {
          const balance = await customerCredit.customerCreditBalance(existing.customer_id);
          const after = Math.round((balance - creditPortion) * 100) / 100;
          if (after < -0.001) {
            return res.status(400).json({
              error:
                'Cannot modify: reversing this credit sale would leave customer AR negative. Reverse credit collections first.',
            });
          }
        }
      }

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
      } = req.body || {};

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'At least one item is required' });
      }
      const badItem = items.find((it) => {
        if (!it.productId) return true;
        const qty = Number(it.quantity);
        if (!(qty > 0) || !Number.isFinite(qty)) return true;
        if (Math.abs(qty - Math.round(qty)) > 1e-9) return true;
        return false;
      });
      if (badItem) {
        return res.status(400).json({
          error: `Invalid quantity for ${badItem.productName || 'item'} (whole numbers only)`,
        });
      }

      const canOverridePrice =
        req.user.role === 'admin' || req.perms.actions.includes('discount.apply');
      let expectedSubtotal = 0;
      const normalizedItems = [];
      for (const item of items) {
        const qty = Number(item.quantity) || 0;
        if (qty <= 0 || !item.productId) continue;
        const productRow = await productsRepository.getById(item.productId);
        if (!productRow) continue;
        const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
        const saleUnit = pickSaleUnit(item, productRow);
        const toUnitPrice = (stripPrice) =>
          pack > 1 && saleUnit === 'loose' ? stripPrice / pack : stripPrice;
        const retailUnit = toUnitPrice(Number(productRow.selling_price) || 0);
        const wholesaleStrip = Number(productRow.wholesale_price) || 0;
        const candidates = [retailUnit];
        const canWholesale =
          req.user.role === 'admin' || req.perms.actions.includes('pos.wholesale');
        if (wholesaleStrip > 0 && canWholesale) candidates.push(toUnitPrice(wholesaleStrip));
        const sentPrice = Number(item.sellingPrice) || 0;
        const matchesCatalog = candidates.some(
          (c) => Math.abs(c - sentPrice) <= Math.max(0.02, c * 0.01)
        );
        if (!matchesCatalog && !canOverridePrice) {
          return res.status(403).json({
            error: `Price override not allowed for "${productRow.name || item.productName || 'item'}"`,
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
        // Tax rate is server-owned (product → shop default). Never trust client taxRatePercent.
        const lineRate = productSaleTaxRate(productRow);
        const { taxRatePercent: _clientTaxRate, ...itemRest } = item;
        normalizedItems.push({
          ...itemRest,
          sellingPrice: sentPrice,
          total: lineGross,
          discount: lineDisc,
          ...(discountPercent != null && discountPercent > 0 ? { discountPercent } : {}),
          ...(lineRate != null ? { taxRatePercent: lineRate } : {}),
        });
      }

      const clientSubtotal = Number(subtotal) || 0;
      if (Math.abs(expectedSubtotal - clientSubtotal) > Math.max(0.05, expectedSubtotal * 0.01)) {
        return res.status(400).json({ error: 'Bill subtotal does not match item lines' });
      }
      expectedSubtotal = Math.round(expectedSubtotal * 100) / 100;
      const clientDiscount = Math.max(0, Number(discount) || 0);
      const lineDiscSum = sumLineDiscounts(normalizedItems);
      const discountNum =
        lineDiscSum > 0.001
          ? lineDiscSum
          : Math.min(clientDiscount, Math.max(0, clientSubtotal));
      if (discountNum > clientSubtotal + 0.02) {
        return res.status(400).json({ error: 'Discount cannot exceed bill subtotal' });
      }
      if (discountNum > 0.001 && !canOverridePrice) {
        return res.status(403).json({ error: 'Discount not allowed for this account' });
      }

      const tplForTax = await getTemplateConfig();
      const taxResult = applyShopSaleTax(normalizedItems, tplForTax, discountNum);
      const clientTax = Math.max(0, Number(tax) || 0);
      if (!tplForTax.taxEnabled && clientTax > 0.02) {
        return res.status(400).json({ error: 'Tax is disabled in Settings — send tax as 0' });
      }
      if (tplForTax.taxEnabled && Math.abs(clientTax - taxResult.tax) > 0.05) {
        return res.status(400).json({ error: 'Tax does not match line rates' });
      }
      const taxAmount = taxResult.tax;
      const expectedTotal = taxResult.total;
      const clientTotal = Number(total) || 0;
      if (Math.abs(expectedTotal - clientTotal) > 0.05) {
        return res.status(400).json({ error: 'Bill total does not match subtotal - discount + tax' });
      }
      normalizedItems.splice(0, normalizedItems.length, ...taxResult.items);

      const billTotal = clientTotal;
      const pay = resolveAndValidatePaymentSplit({
        paymentMethod,
        billTotal,
        cashAmount,
        cardAmount,
        creditAmount,
        bankAmount,
        chequeAmount,
        jazzcashAmount,
        easypaisaAmount,
        fallbackMethod: existing.payment_method || 'cash',
      });
      if (!pay.ok) {
        return res.status(400).json({ error: pay.error });
      }
      const method = pay.method;
      let cash = pay.cash;
      let card = pay.card;
      let credit = pay.credit;
      let bank = pay.bank;
      let cheque = pay.cheque;
      let jazzcash = pay.jazzcash;
      let easypaisa = pay.easypaisa;

      if ((method === 'credit' || credit > 0) && !customerId) {
        return res.status(400).json({ error: 'Select a customer for credit sales' });
      }

      const oldCredit = invoiceCreditPortion(existing);
      const sameCustomer = customerId && customerId === existing.customer_id;
      const creditDelta = sameCustomer
        ? Math.round((credit - oldCredit) * 100) / 100
        : Math.round(credit * 100) / 100;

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
        if (!pinResult.ok) return pinResult;
        overrideAuthorized = true;
        return { ok: true };
      };

      for (const item of normalizedItems) {
        const pid = item?.productId;
        if (!pid) continue;
        const product = await productsRepository.getById(pid);
        const check = await validateSaleItemExpiry(stockService, item, product?.name || item.productName, {
          batchMode,
          allowExpired: false,
        });
        if (!check.ok) {
          if (isAdminUser) overrideAuthorized = true;
          else {
            const auth = await authorizeManagerOverride();
            if (!auth.ok && !auth.needsPin) {
              return res.status(auth.status).json({ error: auth.error });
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
          items: normalizedItems,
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

      const oldItems = JSON.parse(existing.items || '[]');
      const productIds = [];

      const invoice = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        if (creditDelta > 0.001 && customerId) {
          const txCredit = createCustomerCreditService(createCustomersRepository(tx));
          const limitCheck = await txCredit.assertCreditLimit(customerId, creditDelta);
          if (!limitCheck.ok) {
            const err = new Error(limitCheck.error || 'Credit limit exceeded');
            err.statusCode = limitCheck.status || 400;
            throw err;
          }
        }
        const txSalesRepository = createSalesRepository(tx);
        await restoreInvoiceItemsStock(oldItems, ops, batchMode, tx);
        const storedItems = await deductAndStoreInvoiceItems({
          items: normalizedItems,
          ops,
          tx,
          batchMode,
          overrideLines,
        });

        const invForProfit = {
          subtotal: clientSubtotal,
          discount: discountNum,
          tax: taxAmount,
          total: billTotal,
        };
        let serverProfit = 0;
        for (const line of storedItems) {
          const netRev = invoiceLineNetRevenue(line, invForProfit);
          serverProfit += netRev - invoiceLineCogs(line);
        }
        serverProfit = Math.round(serverProfit * 100) / 100;

        const updated = await txSalesRepository.updateInvoice(id, {
          customer_id: customerId || null,
          customer_name: customerName || existing.customer_name,
          items: JSON.stringify(storedItems),
          subtotal: clientSubtotal,
          discount: discountNum,
          tax: Math.max(0, taxAmount),
          total: billTotal,
          profit: serverProfit,
          payment_method: method,
          cash_amount: cash,
          card_amount: card,
          credit_amount: credit,
          bank_amount: bank,
          cheque_amount: cheque,
          jazzcash_amount: jazzcash,
          easypaisa_amount: easypaisa,
          notes: notes !== undefined ? notes || null : existing.notes,
          salesman: typeof salesman === 'string' ? salesman.trim() : existing.salesman || '',
        });

        for (const item of storedItems) {
          if (item.productId) productIds.push(item.productId);
        }
        return updated;
      });

      const uniqueIds = [...new Set(productIds)];
      const products = (await Promise.all(uniqueIds.map((pid) => productsRepository.getById(pid))))
        .filter(Boolean)
        .map((p) => stripProduct(mapProduct(p), req.perms));

      await writeAudit(req, {
        action: 'update',
        entity: 'invoice',
        entityId: id,
        summary: `Modified sale ${existing.invoice_number}`,
        meta: {
          ...invoiceAuditMeta({
            invoiceNumber: existing.invoice_number,
            customerName: invoice.customer_name,
            paymentMethod: invoice.payment_method,
            subtotal: invoice.subtotal,
            discount: invoice.discount,
            tax: invoice.tax,
            total: invoice.total,
            profit: invoice.profit,
            notes: invoice.notes,
          }),
          items: linesAuditMeta(JSON.parse(invoice.items || '[]')),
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
          summary: `Manager expiry override on ${existing.invoice_number}: ${overrideDescriptions.join('; ')}`,
        });
      }

      const counts = await salesRepository.returnCountsByInvoiceIds([id]);
      res.json({
        ...(await mapInvoice(invoice, req.perms, { returnCount: counts[id] || 0 })),
        products,
      });
    } catch (error) {
      const status =
        error.statusCode ||
        (/insufficient[\s\w-]*stock|expired|not found|does not match|cannot exceed|closed business day|credit limit|payment split|cash received|cash payment cannot/i.test(
          error.message
        )
          ? 400
          : 500);
      res.status(status).json({ error: error.message });
    }
  });
}
