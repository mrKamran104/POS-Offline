import { phoneLookupVariants, PHONE_DIGITS_SQL } from '../utils/phoneNormalize.js';
import { queryRaw } from '../utils/rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function buildSupplierSearch(q, tableAlias = '') {
  const col = (name) => (tableAlias ? `${tableAlias}.${name}` : name);
  const term = String(q || '').trim();
  if (!term) return { whereSql: '', params: [] };
  const like = `%${term}%`;
  const digitsOnly = term.replace(/\D/g, '');
  if (digitsOnly) {
    return {
      whereSql: `WHERE (
        LOWER(COALESCE(${col('name')},'')) LIKE LOWER(?)
        OR ${col('phone')} LIKE ?
        OR REPLACE(REPLACE(REPLACE(COALESCE(${col('phone')},''), '-', ''), ' ', ''), '+', '') LIKE ?
        OR LOWER(COALESCE(${col('email')},'')) LIKE LOWER(?)
        OR LOWER(COALESCE(${col('company')},'')) LIKE LOWER(?)
        OR LOWER(COALESCE(${col('address')},'')) LIKE LOWER(?)
        OR LOWER(COALESCE(${col('notes')},'')) LIKE LOWER(?)
      )`,
      params: [like, like, `%${digitsOnly}%`, like, like, like, like],
    };
  }
  return {
    whereSql: `WHERE (
      LOWER(COALESCE(${col('name')},'')) LIKE LOWER(?)
      OR ${col('phone')} LIKE ?
      OR LOWER(COALESCE(${col('email')},'')) LIKE LOWER(?)
      OR LOWER(COALESCE(${col('company')},'')) LIKE LOWER(?)
      OR LOWER(COALESCE(${col('address')},'')) LIKE LOWER(?)
      OR LOWER(COALESCE(${col('notes')},'')) LIKE LOWER(?)
    )`,
    params: [like, like, like, like, like, like],
  };
}

/**
 * Prisma-backed suppliers + supplier_payments (+ related purchase lookups for AP).
 */
export function createSuppliersRepository(prisma) {
  return {
    getById(id) {
      return prisma.suppliers.findUnique({ where: { id } });
    },

    listOrderedByName() {
      return prisma.suppliers.findMany({ orderBy: { name: 'asc' } });
    },

    async list({ q = '', limit = null, offset = 0 } = {}) {
      const { whereSql, params } = buildSupplierSearch(q);
      const orderSql = 'ORDER BY name ASC';
      if (limit == null) {
        return queryRaw(prisma, `SELECT * FROM suppliers ${whereSql} ${orderSql}`, ...params);
      }
      return queryRaw(
        prisma,
        `SELECT * FROM suppliers ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      );
    },

    async count({ q = '' } = {}) {
      const { whereSql, params } = buildSupplierSearch(q);
      const rows = await queryRaw(
        prisma,
        `SELECT COUNT(*) AS c FROM suppliers ${whereSql}`,
        ...params
      );
      return Number(rows[0]?.c) || 0;
    },

    async summaryWithPurchases({ q = '' } = {}) {
      const { whereSql, params } = buildSupplierSearch(q, 's');
      const rows = await queryRaw(
        prisma,
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN pur.bills > 0 THEN 1 ELSE 0 END), 0) AS withPurchases,
           COALESCE(SUM(pur.amount), 0) AS totalPurchases
         FROM suppliers s
         LEFT JOIN (
           SELECT supplier_id,
                  COUNT(*) AS bills,
                  COALESCE(SUM(total), 0) AS amount
           FROM purchases
           WHERE supplier_id IS NOT NULL AND supplier_id != ''
           GROUP BY supplier_id
         ) pur ON pur.supplier_id = s.id
         ${whereSql}`,
        ...params
      );
      const agg = rows[0] || {};
      return {
        total: Number(agg.total) || 0,
        withPurchases: Number(agg.withPurchases) || 0,
        totalPurchases: Number(agg.totalPurchases) || 0,
      };
    },

    create(data) {
      return prisma.suppliers.create({ data });
    },

    update(id, data) {
      return prisma.suppliers.update({
        where: { id },
        data: {
          ...data,
          updated_at: nowSqlText(),
        },
      });
    },

    delete(id) {
      return prisma.suppliers.delete({ where: { id } });
    },

    async phoneTaken(phone, excludeId = null) {
      const variants = phoneLookupVariants(phone);
      if (!variants.length) return false;
      const placeholders = variants.map(() => '?').join(',');
      const params = [...variants];
      let sql = `SELECT id FROM suppliers WHERE ${PHONE_DIGITS_SQL} IN (${placeholders})`;
      if (excludeId) {
        sql += ' AND id != ?';
        params.push(excludeId);
      }
      sql += ' LIMIT 1';
      const rows = await queryRaw(prisma, sql, ...params);
      return rows.length > 0;
    },

    async ledgerActivityIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (!unique.length) return new Set();
      const ph = unique.map(() => '?').join(',');
      const rows = await queryRaw(
        prisma,
        `SELECT supplier_id AS id FROM purchases WHERE supplier_id IN (${ph})
         UNION SELECT supplier_id FROM purchase_returns WHERE supplier_id IN (${ph})
         UNION SELECT supplier_id FROM supplier_payments WHERE supplier_id IN (${ph})`,
        ...unique,
        ...unique,
        ...unique
      );
      return new Set(rows.map((r) => r.id).filter(Boolean));
    },

    async unpaidBySupplierIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (!unique.length) return [];
      const ph = unique.map(() => '?').join(',');
      return queryRaw(
        prisma,
        `SELECT supplier_id AS sid, COALESCE(SUM(total - COALESCE(paid_amount, 0)), 0) AS t
         FROM purchases WHERE supplier_id IN (${ph})
         GROUP BY supplier_id`,
        ...unique
      );
    },

    async returnsSumBySupplierIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (!unique.length) return [];
      const ph = unique.map(() => '?').join(',');
      return queryRaw(
        prisma,
        `SELECT supplier_id AS sid, COALESCE(SUM(total), 0) AS t
         FROM purchase_returns WHERE supplier_id IN (${ph})
         GROUP BY supplier_id`,
        ...unique
      );
    },

    async listPaymentAmountRowsForIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (!unique.length) return [];
      const ph = unique.map(() => '?').join(',');
      return queryRaw(
        prisma,
        `SELECT supplier_id AS sid, amount, allocations
         FROM supplier_payments WHERE supplier_id IN (${ph})`,
        ...unique
      );
    },

    async purchaseAggForIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (!unique.length) return [];
      const ph = unique.map(() => '?').join(',');
      return queryRaw(
        prisma,
        `SELECT supplier_id as sid,
                COUNT(*) as bills,
                COALESCE(SUM(total), 0) as amount,
                MAX(created_at) as lastAt
         FROM purchases
         WHERE supplier_id IN (${ph})
         GROUP BY supplier_id`,
        ...unique
      );
    },

    async findByNameInsensitive(name, excludeId = null) {
      const rows = excludeId
        ? await queryRaw(
            prisma,
            `SELECT id FROM suppliers WHERE lower(name) = lower(?) AND id != ? LIMIT 1`,
            name,
            excludeId
          )
        : await queryRaw(
            prisma,
            `SELECT id FROM suppliers WHERE lower(name) = lower(?) LIMIT 1`,
            name
          );
      return rows[0] || null;
    },

    async hasLedgerActivity(supplierId) {
      const [purchases, returns, payments] = await Promise.all([
        prisma.purchases.count({ where: { supplier_id: supplierId } }),
        prisma.purchase_returns.count({ where: { supplier_id: supplierId } }),
        prisma.supplier_payments.count({ where: { supplier_id: supplierId } }),
      ]);
      return purchases > 0 || returns > 0 || payments > 0;
    },

    async deleteBlockers(supplierId) {
      const [purchaseCount, returnCount, paymentCount] = await Promise.all([
        prisma.purchases.count({ where: { supplier_id: supplierId } }),
        prisma.purchase_returns.count({ where: { supplier_id: supplierId } }),
        prisma.supplier_payments.count({ where: { supplier_id: supplierId } }),
      ]);
      return { purchaseCount, returnCount, paymentCount };
    },

    async syncRelatedSupplierNames(supplierId, name) {
      await prisma.$transaction([
        prisma.purchases.updateMany({
          where: { supplier_id: supplierId },
          data: { supplier_name: name },
        }),
        prisma.purchase_returns.updateMany({
          where: { supplier_id: supplierId },
          data: { supplier_name: name },
        }),
        prisma.supplier_payments.updateMany({
          where: { supplier_id: supplierId },
          data: { supplier_name: name },
        }),
      ]);
    },

    async purchaseAggBySupplier() {
      const rows = await queryRaw(
        prisma,
        `SELECT supplier_id as sid,
                COUNT(*) as bills,
                COALESCE(SUM(total), 0) as amount,
                MAX(created_at) as lastAt
         FROM purchases
         WHERE supplier_id IS NOT NULL AND supplier_id != ''
         GROUP BY supplier_id`
      );
      return rows;
    },

    async sumPurchasesGross(supplierId) {
      const rows = await queryRaw(
        prisma,
        `SELECT COALESCE(SUM(total), 0) as t FROM purchases WHERE supplier_id = ?`,
        supplierId
      );
      return Number(rows[0]?.t) || 0;
    },

    async sumPurchasesUnpaid(supplierId) {
      const rows = await queryRaw(
        prisma,
        `SELECT COALESCE(SUM(total - COALESCE(paid_amount, 0)), 0) as t
         FROM purchases WHERE supplier_id = ?`,
        supplierId
      );
      return Number(rows[0]?.t) || 0;
    },

    async sumPurchaseReturns(supplierId) {
      const rows = await queryRaw(
        prisma,
        `SELECT COALESCE(SUM(total), 0) as t FROM purchase_returns WHERE supplier_id = ?`,
        supplierId
      );
      return Number(rows[0]?.t) || 0;
    },

    async sumOrphanPurchaseReturns(supplierId) {
      const rows = await queryRaw(
        prisma,
        `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns
         WHERE supplier_id = ? AND (purchase_id IS NULL OR purchase_id = '')`,
        supplierId
      );
      return Number(rows[0]?.t) || 0;
    },

    async purchaseReturnCredit(purchaseId) {
      if (!purchaseId) return 0;
      const rows = await queryRaw(
        prisma,
        `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns WHERE purchase_id = ?`,
        purchaseId
      );
      return Math.round((Number(rows[0]?.t) || 0) * 100) / 100;
    },

    listPurchasesForSupplier(supplierId, { order = 'asc' } = {}) {
      return prisma.purchases.findMany({
        where: { supplier_id: supplierId },
        orderBy: { created_at: order },
      });
    },

    listPurchasesForAllocation(supplierId) {
      return queryRaw(
        prisma,
        `SELECT id, purchase_number, total, paid_amount, due_date, created_at
         FROM purchases WHERE supplier_id = ?
         ORDER BY COALESCE(due_date, created_at) ASC, created_at ASC, purchase_number ASC`,
        supplierId
      );
    },

    getPurchase(id) {
      return prisma.purchases.findUnique({ where: { id } });
    },

    async setPurchasePaid(purchaseId, paid, status) {
      return prisma.purchases.update({
        where: { id: purchaseId },
        data: { paid_amount: paid, status },
      });
    },

    listPurchaseReturns(supplierId) {
      return prisma.purchase_returns.findMany({
        where: { supplier_id: supplierId },
        orderBy: { created_at: 'asc' },
      });
    },

    listPayments(supplierId) {
      return prisma.supplier_payments.findMany({
        where: { supplier_id: supplierId },
        orderBy: { created_at: 'asc' },
      });
    },

    listRecentPayments(limit = null, offset = 0) {
      return prisma.supplier_payments.findMany({
        orderBy: { created_at: 'desc' },
        ...(limit != null
          ? { take: Math.max(1, Number(limit) || 100), skip: Math.max(0, Number(offset) || 0) }
          : {}),
      });
    },

    countPayments() {
      return prisma.supplier_payments.count();
    },

    getPayment(id) {
      return prisma.supplier_payments.findUnique({ where: { id } });
    },

    createPayment(data) {
      return prisma.supplier_payments.create({ data });
    },

    deletePayment(id) {
      return prisma.supplier_payments.delete({ where: { id } });
    },

    async sumPayments(supplierId) {
      const r = await prisma.supplier_payments.aggregate({
        where: { supplier_id: supplierId },
        _sum: { amount: true },
      });
      return Number(r._sum.amount) || 0;
    },

    listPaymentAllocationRows(supplierId) {
      return queryRaw(
        prisma,
        `SELECT payment_number, allocations FROM supplier_payments
         WHERE supplier_id = ? AND allocations IS NOT NULL AND allocations != ''`,
        supplierId
      );
    },

    listPaymentAmountRows(supplierId) {
      return prisma.supplier_payments.findMany({
        where: { supplier_id: supplierId },
        select: { amount: true, allocations: true },
      });
    },

    async nextPaymentNumber(prefix = 'SPY') {
      const like = `${prefix}-%`;
      const rows = await queryRaw(
        prisma,
        `SELECT payment_number AS n FROM supplier_payments WHERE payment_number LIKE ?`,
        like
      );
      let max = 0;
      const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
      for (const row of rows) {
        const m = String(row.n || '').match(re);
        if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
      }
      return `${prefix}-${String(max + 1).padStart(6, '0')}`;
    },

    transaction(fn) {
      return prisma.$transaction(fn);
    },
  };
}
