import { randomUUID } from 'node:crypto';
import { queryRaw } from '../rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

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

function mapUnit(row) {
  return {
    id: row.id,
    productId: row.product_id,
    imei: row.imei,
    serial: row.serial || '',
    status: row.status || 'in_stock',
    costPrice: Number(row.cost_price) || 0,
    purchaseId: row.purchase_id || undefined,
    invoiceId: row.invoice_id || undefined,
    soldAt: row.sold_at || undefined,
    createdAt: row.created_at,
    productName: row.product_name || undefined,
    productSku: row.product_sku || undefined,
  };
}

/** Prisma-backed batches, IMEI units, and stock-adjustment reads. */
export function createStockRepository(prisma) {
  async function syncImeiStock(productId) {
    const stock = await prisma.product_units.count({
      where: { product_id: productId, status: 'in_stock' },
    });
    await prisma.products.update({
      where: { id: productId },
      data: {
        stock,
        loose_qty: 0,
        updated_at: nowSqlText(),
      },
    });
    return stock;
  }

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

    async findUnitByImei(imei) {
      const rows = await queryRaw(
        prisma,
        `SELECT u.*, p.name AS product_name, p.sku AS product_sku, p.track_imei
         FROM product_units u
         JOIN products p ON p.id = u.product_id
         WHERE u.imei = ?
         LIMIT 1`,
        imei
      );
      return rows[0] ? mapUnit(rows[0]) : null;
    },

    async listUnits(productId, { status } = {}) {
      const rows = await prisma.product_units.findMany({
        where: {
          product_id: productId,
          ...(status ? { status } : {}),
        },
        orderBy: { created_at: 'desc' },
      });
      return rows.map(mapUnit);
    },

    async getUnit(unitId) {
      const row = await prisma.product_units.findUnique({ where: { id: unitId } });
      return row ? mapUnit(row) : null;
    },

    async addUnit({ productId, imei, serial, costPrice }) {
      return prisma.$transaction(async (tx) => {
        const product = await tx.products.findUnique({ where: { id: productId } });
        if (!product) throw new Error('Item not found');
        if (!Number(product.track_imei)) {
          throw new Error('This item does not track IMEI — turn on Track IMEI first');
        }
        const clash = await tx.product_units.findUnique({ where: { imei } });
        if (clash) throw new Error(`IMEI ${imei} already exists in stock`);
        const created = await tx.product_units.create({
          data: {
            id: randomUUID(),
            product_id: productId,
            imei,
            serial: String(serial || '').trim(),
            status: 'in_stock',
            cost_price:
              costPrice != null && Number.isFinite(Number(costPrice))
                ? Number(costPrice)
                : Number(product.cost_price) || 0,
          },
        });
        const stock = await tx.product_units.count({
          where: { product_id: productId, status: 'in_stock' },
        });
        await tx.products.update({
          where: { id: productId },
          data: { stock, loose_qty: 0, updated_at: nowSqlText() },
        });
        return mapUnit(created);
      });
    },

    async deleteUnit(unitId) {
      return prisma.$transaction(async (tx) => {
        const row = await tx.product_units.findUnique({ where: { id: unitId } });
        if (!row) throw new Error('IMEI unit not found');
        if (row.status !== 'in_stock') {
          throw new Error('Only in-stock IMEI units can be removed');
        }
        await tx.product_units.delete({ where: { id: unitId } });
        const stock = await tx.product_units.count({
          where: { product_id: row.product_id, status: 'in_stock' },
        });
        await tx.products.update({
          where: { id: row.product_id },
          data: { stock, loose_qty: 0, updated_at: nowSqlText() },
        });
        return row;
      });
    },

    syncImeiStock,

    listStockAdjustments() {
      return prisma.stock_adjustments.findMany({
        orderBy: { created_at: 'desc' },
      });
    },
  };
}
