/**
 * Purchase returns (supplier credit / stock-out).
 */
import { v4 as uuidv4 } from 'uuid';
import { canPerformAction } from '../permissions.js';
import { isMissingExpiry } from '../expiry.js';
import { resolveUnitsPerPack, productTabletsAvailable, asStockPcs } from '../looseStock.js';
import { executeRaw } from '../utils/rawSql.js';
import { createCommercialRepository } from '../repositories/commercialRepository.js';
import { linePurchaseAmount, purchasePayStatus } from '../services/supplierPayables.js';
import { nowSqlText } from '../utils/nowSqlText.js';
import { shopTodayKey } from '../utils/dateKey.js';
import { prorateBillDiscount, proportionalReturnTax, proportionalLineTax } from '../reportHelpers.js';

export function registerPurchaseReturnRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  commercialRepository,
  stockService,
  productsRepository,
  writeAudit,
  getShopTimezone,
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
      tax: Number(row.tax) || 0,
      total: row.total || 0,
      notes: row.notes || undefined,
      createdAt: row.created_at,
    };
  }

  // ---------- Purchase returns ----------
  app.get('/api/purchase-returns', attachUser, requirePage('purchaseReturns'), async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const purchaseId = String(req.query.purchaseId || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';
      const { rows, total } = await commercialRepository.listPurchaseReturnsSearch({
        q: purchaseId ? '' : q,
        purchaseId,
        limit: paged ? limit || 100 : undefined,
        offset,
        paged,
      });
      if (!paged) {
        return res.json(rows.map((r) => mapPurchaseReturn(r, req.perms)));
      }
      res.json({
        items: rows.map((r) => mapPurchaseReturn(r, req.perms)),
        total,
        limit: limit || 100,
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
        let matchLine = null;
        if (purchaseId && purchaseItems.length) {
          matchLine =
            purchaseItems.find(
              (it) =>
                it.productId === item.productId &&
                (effectiveBatchId
                  ? String(it.batchId || '') === String(effectiveBatchId)
                  : true)
            ) || purchaseItems.find((it) => it.productId === item.productId);
        }
        let tradePrice = matchLine ? Number(matchLine.tradePrice) : 0;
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
        const lineTax = matchLine ? proportionalLineTax(matchLine, lineTotal) : 0;
        subtotal += lineTotal;
        normalized.push({
          productId: product.id,
          productName: item.productName || product.name,
          sku: item.sku || product.sku,
          quantity: qty,
          looseQty,
          tradePrice,
          total: lineTotal,
          tax: lineTax,
          taxRatePercent:
            matchLine && Number(matchLine.taxRatePercent) > 0
              ? Number(matchLine.taxRatePercent)
              : undefined,
          batchId: effectiveBatchId || undefined,
          batchNo: effectiveBatchId ? item.batchNo || undefined : undefined,
          expiryDate: item.expiryDate || undefined,
          unitsPerPack: pack > 1 ? pack : undefined,
        });
      }

      if (normalized.length === 0) {
        return res.status(400).json({ error: 'Enter pack qty or loose pieces to return' });
      }
      if (!resolvedSupplierId) {
        return res.status(400).json({ error: 'Supplier required for purchase return (payables credit)' });
      }
      subtotal = Math.round(subtotal * 1000) / 1000;

      // Prorate bill discount; GST from line taxes when present, else legacy bill tax share
      let discount = 0;
      let taxAmt = 0;
      if (purchaseRow) {
        const priorDisc = priorReturns.reduce((sum, r) => sum + (Number(r.discount) || 0), 0);
        discount = prorateBillDiscount(
          purchaseRow.subtotal,
          purchaseRow.discount,
          subtotal,
          priorDisc
        );
        const priorTax = priorReturns.reduce((sum, r) => sum + (Number(r.tax) || 0), 0);
        const lineTaxSum = normalized.reduce((s, it) => s + (Number(it.tax) || 0), 0);
        const purchaseHasLineTax = purchaseItems.some((it) => (Number(it.tax) || 0) > 0);
        if (purchaseHasLineTax) {
          taxAmt = lineTaxSum;
        } else {
          taxAmt = proportionalReturnTax(purchaseRow, subtotal);
        }
        const purchaseTax = Math.max(0, Number(purchaseRow.tax) || 0);
        taxAmt = Math.min(taxAmt, Math.max(0, Math.round((purchaseTax - priorTax) * 100) / 100));
      }
      const total = Math.max(0, Math.round((subtotal - discount + taxAmt) * 1000) / 1000);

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
          tax: taxAmt,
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
            await ops.deductTabletsFromProduct(product, asStockPcs(needTabs), pack);
          } else {
            const deductQty = asStockPcs(qty);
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
              throw new Error(`Insufficient stock for ${product.name}`);
            }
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
                await ops.restoreTabletsToProduct(
                  item.productId,
                  asStockPcs(qty * pack + looseQty),
                  pack
                );
              } else {
                await executeRaw(
                  tx,
                  `UPDATE products SET stock = ROUND(COALESCE(stock, 0)) + ?, updated_at = ? WHERE id = ?`,
                  asStockPcs(qty),
                  nowSqlText(),
                  item.productId
                );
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

}
