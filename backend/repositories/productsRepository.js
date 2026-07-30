import { queryRaw } from '../rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function buildProductSearch({ q = '', category = '', itemType = '' } = {}) {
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
        OR LOWER(COALESCE(location,'')) LIKE LOWER(?)
        OR LOWER(COALESCE(model_key,'')) LIKE LOWER(?)
        OR EXISTS (
          SELECT 1 FROM product_units u
          WHERE u.product_id = products.id AND LOWER(COALESCE(u.imei,'')) LIKE LOWER(?)
        ))`
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like, like, like, like, like, like);
  }
  if (category && category !== 'all') {
    where.push(`LOWER(COALESCE(category,'')) = LOWER(?)`);
    params.push(category);
  }
  const type = String(itemType || '').trim().toLowerCase();
  if (type === 'phone') {
    where.push('track_imei = 1');
  } else if (type === 'accessory') {
    where.push('(track_imei = 0 OR track_imei IS NULL)');
  }

  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

/**
 * Prisma-backed product master persistence (catalog / facets / CRUD).
 * Stock mutation helpers (batches, FEFO, IMEI sell) live in stockService.js.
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

    async listDistinctModelKeys() {
      const rows = await queryRaw(
        prisma,
        `SELECT DISTINCT model_key AS model_key FROM products
         WHERE model_key IS NOT NULL AND TRIM(model_key) != ''
         ORDER BY LOWER(model_key)`
      );
      return rows.map((r) => r.model_key);
    },

    async list({ q = '', category = '', itemType = '', limit = null, offset = 0 } = {}) {
      const { whereSql, params } = buildProductSearch({ q, category, itemType });
      const orderSql = 'ORDER BY created_at DESC';
      if (limit == null) {
        return queryRaw(
          prisma,
          `SELECT * FROM products ${whereSql} ${orderSql} LIMIT 5000`,
          ...params
        );
      }
      return queryRaw(
        prisma,
        `SELECT * FROM products ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      );
    },

    async count({ q = '', category = '', itemType = '' } = {}) {
      const { whereSql, params } = buildProductSearch({ q, category, itemType });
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

    async deleteUnits(productId) {
      return prisma.product_units.deleteMany({ where: { product_id: productId } });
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
  };
}
