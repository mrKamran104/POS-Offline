/**
 * Purchase orders and stock-in.
 */
import { v4 as uuidv4 } from 'uuid';
import { createCommercialRepository } from '../repositories/commercialRepository.js';
import { canPerformAction } from '../permissions.js';
import { purchasePayStatus, linePurchaseAmount, normalizePurchasePayMethod } from '../services/supplierPayables.js';
import { lineTaxSplit, exTaxUnitPrice } from '../reportHelpers.js';
import { purchaseAuditMeta, linesAuditMeta } from '../auditMeta.js';
import { isMissingExpiry } from '../expiry.js';
import { resolveUnitsPerPack, productTabletsAvailable } from '../looseStock.js';
import { resolveReportTz, shopRangeUtcSql } from '../utils/dateKey.js';
import { nowSqlText } from '../utils/nowSqlText.js';
import {
  parsePoItems,
  applyReceiveToPoItems,
  purchaseOrderStatusFromItems,
} from '../purchaseOrderHelpers.js';

export function registerPurchaseRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  commercialRepository,
  suppliersRepository,
  productsRepository,
  stockService,
  writeAudit,
  isBusinessDateClosed,
  toDateKeyInTz,
  getShopTimezone,
}) {
  // ===================== PURCHASE ROUTES =====================

  async function mapPurchaseAsync(row, perms) {
    const paidAmount = row.paid_amount ?? 0;
    const total = row.total || 0;
    const returnCredit = Number(await commercialRepository.purchaseReturnCredit(row.id)) || 0;
    const status = purchasePayStatus(paidAmount, total, returnCredit);
    const netDue = Math.max(0, Math.round((total - paidAmount - returnCredit) * 100) / 100);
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
      purchaseNumber: row.purchase_number,
      supplierId: row.supplier_id || undefined,
      supplierName: row.supplier_name,
      items,
      subtotal: row.subtotal,
      discount: row.discount,
      tax: Number(row.tax) || 0,
      total,
      paidAmount,
      balanceDue: netDue,
      returnCredit,
      netAfterReturns: netDue,
      dueDate: row.due_date || undefined,
      status,
      payMethod: normalizePurchasePayMethod(row.pay_method),
      notes: row.notes || undefined,
      createdAt: row.created_at,
      purchaseOrderId: row.purchase_order_id || undefined,
    };
  }

  app.get('/api/purchases', attachUser, requirePage('purchases'), async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const status = String(req.query.status || '').trim().toLowerCase();
      const from = String(req.query.from || '').trim().slice(0, 10);
      const to = String(req.query.to || '').trim().slice(0, 10);
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      const shopTz = resolveReportTz(req.query.timeZone || req.query.tz, getShopTimezone());
      const { startSql, endSql } = shopRangeUtcSql(from || null, to || null, shopTz);
      let rows = await commercialRepository.listPurchasesInRange({ startSql, endSql });
      if (status === 'paid' || status === 'partial' || status === 'unpaid') {
        rows = rows.filter((r) => {
          const st = r.status || purchasePayStatus(r.paid_amount, r.total);
          return st === status;
        });
      }
      if (q) {
        rows = rows.filter((r) => {
          const items = r.items || '';
          const hay = `${r.purchase_number || ''} ${r.supplier_name || ''} ${items}`.toLowerCase();
          return hay.includes(q);
        });
      }

      if (!paged) {
        // Same defensive cap as /api/invoices — filters above run in JS on the full
        // table, so this bounds only the final response payload, not the DB scan.
        const UNPAGED_CAP = 5000;
        return res.json(
          await Promise.all(
            rows.slice(0, UNPAGED_CAP).map((r) => mapPurchaseAsync(r, req.perms))
          )
        );
      }
      const total = rows.length;
      const pageLimit = limit || 50;
      const slice = rows.slice(offset, offset + pageLimit);
      res.json({
        items: await Promise.all(slice.map((r) => mapPurchaseAsync(r, req.perms))),
        total,
        limit: pageLimit,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/purchases/:id', attachUser, requirePage('purchases'), async (req, res) => {
    try {
      const row = await commercialRepository.getPurchase(req.params.id);
      if (!row) return res.status(404).json({ error: 'Purchase not found' });
      res.json(await mapPurchaseAsync(row, req.perms));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/purchases', attachUser, requireAction('purchases.create'), async (req, res) => {
    try {
      const { supplierId, supplierName, items, discount, notes, paidAmount, dueDate, payMethod, purchaseOrderId } =
        req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Add at least one item' });
      }

      const shopTzForClose = getShopTimezone();
      const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
      if (await isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      const due =
        typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : null;

      let resolvedSupplierId = supplierId || null;
      let resolvedSupplierName = (supplierName || '').trim() || 'Walk-in Supplier';
      if (resolvedSupplierId) {
        const supplier = await suppliersRepository.getById(resolvedSupplierId);
        if (!supplier) {
          return res.status(400).json({ error: 'Supplier not found — pick from Supplier Master' });
        }
        resolvedSupplierId = supplier.id;
        resolvedSupplierName = supplier.name;
      }

      let linkedPo = null;
      let linkedPoId =
        typeof purchaseOrderId === 'string' && purchaseOrderId.trim()
          ? purchaseOrderId.trim()
          : null;
      if (linkedPoId) {
        linkedPo = await commercialRepository.getPurchaseOrder(linkedPoId);
        if (!linkedPo) {
          return res.status(400).json({ error: 'Purchase order not found' });
        }
        if (linkedPo.status === 'cancelled' || linkedPo.status === 'closed') {
          return res.status(400).json({ error: `Cannot receive against ${linkedPo.status} PO` });
        }
        if (linkedPo.supplier_id && resolvedSupplierId && linkedPo.supplier_id !== resolvedSupplierId) {
          return res.status(400).json({ error: 'Supplier must match the purchase order' });
        }
        if (!resolvedSupplierId) {
          resolvedSupplierId = linkedPo.supplier_id;
          resolvedSupplierName = linkedPo.supplier_name;
        }
        // Pre-validate remaining qtys (apply again inside tx with same items).
        applyReceiveToPoItems(parsePoItems(linkedPo.items), items);
      }

      const batchMode = await stockService.isBatchInventoryEnabled();
      const normalizedItems = [];
      let subtotal = 0;
      let taxAmt = 0;

      for (const item of items) {
        if (!item?.productId) throw new Error('Each line needs a product');
        const product = await productsRepository.getById(item.productId);
        if (!product) throw new Error(`Item not found: ${item.productName || item.productId}`);

        const pack = resolveUnitsPerPack(product) || 0;
        const ordered = Math.max(0, Number(item.quantity) || 0);
        let received =
          item.receivedQty != null && item.receivedQty !== ''
            ? Number(item.receivedQty)
            : ordered;
        if (Number.isNaN(received)) received = ordered;
        if (received > ordered) {
          throw new Error(
            `${product.name}: received (${received}) cannot exceed ordered (${ordered})`
          );
        }
        received = Math.max(0, received);
        let looseQty = Math.max(0, Number(item.looseQty) || 0);
        if (!(pack > 1)) looseQty = 0;
        if (pack > 1 && looseQty >= pack) {
          throw new Error(
            `${product.name}: tablets must be less than pack size (${pack}). Use strips instead.`
          );
        }
        if (!Number.isInteger(received) || (looseQty && !Number.isInteger(looseQty))) {
          throw new Error(`${product.name}: use whole numbers for qty`);
        }

        const tradePrice = Number(item.tradePrice);
        const isFreeLine =
          item.freeSample === true ||
          item.isFree === true ||
          (typeof item.notes === 'string' && /\bfree\s*sample\b/i.test(item.notes));
        if (!Number.isFinite(tradePrice) || tradePrice < 0) {
          throw new Error(`Invalid trade price for ${product.name}`);
        }
        if (!(tradePrice > 0) && !isFreeLine) {
          throw new Error(
            `Trade price required for ${product.name} (mark freeSample/isFree for TP 0)`
          );
        }

        const batchNo = item.batchNo != null && item.batchNo !== '' ? item.batchNo : product.batch_no;
        const expiryDate =
          item.expiryDate != null && item.expiryDate !== '' ? item.expiryDate : product.expiry_date;

        if (batchMode && (received > 0 || looseQty > 0) && isMissingExpiry(expiryDate)) {
          throw new Error(`Expiry date required for ${product.name}`);
        }

        const entered = linePurchaseAmount(
          { receivedQty: received, looseQty, tradePrice },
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
        normalizedItems.push({
          ...item,
          productId: product.id,
          productName: item.productName || product.name,
          sku: item.sku || product.sku,
          quantity: ordered,
          receivedQty: received,
          looseQty,
          tradePrice,
          total: split.net,
          taxRatePercent: taxRatePercent > 0 ? taxRatePercent : undefined,
          tax: split.tax,
          taxInclusive: inclusive || undefined,
          batchNo: batchNo || '',
          expiryDate: expiryDate || null,
          updateTradePrice: !!item.updateTradePrice,
          unitsPerPack: pack > 1 ? pack : undefined,
        });
      }

      const hasReceive = normalizedItems.some(
        (i) => (i.receivedQty || 0) > 0 || (i.looseQty || 0) > 0
      );
      if (!hasReceive) {
        return res.status(400).json({
          error: 'Enter received strips or tablets — empty stock-in is not allowed',
        });
      }

      const rawDiscountAmt = Math.max(0, Number(discount) || 0);
      if (rawDiscountAmt > 0.001 && !canPerformAction(req.perms, 'discount.apply')) {
        return res.status(403).json({ error: 'Discount permission required' });
      }
      // Cap the stored discount at the subtotal so it can never read as a
      // "free bill plus extra" and pollute purchase/payables reports.
      const discountAmt = Math.min(rawDiscountAmt, Math.max(0, Number(subtotal) || 0));
      const taxable = Math.max(0, Math.round((subtotal - discountAmt) * 100) / 100);
      taxAmt = Math.max(0, Math.round(taxAmt * 100) / 100);
      const billTotal = Math.max(0, Math.round((taxable + taxAmt) * 100) / 100);
      const paid = Math.min(Math.max(0, Number(paidAmount) || 0), billTotal);
      const status = purchasePayStatus(paid, billTotal);
      const billPayMethod = paid > 0.001 ? normalizePurchasePayMethod(payMethod) : 'cash';

      if (!resolvedSupplierId && paid + 0.001 < billTotal) {
        return res.status(400).json({
          error: 'Credit / unpaid purchases require a supplier from Supplier Master (not walk-in)',
        });
      }

      const id = uuidv4();

      const { purchase, purchaseNumber } = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txCommercialRepository = createCommercialRepository(tx);
        const storedItems = [];

        for (const item of normalizedItems) {
          const qty = Number(item.receivedQty) || 0;
          const looseQty = Math.max(0, Number(item.looseQty) || 0);
          if ((qty <= 0 && looseQty <= 0) || !item.productId) {
            storedItems.push(item);
            continue;
          }

          const product = await tx.products.findUnique({ where: { id: item.productId } });
          const tradePrice = Number(item.tradePrice);
          const canUpdateTp =
            item.updateTradePrice &&
            !Number.isNaN(tradePrice) &&
            (req.user.role === 'admin' || canPerformAction(req.perms, 'view.costPrice'));
          const nextCost = canUpdateTp
            ? exTaxUnitPrice(tradePrice, item.taxRatePercent, item.taxInclusive)
            : product.cost_price;
          const batchNo = item.batchNo || '';
          const expiryDate = item.expiryDate || null;
          const pack = resolveUnitsPerPack(product) || 0;

          if (batchMode) {
            const batchId = await ops.addBatchStock({
              productId: item.productId,
              batchNo,
              expiryDate,
              quantity: qty,
              looseQty,
              costPrice: nextCost,
            });
            if (canUpdateTp) {
              await tx.products.update({
                where: { id: item.productId },
                data: { cost_price: nextCost, updated_at: nowSqlText() },
              });
            }
            storedItems.push({ ...item, batchId, looseQty });
          } else if (pack > 1 && looseQty > 0) {
            let strips = (Number(product.stock) || 0) + qty;
            let loose = (Number(product.loose_qty) || 0) + looseQty;
            while (loose >= pack) {
              loose -= pack;
              strips += 1;
            }
            await tx.products.update({
              where: { id: item.productId },
              data: {
                stock: strips,
                loose_qty: loose,
                cost_price: nextCost,
                batch_no: batchNo || '',
                expiry_date: expiryDate || null,
                updated_at: nowSqlText(),
              },
            });
            storedItems.push({ ...item, looseQty });
          } else {
            await tx.products.update({
              where: { id: item.productId },
              data: {
                stock: (Number(product.stock) || 0) + qty,
                cost_price: nextCost,
                batch_no: batchNo || '',
                expiry_date: expiryDate || null,
                updated_at: nowSqlText(),
              },
            });
            storedItems.push({ ...item, looseQty });
          }
        }

        const purchaseNumber = await txCommercialRepository.nextPurchaseNumber();
        const created = await txCommercialRepository.createPurchase({
          id,
          purchase_number: purchaseNumber,
          supplier_id: resolvedSupplierId,
          supplier_name: resolvedSupplierName,
          items: JSON.stringify(storedItems),
          subtotal,
          discount: discountAmt,
          tax: taxAmt,
          total: billTotal,
          notes: notes || null,
          paid_amount: paid,
          due_date: due,
          status,
          pay_method: billPayMethod,
          purchase_order_id: linkedPoId,
          created_by: req.user?.id || null,
        });

        if (linkedPoId && linkedPo) {
          const nextPoItems = applyReceiveToPoItems(parsePoItems(linkedPo.items), storedItems);
          const nextStatus = purchaseOrderStatusFromItems(nextPoItems, linkedPo.status);
          await txCommercialRepository.updatePurchaseOrder(linkedPoId, {
            items: JSON.stringify(nextPoItems),
            status: nextStatus,
          });
        }

        return { purchase: created, purchaseNumber };
      });

      await writeAudit(req, {
        action: 'create',
        entity: 'purchase',
        entityId: id,
        summary: `Purchase ${purchaseNumber}: ${resolvedSupplierName} ${billTotal}`,
        meta: {
          ...purchaseAuditMeta({
            purchaseNumber,
            supplierName: resolvedSupplierName,
            total: billTotal,
            paidAmount: purchase.paid_amount,
            status: purchase.status,
            payMethod: purchase.pay_method,
            itemCount: (() => {
              try {
                return JSON.parse(purchase.items || '[]').length;
              } catch {
                return undefined;
              }
            })(),
            notes: purchase.notes,
          }),
          items: linesAuditMeta(
            (() => {
              try {
                return JSON.parse(purchase.items || '[]');
              } catch {
                return [];
              }
            })()
          ),
        },
      });
      res.status(201).json(await mapPurchaseAsync(purchase, req.perms));
    } catch (error) {
      const msg = String(error.message || '');
      const status =
        error.statusCode ||
        (msg.includes('required') ||
        msg.includes('not found') ||
        msg.includes('Invalid') ||
        msg.includes('must be') ||
        msg.includes('whole number') ||
        msg.includes('Expiry') ||
        msg.includes('cannot exceed') ||
        msg.includes('exceeds remaining') ||
        msg.includes('not on this purchase order')
          ? 400
          : 500);
      res.status(status).json({ error: error.message });
    }
  });

  app.put('/api/purchases/:id', attachUser, requireAction('purchases.edit'), async (req, res) => {
    try {
      const { id } = req.params;
      const purchase = await commercialRepository.getPurchase(id);
      if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

      const purchaseBusinessDate = toDateKeyInTz(purchase.created_at, getShopTimezone());
      if (await isBusinessDateClosed(purchaseBusinessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot edit: ${purchaseBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      const linkedReturns = await commercialRepository.countPurchaseReturns(id);
      if (linkedReturns > 0) {
        return res.status(400).json({
          error: `Cannot edit: ${linkedReturns} purchase return(s) linked.`,
        });
      }

      const returnCredit = Number(await commercialRepository.purchaseReturnCredit(id)) || 0;
      const total = Number(purchase.total) || 0;
      const { notes, dueDate, paidAmount, payMethod, discount } = req.body || {};

      let nextDiscount = Number(purchase.discount) || 0;
      if (discount != null) {
        nextDiscount = Math.min(Math.max(0, Number(discount) || 0), Math.max(0, Number(purchase.subtotal) || 0));
        if (
          nextDiscount > (Number(purchase.discount) || 0) + 0.001 &&
          !canPerformAction(req.perms, 'discount.apply')
        ) {
          return res.status(403).json({ error: 'Discount permission required' });
        }
      }

      let nextPaid = Number(purchase.paid_amount) || 0;
      if (paidAmount != null) {
        nextPaid = Math.min(Math.max(0, Number(paidAmount) || 0), total);
      }

      const maxPayable = Math.max(0, Math.round((total - returnCredit) * 100) / 100);
      if (nextPaid > maxPayable + 0.001) {
        return res.status(400).json({
          error: `Paid amount cannot exceed net due (${maxPayable}) after returns credit`,
        });
      }

      if (nextPaid > (Number(purchase.paid_amount) || 0) + 0.001) {
        const payRows = await suppliersRepository.listPaymentAllocationRows(purchase.supplier_id || '');
        for (const pay of payRows) {
          const allocs = (() => {
            try {
              const p = JSON.parse(pay.allocations || '[]');
              return Array.isArray(p) ? p : [];
            } catch {
              return [];
            }
          })();
          if (allocs.some((a) => (a.purchaseId || a.purchase_id) === id)) {
            return res.status(400).json({
              error: `Cannot raise paid amount: supplier payment ${pay.payment_number} is allocated to this bill.`,
            });
          }
        }
      }

      const due =
        dueDate === null || dueDate === ''
          ? null
          : typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)
            ? dueDate
            : purchase.due_date;

      const status = purchasePayStatus(nextPaid, total, returnCredit);
      const nextPayMethod =
        nextPaid > 0.001
          ? normalizePurchasePayMethod(payMethod != null ? payMethod : purchase.pay_method)
          : normalizePurchasePayMethod(purchase.pay_method);

      const updated = await commercialRepository.updatePurchase(id, {
        notes: notes !== undefined ? notes || null : purchase.notes,
        due_date: dueDate !== undefined ? due : purchase.due_date,
        paid_amount: nextPaid,
        pay_method: nextPayMethod,
        discount: nextDiscount,
        status,
      });

      await writeAudit(req, {
        action: 'update',
        entity: 'purchase',
        entityId: id,
        summary: `Purchase ${purchase.purchase_number} updated`,
        meta: purchaseAuditMeta({
          purchaseNumber: purchase.purchase_number,
          supplierName: purchase.supplier_name,
          total: purchase.total,
          paidAmount: nextPaid,
          status,
          payMethod: nextPayMethod,
          notes: updated.notes,
        }),
      });

      res.json(await mapPurchaseAsync(updated, req.perms));
    } catch (error) {
      const msg = String(error.message || '');
      const status =
        msg.includes('Cannot') || msg.includes('linked') || msg.includes('allocated') ? 400 : 500;
      res.status(status).json({ error: error.message });
    }
  });

  app.delete('/api/purchases/:id', attachUser, requireAction('purchases.delete'), async (req, res) => {
    try {
      const { id } = req.params;
      const purchase = await commercialRepository.getPurchase(id);
      if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

      const purchaseBusinessDate = toDateKeyInTz(purchase.created_at, getShopTimezone());
      if (await isBusinessDateClosed(purchaseBusinessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot delete: ${purchaseBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      const linkedReturns = await commercialRepository.countPurchaseReturns(id);
      if (linkedReturns > 0) {
        return res.status(400).json({
          error: `Cannot delete: ${linkedReturns} purchase return(s) linked. Delete returns first.`,
        });
      }

      const payRows = await suppliersRepository.listPaymentAllocationRows(purchase.supplier_id || '');
      for (const pay of payRows) {
        const allocs = (() => {
          try {
            const p = JSON.parse(pay.allocations || '[]');
            return Array.isArray(p) ? p : [];
          } catch {
            return [];
          }
        })();
        if (allocs.some((a) => (a.purchaseId || a.purchase_id) === id)) {
          return res.status(400).json({
            error: `Cannot delete: supplier payment ${pay.payment_number} is allocated to this bill. Delete/reverse the payment first.`,
          });
        }
      }

      const items = JSON.parse(purchase.items || '[]');
      const batchMode = await stockService.isBatchInventoryEnabled();

      await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txCommercialRepository = createCommercialRepository(tx);
        for (const item of items) {
          const qty =
            item.receivedQty != null ? Number(item.receivedQty) || 0 : Number(item.quantity) || 0;
          const looseQty = Math.max(0, Number(item.looseQty) || 0);
          if ((qty <= 0 && looseQty <= 0) || !item.productId) continue;
          const product = await tx.products.findUnique({ where: { id: item.productId } });
          if (!product) {
            throw new Error(`Cannot reverse: item missing (${item.productName || item.productId})`);
          }
          const pack = resolveUnitsPerPack(product) || 0;
          if (batchMode) {
            if (!item.batchId) {
              throw new Error(
                `Cannot reverse ${product.name}: missing batch id (legacy bill — use Stock Adjust)`
              );
            }
            if (pack > 1) {
              await ops.deductTabletsFromBatch(item.batchId, qty * pack + looseQty, pack);
              await ops.syncProductFromBatches(item.productId);
            } else {
              const taken = await ops.reduceBatchStock(item.batchId, qty, { exact: true });
              if (taken !== qty) {
                throw new Error(
                  `Cannot reverse ${product.name}: batch qty short (need ${qty}, got ${taken})`
                );
              }
            }
          } else if (pack > 1) {
            const need = qty * pack + looseQty;
            const avail = productTabletsAvailable(product, pack);
            if (avail + 0.001 < need) {
              throw new Error(
                `Cannot reverse ${product.name}: stock short (need ${need} tabs, have ${avail})`
              );
            }
            await ops.deductTabletsFromProduct(product, need, pack);
          } else {
            const stock = Number(product.stock) || 0;
            if (stock + 0.001 < qty) {
              throw new Error(
                `Cannot reverse ${product.name}: stock short (need ${qty}, have ${stock})`
              );
            }
            await tx.products.update({
              where: { id: item.productId },
              data: { stock: stock - qty, updated_at: nowSqlText() },
            });
          }
        }
        await txCommercialRepository.deletePurchase(id);
      });

      await writeAudit(req, {
        action: 'delete',
        entity: 'purchase',
        entityId: id,
        summary: `Deleted purchase ${purchase.purchase_number}`,
        meta: purchaseAuditMeta({
          purchaseNumber: purchase.purchase_number,
          supplierName: purchase.supplier_name,
          total: purchase.total,
          paidAmount: purchase.paid_amount,
          status: purchase.status,
          payMethod: purchase.pay_method,
          notes: purchase.notes,
        }),
      });
      res.json({ message: 'Purchase deleted and stock reversed' });
    } catch (error) {
      const msg = String(error.message || '');
      const status =
        msg.includes('Cannot') ||
        msg.includes('linked') ||
        msg.includes('allocated') ||
        msg.includes('short') ||
        msg.includes('missing batch')
          ? 400
          : 500;
      res.status(status).json({ error: error.message });
    }
  });

}
