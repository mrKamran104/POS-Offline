/**
 * Shared stock restore / deduct helpers for invoice delete and modify.
 */
import { v4 as uuidv4 } from 'uuid';
import { resolveUnitsPerPack, saleQtyToTablets, pickSaleUnit, asStockPcs } from '../looseStock.js';
import { nowSqlText } from '../utils/nowSqlText.js';
import { executeRaw } from '../utils/rawSql.js';

export async function restoreInvoiceItemsStock(items, ops, batchMode, tx) {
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
        const tablets = asStockPcs(saleQtyToTablets(item.quantity, saleUnit, pack));
        await ops.restoreTabletsToProduct(item.productId, tablets, pack);
      } else {
        const add = asStockPcs(item.quantity);
        await executeRaw(
          tx,
          `UPDATE products SET stock = ROUND(COALESCE(stock, 0)) + ?, updated_at = ? WHERE id = ?`,
          add,
          nowSqlText(),
          item.productId
        );
      }
    }
  }
}

export async function deductAndStoreInvoiceItems({
  items,
  ops,
  tx,
  batchMode,
  overrideLines = [],
}) {
  const storedItems = [];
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
        // Raw update heals fractional legacy stock (Prisma Int rejects 262.5).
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
      storedItems.push(storedLine);
    }
  }
  return storedItems;
}
