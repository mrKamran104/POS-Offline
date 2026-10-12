import { queryRaw } from '../utils/rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function buildProductSearch({ q = '', category = '' } = {}) {
  const where = [];
  const params = [];

  if (q) {
    where.push(
      `(LOWER(COALESCE(name,'')) LIKE LOWER(?) OR LOWER(COALESCE(sku,'')) LIKE LOWER(?)
        OR LOWER(COALESCE(barcode,'')) LIKE LOWER(?)
        OR LOWER(COALESCE(barcode_alt,'')) LIKE LOWER(?)
        OR LOWER(COALESCE(company,'')) LIKE LOWER(?)
        OR LOWER(COALESCE(generic_name,'')) LIKE LOWER(?)
        OR LOWER(COALESCE(pack_size,'')) LIKE LOWER(?)
        OR LOWER(COALESCE(location,'')) LIKE LOWER(?))`
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like, like, like, like);
  }
  if (category && category !== 'all') {
    where.push(`LOWER(COALESCE(category,'')) = LOWER(?)`);
    params.push(category);
  }
  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

/**
 * Prisma-backed product master persistence (catalog / facets / CRUD).
 * Stock mutation helpers (batches and FEFO) live in stockService.js.
 */
export function createProductsRepository(prisma) {
  return {
    getById(id) {
      return prisma.products.findUnique({ where: { id } });
    },

    getBySku(sku) {
      return prisma.products.findUnique({ where: { sku } });
    },

    async findBarcodeClash(code, excludeId = null) {
      const c = String(code || '').trim();
      if (!c) return null;
      const rows = excludeId
        ? await queryRaw(
            prisma,
            `SELECT sku FROM products WHERE (barcode = ? OR barcode_alt = ?) AND id != ? LIMIT 1`,
            c,
            c,
            excludeId
          )
        : await queryRaw(
            prisma,
            `SELECT sku FROM products WHERE barcode = ? OR barcode_alt = ? LIMIT 1`,
            c,
            c
          );
      return rows[0] || null;
    },

    async listDistinctCategories() {
      const rows = await queryRaw(
        prisma,
        `SELECT DISTINCT category AS category FROM products
         WHERE category IS NOT NULL AND TRIM(category) != ''
         ORDER BY LOWER(category)`
      );
      return rows.map((r) => r.category);
    },

    async listDistinctCompanies() {
      const rows = await queryRaw(
        prisma,
        `SELECT DISTINCT company AS company FROM products
         WHERE company IS NOT NULL AND TRIM(company) != ''
         ORDER BY LOWER(company)`
      );
      return rows.map((r) => r.company);
    },

    async list({ q = '', category = '', limit = null, offset = 0 } = {}) {
      const { whereSql, params } = buildProductSearch({ q, category });
      const orderSql = 'ORDER BY created_at DESC';
      if (limit == null) {
        return queryRaw(prisma, `SELECT * FROM products ${whereSql} ${orderSql}`, ...params);
      }
      return queryRaw(
        prisma,
        `SELECT * FROM products ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      );
    },

    async count({ q = '', category = '' } = {}) {
      const { whereSql, params } = buildProductSearch({ q, category });
      const rows = await queryRaw(
        prisma,
        `SELECT COUNT(*) AS c FROM products ${whereSql}`,
        ...params
      );
      return Number(rows[0]?.c) || 0;
    },

    create(data) {
      return prisma.products.create({ data });
    },

    update(id, data) {
      return prisma.products.update({
        where: { id },
        data: {
          ...data,
          updated_at: nowSqlText(),
        },
      });
    },

    async setUnitsPerPack(productId, pack) {
      if (!(pack > 0)) return;
      await prisma.products.update({
        where: { id: productId },
        data: { units_per_pack: pack, updated_at: nowSqlText() },
      });
    },

    delete(id) {
      return prisma.products.delete({ where: { id } });
    },

    async deleteBatches(productId) {
      return prisma.product_batches.deleteMany({ where: { product_id: productId } });
    },

    async deleteStockAdjustments(productId) {
      return prisma.stock_adjustments.deleteMany({ where: { product_id: productId } });
    },

    async countJsonItemRefs(productId) {
      const needle = `%"productId":"${productId}"%`;
      const countLike = async (table) => {
        try {
          const rows = await queryRaw(
            prisma,
            `SELECT COUNT(*) AS c FROM ${table} WHERE items LIKE ?`,
            needle
          );
          return Number(rows[0]?.c) || 0;
        } catch {
          return 0;
        }
      };
      const [
        invoices,
        returns,
        purchases,
        purchaseReturns,
        quotations,
        heldBills,
        stockAdjustments,
      ] = await Promise.all([
        countLike('invoices'),
        countLike('returns'),
        countLike('purchases'),
        countLike('purchase_returns'),
        countLike('quotations'),
        countLike('held_bills'),
        prisma.stock_adjustments
          .count({ where: { product_id: productId } })
          .catch(() => 0),
      ]);
      return {
        invoices,
        returns,
        purchases,
        purchaseReturns,
        quotations,
        heldBills,
        stockAdjustments,
      };
    },

    transaction(fn) {
      return prisma.$transaction(fn);
    },

    /**
     * Wipe the product catalog when the shop has no sales/purchases history
     * and no on-hand stock (test import cleanup).
     */
    async clearCatalogIfEmptyShop() {
      const countTable = async (table) => {
        try {
          const rows = await queryRaw(prisma, `SELECT COUNT(*) AS c FROM ${table}`);
          return Number(rows[0]?.c) || 0;
        } catch {
          return 0;
        }
      };
      const [
        invoices,
        returns,
        purchases,
        purchaseReturns,
        quotations,
        heldBills,
        purchaseOrders,
        withStock,
        productCount,
      ] = await Promise.all([
        countTable('invoices'),
        countTable('returns'),
        countTable('purchases'),
        countTable('purchase_returns'),
        countTable('quotations'),
        countTable('held_bills'),
        countTable('purchase_orders'),
        queryRaw(prisma, 'SELECT COUNT(*) AS c FROM products WHERE COALESCE(stock, 0) > 0').then(
          (rows) => Number(rows[0]?.c) || 0
        ),
        queryRaw(prisma, 'SELECT COUNT(*) AS c FROM products').then(
          (rows) => Number(rows[0]?.c) || 0
        ),
      ]);

      const blockers = [];
      if (invoices) blockers.push(`invoices=${invoices}`);
      if (returns) blockers.push(`returns=${returns}`);
      if (purchases) blockers.push(`purchases=${purchases}`);
      if (purchaseReturns) blockers.push(`purchase_returns=${purchaseReturns}`);
      if (quotations) blockers.push(`quotations=${quotations}`);
      if (heldBills) blockers.push(`held_bills=${heldBills}`);
      if (purchaseOrders) blockers.push(`purchase_orders=${purchaseOrders}`);
      if (withStock) blockers.push(`products_with_stock=${withStock}`);

      if (blockers.length) {
        const err = new Error(
          `Cannot clear catalog: shop is not empty (${blockers.join(', ')}). Delete history or zero stock first.`
        );
        err.code = 'CATALOG_NOT_EMPTY';
        throw err;
      }

      if (!productCount) {
        return { deleted: 0 };
      }

      // stock_adjustments FK is ON DELETE NO ACTION; batches cascade from products.
      await prisma.$transaction(
        async (tx) => {
          await tx.stock_adjustments.deleteMany({});
          await tx.product_batches.deleteMany({});
          await tx.products.deleteMany({});
        },
        { timeout: 600_000 }
      );

      return { deleted: productCount };
    },
  };
}
