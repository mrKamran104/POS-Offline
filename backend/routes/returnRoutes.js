/**
 * Sale returns and refunds.
 */
import { v4 as uuidv4 } from 'uuid';
import {
  canPerformAction,
  stripReturn,
} from '../permissions.js';
import {
  proportionalReturnTax,
  invoiceLineCogs,
  invoiceLineNetRevenue,
  prorateBillDiscount,
  proportionalLineDiscount,
  saleReturnGross,
} from '../reportHelpers.js';
import { returnAuditMeta, linesAuditMeta } from '../auditMeta.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';
import { shopRangeUtcSql } from '../utils/dateKey.js';
import { canAccessPage } from '../permissions.js';
import { nowSqlText } from '../utils/nowSqlText.js';
import { resolveUnitsPerPack, pickSaleUnit, saleQtyToTablets } from '../looseStock.js';
import { createSalesRepository } from '../repositories/salesRepository.js';

export function registerReturnRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  salesRepository,
  stockService,
  writeAudit,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
  mapInvoice,
}) {
  // ===================== RETURN ROUTES =====================

  function formatReturn(row, perms) {
    if (!row) return null;
    const mapped = {
      id: row.id,
      returnNumber: row.return_number,
      invoiceId: row.invoice_id,
      invoiceNumber: row.invoice_number,
      customerId: row.customer_id,
      customerName: row.customer_name,
      items: JSON.parse(row.items || '[]'),
      subtotal: row.subtotal,
      discount: Number(row.discount) || 0,
      tax: Number(row.tax) || 0,
      total: row.total,
      profitReversed: row.profit_reversed,
      notes: row.notes,
      createdAt: row.created_at,
    };
    return stripReturn(mapped, perms);
  }

  function ensureSoldLineIds(soldItems) {
    return (soldItems || []).map((item, index) => ({
      ...item,
      lineId: item.lineId || `legacy:${index}:${item.productId || 'x'}`,
    }));
  }

  /**
   * Returned qty maps: byLineId for new returns, byProductId for legacy rows without lineId.
   * Legacy productId totals are later FIFO-distributed across sold lines of that SKU.
   */
  async function getReturnedQtyMaps(invoiceId) {
    const rows = await salesRepository.getReturnsForInvoice(invoiceId);
    return getReturnedQtyMapsFromRows(rows);
  }

  function getReturnedQtyMapsFromRows(rows) {
    const byLineId = {};
    const byProductId = {};
    for (const row of rows) {
      const items = JSON.parse(row.items || '[]');
      for (const item of items) {
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) continue;
        if (item.lineId) {
          byLineId[item.lineId] = (byLineId[item.lineId] || 0) + qty;
        } else if (item.productId) {
          byProductId[item.productId] = (byProductId[item.productId] || 0) + qty;
        }
      }
    }
    return { byLineId, byProductId };
  }

  function alreadyReturnedForSoldLine(maps, soldLine, soldItems) {
    const lineIdPart = soldLine.lineId ? Number(maps.byLineId[soldLine.lineId]) || 0 : 0;
    const legacyTotal = Number(maps.byProductId[soldLine.productId]) || 0;
    if (legacyTotal <= 0) return lineIdPart;

    // FIFO-assign legacy (no lineId) returns across same-product lines.
    let remaining = legacyTotal;
    for (const line of soldItems) {
      if (line.productId !== soldLine.productId) continue;
      const explicit = line.lineId ? Number(maps.byLineId[line.lineId]) || 0 : 0;
      const room = Math.max(0, (Number(line.quantity) || 0) - explicit);
      const take = Math.min(remaining, room);
      remaining -= take;
      if (line.lineId === soldLine.lineId) {
        return explicit + take;
      }
    }
    return lineIdPart;
  }

  /** Flat map keyed by lineId (and productId when unique) for FE / summary. */
  async function getReturnedQtyByInvoice(invoiceId, soldItemsRaw) {
    let items = soldItemsRaw;
    if (!items) {
      const inv = await salesRepository.getInvoice(invoiceId);
      items = JSON.parse(inv?.items || '[]');
    }
    const soldItems = ensureSoldLineIds(items);
    const maps = await getReturnedQtyMaps(invoiceId);
    const returned = {};
    for (const line of soldItems) {
      const already = alreadyReturnedForSoldLine(maps, line, soldItems);
      if (line.lineId) returned[line.lineId] = already;
      // Keep productId key when this is the only line for that SKU (legacy FE).
      const same = soldItems.filter((s) => s.productId === line.productId);
      if (same.length === 1) {
        returned[line.productId] = already;
      }
    }
    return returned;
  }

  function getReturnedQtyFromRows(rows, soldItemsRaw) {
    const soldItems = ensureSoldLineIds(soldItemsRaw || []);
    const maps = getReturnedQtyMapsFromRows(rows);
    const returned = {};
    for (const line of soldItems) {
      const already = alreadyReturnedForSoldLine(maps, line, soldItems);
      if (line.lineId) returned[line.lineId] = already;
      const same = soldItems.filter((s) => s.productId === line.productId);
      if (same.length === 1) returned[line.productId] = already;
    }
    return returned;
  }

  function resolveSoldLine(soldItems, item) {
    if (item?.lineId) {
      const byId = soldItems.find((s) => s.lineId === item.lineId);
      if (byId) return byId;
    }
    if (item?.lineIndex != null && item.lineIndex !== '') {
      const idx = Number(item.lineIndex);
      if (Number.isInteger(idx) && idx >= 0 && soldItems[idx]) {
        if (item.productId && soldItems[idx].productId !== item.productId) {
          throw new Error(
            `Line ${idx} does not match product "${item.productName || item.productId}"`
          );
        }
        return soldItems[idx];
      }
    }
    const matches = soldItems.filter((s) => s.productId === item.productId);
    if (matches.length === 1) return matches[0];
    if (matches.length === 0) return null;
    throw new Error(
      `Ambiguous return for "${item.productName || item.productId}" — select a specific invoice line`
    );
  }

  // Returned quantities + return history for an invoice (Sales bill detail)
  app.get('/api/returns/invoice/:invoiceId', attachUser, async (req, res) => {
    try {
      if (
        !canAccessPage(req.perms, 'returns') &&
        !canPerformAction(req.perms, 'returns.create') &&
        !canAccessPage(req.perms, 'invoices')
      ) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const invoiceId = req.params.invoiceId;
      const invoice = await salesRepository.getInvoice(invoiceId);
      const soldItems = ensureSoldLineIds(JSON.parse(invoice?.items || '[]'));
      const rows = await salesRepository.getReturnsForInvoice(invoiceId);
      const returns = rows.map((r) => formatReturn(r, req.perms)).filter(Boolean);
      const returned = getReturnedQtyFromRows(rows, soldItems);
      const returnedTotal = Math.round(
        returns.reduce((s, r) => s + (Number(r.total) || 0), 0) * 100
      ) / 100;
      const returnedQty = soldItems.reduce(
        (s, line) => s + (Number(returned[line.lineId]) || 0),
        0
      );
      res.json({
        returned,
        returns,
        summary: {
          count: returns.length,
          returnedQty,
          returnedTotal,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get returns — array (legacy) or paged { items, total, summary } when paged=1 / limit set with paged
  app.get('/api/returns', attachUser, requirePage('returns', 'pos', 'analytics'), async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const invoiceId = String(req.query.invoiceId || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      if (!paged) {
        // Legacy shape for POSContext preload — capped so history can't unbounded-load.
        const UNPAGED_CAP = Math.min(5000, Math.max(1, Number(req.query.limit) || 2000));
        const rows = await salesRepository.listReturns({
          q,
          invoiceId,
          limit: UNPAGED_CAP,
          offset,
        });
        return res.json(rows.map((r) => formatReturn(r, req.perms)));
      }

      const [aggregates, rows] = await Promise.all([
        salesRepository.returnAggregates({ q, invoiceId }),
        salesRepository.listReturns({
          q,
          invoiceId,
          limit: limit || 50,
          offset,
        }),
      ]);
      const items = rows.map((r) => formatReturn(r, req.perms));
      res.json({
        items,
        total: Number(aggregates.count) || 0,
        limit: limit || 50,
        offset,
        summary: {
          count: Number(aggregates.count) || 0,
          refund: Number(aggregates.refund) || 0,
          lines: Number(aggregates.lines) || 0,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create return
  app.post('/api/returns', attachUser, requireAction('returns.create'), async (req, res) => {
    try {
      const { invoiceId, items, notes } = req.body;

      if (!invoiceId || !items?.length) {
        return res.status(400).json({ error: 'Invoice and at least one item are required' });
      }

      const shopTzForClose = getShopTimezone();
      const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
      if (await isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      const invoice = await salesRepository.getInvoice(invoiceId);
      if (!invoice) {
        return res.status(404).json({ error: 'Invoice not found' });
      }

      const soldItems = ensureSoldLineIds(JSON.parse(invoice.items || '[]'));
      const batchMode = await stockService.isBatchInventoryEnabled();
      const id = uuidv4();

      const { created, returnNumber } = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txSalesRepository = createSalesRepository(tx);

        // Re-validate returnable qty inside the TX so two concurrent returns
        // cannot both pass the same stale maxReturn check.
        const priorReturnRows = await tx.returns.findMany({ where: { invoice_id: invoiceId } });
        const returnedMaps = getReturnedQtyMapsFromRows(priorReturnRows);
        const returnItems = [];

        for (const item of items) {
          const sold = resolveSoldLine(soldItems, item);
          if (!sold) {
            throw new Error(`Product "${item.productName || item.productId}" was not on this invoice`);
          }

          const qty = Number(item.quantity);
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new Error('Return quantity must be greater than 0');
          }

          const alreadyReturned = alreadyReturnedForSoldLine(returnedMaps, sold, soldItems);
          const maxReturn = (Number(sold.quantity) || 0) - alreadyReturned;
          if (qty > maxReturn) {
            throw new Error(
              `Cannot return ${qty} of "${sold.productName}". Max returnable: ${maxReturn}`
            );
          }
          // Reserve in-maps for subsequent lines in this same request.
          // Move any FIFO-attributed legacy qty into byLineId so it is not
          // double-counted on the next same-SKU line.
          const explicitBefore = sold.lineId ? Number(returnedMaps.byLineId[sold.lineId]) || 0 : 0;
          const legacyPart = Math.max(0, alreadyReturned - explicitBefore);
          if (sold.lineId) {
            returnedMaps.byLineId[sold.lineId] = alreadyReturned + qty;
          }
          if (legacyPart > 0 && sold.productId) {
            returnedMaps.byProductId[sold.productId] = Math.max(
              0,
              (Number(returnedMaps.byProductId[sold.productId]) || 0) - legacyPart
            );
          } else if (!sold.lineId) {
            returnedMaps.byProductId[sold.productId] =
              (returnedMaps.byProductId[sold.productId] || 0) + qty;
          }

          const lineTotal = Math.round(sold.sellingPrice * qty * 100) / 100;
          const lineDisc = proportionalLineDiscount(sold, qty);
          returnItems.push({
            productId: sold.productId,
            productName: sold.productName,
            lineId: sold.lineId,
            quantity: qty,
            costPrice: sold.costPrice,
            sellingPrice: sold.sellingPrice,
            total: lineTotal,
            discount: lineDisc,
            saleUnit: sold.saleUnit,
            unitsPerPack: sold.unitsPerPack,
            // Exact restore slices filled below after restoreSaleReturn.
            batchAllocations: undefined,
            _alreadyReturned: alreadyReturned,
            _sold: sold,
          });
        }

        const subtotal = returnItems.reduce((sum, i) => sum + i.total, 0);
        const priorDisc = priorReturnRows.reduce((sum, r) => sum + (Number(r.discount) || 0), 0);
        const invItems = Array.isArray(invoice.items) ? invoice.items : [];
        const hasLineDisc = invItems.some((i) => (Number(i.discount) || 0) > 0.001);
        const lineDiscSum = Math.round(
          returnItems.reduce((sum, i) => sum + (Number(i.discount) || 0), 0) * 100
        ) / 100;
        const remainingBillDisc = Math.max(
          0,
          Math.round(((Number(invoice.discount) || 0) - priorDisc) * 100) / 100
        );
        const discount = hasLineDisc
          ? Math.min(lineDiscSum, remainingBillDisc, subtotal)
          : prorateBillDiscount(invoice.subtotal, invoice.discount, subtotal, priorDisc);
        const tax = proportionalReturnTax(invoice, subtotal);
        const total = Math.round((subtotal - discount + tax) * 100) / 100;
        // Per-line profit reversal (matches item-profit report), not a whole-invoice
        // proportional shortcut — a mixed-margin basket returning its low-margin line
        // must not reverse a high-margin share of profit it never actually had.
        const profitReversed = Math.round(
          returnItems.reduce((sum, i) => {
            const rev = invoiceLineNetRevenue(i, invoice);
            const cogs = invoiceLineCogs(i);
            return sum + (rev - cogs);
          }, 0) * 100
        ) / 100;

        const returnNumber = await txSalesRepository.nextReturnNumber();

        for (const item of returnItems) {
          const sold = item._sold;
          const already = item._alreadyReturned || 0;
          if (batchMode && sold) {
            item.batchAllocations = await ops.restoreSaleReturn(sold, item.quantity, already);
          } else {
            const productRow = await tx.products.findUnique({ where: { id: item.productId } });
            const pack = resolveUnitsPerPack(productRow) || Number(sold?.unitsPerPack) || 0;
            const saleUnit = pickSaleUnit(sold || item, productRow);
            if (pack > 1) {
              const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
              await ops.restoreTabletsToProduct(item.productId, tablets, pack);
            } else {
              await tx.products.update({
                where: { id: item.productId },
                data: { stock: { increment: item.quantity }, updated_at: nowSqlText() },
              });
            }
            item.batchAllocations = [];
          }
          delete item._sold;
          delete item._alreadyReturned;
        }

        const created = await txSalesRepository.createReturn({
          id,
          return_number: returnNumber,
          invoice_id: invoiceId,
          invoice_number: invoice.invoice_number,
          customer_id: invoice.customer_id,
          customer_name: invoice.customer_name,
          items: JSON.stringify(returnItems),
          subtotal,
          discount,
          tax,
          total,
          profit_reversed: profitReversed,
          notes: notes || null,
        });

        return { created, returnNumber };
      });

      await writeAudit(req, {
        action: 'create',
        entity: 'return',
        entityId: id,
        summary: `Return ${returnNumber} for ${invoice.invoice_number}`,
        meta: {
          ...returnAuditMeta({
            returnNumber,
            invoiceNumber: invoice.invoice_number,
            customerName: invoice.customer_name,
            total: created.total,
            itemCount: (() => {
              try {
                return JSON.parse(created.items || '[]').length;
              } catch {
                return undefined;
              }
            })(),
            notes: created.notes,
          }),
          items: linesAuditMeta(
            (() => {
              try {
                return JSON.parse(created.items || '[]');
              } catch {
                return [];
              }
            })()
          ),
        },
      });
      res.status(201).json(formatReturn(created, req.perms));
    } catch (error) {
      const status =
        /not on this invoice|greater than 0|Cannot return|closed business day|Insufficient|Ambiguous return|does not match/i.test(
          error.message
        )
          ? 400
          : 500;
      res.status(status).json({ error: error.message });
    }
  });

  // Delete return (admin reversal — removes stock again)
  app.delete('/api/returns/:id', attachUser, requireAction('returns.delete'), async (req, res) => {
    try {
      const { id } = req.params;
      const row = await salesRepository.getReturn(id);
      if (!row) {
        return res.status(404).json({ error: 'Return not found' });
      }

      const shopTz = getShopTimezone();
      const businessDate = toDateKeyInTz(row.created_at, shopTz);
      if (await isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      const items = JSON.parse(row.items || '[]');
      const batchMode = await stockService.isBatchInventoryEnabled();
      await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txSalesRepository = createSalesRepository(tx);
        for (const item of items) {
          const productRow = await tx.products.findUnique({ where: { id: item.productId } });
          const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
          const saleUnit = pickSaleUnit(item, productRow);
          const storedAllocs = Array.isArray(item.batchAllocations) ? item.batchAllocations : [];

          if (batchMode && storedAllocs.length > 0) {
            await ops.deductStoredAllocations(storedAllocs, item.productId);
            continue;
          }

          if (pack > 1) {
            const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
            if (batchMode) {
              try {
                await ops.deductTabletsFefo(item.productId, tablets, pack);
                await ops.syncProductFromBatches(item.productId);
              } catch {
                await ops.deductTabletsFromProduct(productRow, tablets, pack);
              }
            } else {
              await ops.deductTabletsFromProduct(productRow, tablets, pack);
            }
          } else if (batchMode) {
            try {
              await ops.deductFefo(item.productId, item.quantity);
            } catch {
              const result = await tx.products.updateMany({
                where: { id: item.productId, stock: { gte: item.quantity } },
                data: { stock: { decrement: item.quantity }, updated_at: nowSqlText() },
              });
              if (result.count === 0) {
                throw new Error(`Insufficient stock to reverse return for "${item.productName || item.productId}" — stock was reduced elsewhere since this return was made.`);
              }
            }
          } else {
            const result = await tx.products.updateMany({
              where: { id: item.productId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity }, updated_at: nowSqlText() },
            });
            if (result.count === 0) {
              throw new Error(`Insufficient stock to reverse return for "${item.productName || item.productId}" — stock was reduced elsewhere since this return was made.`);
            }
          }
        }

        await txSalesRepository.deleteReturn(id);
      });

      await writeAudit(req, {
        action: 'delete',
        entity: 'return',
        entityId: id,
        summary: `Deleted return ${row.return_number}`,
        meta: returnAuditMeta({
          returnNumber: row.return_number,
          invoiceNumber: row.invoice_number,
          customerName: row.customer_name,
          total: row.total,
          notes: row.notes,
        }),
      });
      res.json({ message: 'Return deleted successfully' });
    } catch (error) {
      const status = /insufficient stock/i.test(error.message) ? 400 : 500;
      res.status(status).json({ error: error.message });
    }
  });

}
