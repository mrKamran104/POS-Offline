function mapBatch(row) {
  return {
    id: row.id,
    productId: row.product_id,
    batchNo: row.batch_no || '',
    expiryDate: row.expiry_date || null,
    quantity: Number(row.quantity) || 0,
    looseQty: Number(row.loose_qty) || 0,
    costPrice: Number(row.cost_price) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Prisma-backed batches and stock-adjustment reads. */
export function createStockRepository(prisma) {
  return {
    async listBatches(productId, { inStockOnly = false } = {}) {
      const rows = await prisma.product_batches.findMany({
        where: {
          product_id: productId,
          ...(inStockOnly
            ? { OR: [{ quantity: { gt: 0 } }, { loose_qty: { gt: 0 } }] }
            : {}),
        },
        orderBy: [{ expiry_date: 'asc' }, { created_at: 'asc' }],
      });
      // Prisma sorts null first; legacy FEFO puts missing expiry last.
      rows.sort((a, b) => {
        const aMissing = !a.expiry_date;
        const bMissing = !b.expiry_date;
        if (aMissing !== bMissing) return aMissing ? 1 : -1;
        return (
          String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')) ||
          String(a.created_at || '').localeCompare(String(b.created_at || ''))
        );
      });
      return rows.map(mapBatch);
    },

    pruneEmptyBatches(productId) {
      return prisma.product_batches.deleteMany({
        where: {
          product_id: productId,
          quantity: { lte: 0 },
          OR: [{ loose_qty: null }, { loose_qty: { lte: 0 } }],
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
