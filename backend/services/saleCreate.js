/**
 * Shared sale creation used by POS invoices and quotation convert.
 * Caller must already validate prices, tax, payment split, and expiry overrides.
 */
import { createSalesRepository } from '../repositories/salesRepository.js';
import {
  resolveUnitsPerPack,
  pickSaleUnit,
  saleQtyToTablets,
  asStockPcs,
} from '../looseStock.js';
import { invoiceLineCogs, invoiceLineNetRevenue } from '../reportHelpers.js';
import { executeRaw } from '../utils/rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Deduct stock + create invoice inside an existing stockService.transaction ops.
 *
 * @param {object} ops - stockService transaction ops
 * @param {object} params
 * @returns {Promise<{ invoice: object, invoiceNumber: string, storedItems: object[] }>}
 */
export async function createSaleWithStock(ops, {
  uuidv4,
  items,
  customerId = null,
  customerName = 'Walk-in Customer',
  subtotal,
  discount = 0,
  tax = 0,
  total,
  paymentMethod = 'cash',
  cash = 0,
  card = 0,
  credit = 0,
  bank = 0,
  cheque = 0,
  jazzcash = 0,
  easypaisa = 0,
  notes = null,
  salesman = '',
  createdBy = null,
  batchMode = false,
  /** Lines that passed server-side expiry override (same object refs as items). */
  overrideLines = [],
}) {
  const tx = ops.client;
  const txSalesRepository = createSalesRepository(tx);
  const invoiceNumber = await txSalesRepository.nextInvoiceNumber();
  const id = uuidv4();
  const storedItems = [];
  const discountNum = Math.max(0, Number(discount) || 0);
  const clientSubtotal = Number(subtotal) || 0;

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
          ...(overrideLines.includes(item) ? { expiryOverride: true } : {}),
        });
      } else {
        const allocations = item.batchId
          ? await ops.deductFromBatch(item.batchId, qty)
          : await ops.deductFefo(item.productId, qty, {
              allowExpired: overrideLines.includes(item),
            });
        const lineCost = allocations.reduce((sum, a) => sum + a.qty * a.costPrice, 0);
        const avgCost = qty > 0 ? lineCost / qty : Number(item.costPrice) || 0;
        storedItems.push({
          ...storedLine,
          costPrice: avgCost,
          batchAllocations: allocations,
          ...(overrideLines.includes(item) ? { expiryOverride: true } : {}),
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
        const tablets = asStockPcs(saleQtyToTablets(qty, saleUnit, pack));
        await ops.deductTabletsFromProduct(productRow, tablets, pack);
      } else {
        const deductQty = asStockPcs(qty);
        const currentStock = asStockPcs(productRow?.stock);
        if (currentStock < deductQty) {
          throw new Error(`Insufficient stock for ${productRow?.name || item.productName || 'item'}`);
        }
        const changed = await executeRaw(
          tx,
          `UPDATE products SET stock = ROUND(COALESCE(stock, 0)) - ?, updated_at = ?
           WHERE id = ? AND ROUND(COALESCE(stock, 0)) >= ?`,
          deductQty,
          nowSqlText(),
          item.productId,
          deductQty
        );
        if (!changed) {
          throw new Error(
            `Insufficient stock for ${productRow?.name || item.productName || 'item'}`
          );
        }
      }
      {
        const stripCost = Number(productRow?.cost_price) || 0;
        const packForCost = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
        const saleUnitForCost = pickSaleUnit(item, productRow);
        storedLine.costPrice =
          packForCost > 1 && saleUnitForCost === 'loose'
            ? stripCost / packForCost
            : stripCost;
      }
      if (overrideLines.includes(item)) storedLine.expiryOverride = true;
      storedItems.push(storedLine);
    }
  }

  const invForProfit = {
    subtotal: clientSubtotal,
    discount: discountNum,
    tax: Number(tax) || 0,
    total: Number(total) || 0,
  };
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
    subtotal: clientSubtotal,
    discount: discountNum,
    tax: Math.max(0, Number(tax) || 0),
    total: Number(total) || 0,
    profit: serverProfit,
    payment_method: paymentMethod,
    cash_amount: cash,
    card_amount: card,
    credit_amount: credit,
    bank_amount: bank,
    cheque_amount: cheque,
    jazzcash_amount: jazzcash,
    easypaisa_amount: easypaisa,
    notes: notes || null,
    salesman: typeof salesman === 'string' ? salesman.trim() : '',
    created_by: createdBy || null,
  });

  return { invoice, invoiceNumber, storedItems, id };
}
