import { mapBatchRow } from '../batchInventory.js';
import { resolveUnitsPerPack } from '../looseStock.js';

/** Prisma-backed batches and stock-adjustment reads. */
export function createStockRepository(prisma) {
  return {
    async listBatches(productId, { inStockOnly = false } = {}) {
      const product = await prisma.products.findUnique({ where: { id: productId } });
      const pack = resolveUnitsPerPack(product) || 0;
      const rows = await prisma.product_batches.findMany({
        where: {
          product_id: productId,
          ...(inStockOnly ? { quantity: { gt: 0 } } : {}),
        },
        orderBy: [{ expiry_date: 'asc' }, { created_at: 'asc' }],
      });
      rows.sort((a, b) => {
        const aMissing = !a.expiry_date;
        const bMissing = !b.expiry_date;
        if (aMissing !== bMissing) return aMissing ? 1 : -1;
        return (
          String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')) ||
          String(a.created_at || '').localeCompare(String(b.created_at || ''))
        );
      });
      return rows.map((row) => mapBatchRow(row, pack));
    },

    pruneEmptyBatches(productId) {
      return prisma.product_batches.deleteMany({
        where: {
          product_id: productId,
          quantity: { lte: 0 },
        },
      });
    },

    listStockAdjustments() {
      return prisma.stock_adjustments.findMany({
        orderBy: { created_at: 'desc' },
      });
    },
  };
}
