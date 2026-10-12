import { phoneLookupVariants, PHONE_DIGITS_SQL } from '../utils/phoneNormalize.js';
import { queryRaw } from '../utils/rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function buildCustomerSearch(q, tableAlias = '') {
  const col = (name) => (tableAlias ? `${tableAlias}.${name}` : name);
  const term = String(q || '').trim();
  if (!term) {
    return { whereSql: '', params: [] };
  }
  const like = `%${term}%`;
  const digitsOnly = term.replace(/\D/g, '');
  if (digitsOnly) {
    return {
      whereSql: `WHERE (
        LOWER(COALESCE(${col('name')},'')) LIKE LOWER(?)
        OR ${col('phone')} LIKE ?
        OR REPLACE(REPLACE(REPLACE(COALESCE(${col('phone')},''), '-', ''), ' ', ''), '+', '') LIKE ?
        OR LOWER(COALESCE(${col('email')},'')) LIKE LOWER(?)
        OR LOWER(COALESCE(${col('address')},'')) LIKE LOWER(?)
        OR LOWER(COALESCE(${col('notes')},'')) LIKE LOWER(?)
      )`,
      params: [like, like, `%${digitsOnly}%`, like, like, like],
    };
  }
  return {
    whereSql: `WHERE (
      LOWER(COALESCE(${col('name')},'')) LIKE LOWER(?)
      OR ${col('phone')} LIKE ?
      OR LOWER(COALESCE(${col('email')},'')) LIKE LOWER(?)
      OR LOWER(COALESCE(${col('address')},'')) LIKE LOWER(?)
      OR LOWER(COALESCE(${col('notes')},'')) LIKE LOWER(?)
    )`,
    params: [like, like, like, like, like],
  };
}

/**
 * Prisma-backed customers + credit_payments persistence.
 * Credit balance math stays in customerCredit.js; this owns DB reads/writes.
 */
export function createCustomersRepository(prisma) {
  return {
    getById(id) {
      return prisma.customers.findUnique({ where: { id } });
    },

    listOrderedByName() {
      return prisma.customers.findMany({ orderBy: { name: 'asc' } });
    },

    async list({ q = '', limit = null, offset = 0 } = {}) {
      const { whereSql, params } = buildCustomerSearch(q);
      const orderSql = 'ORDER BY created_at DESC';
      if (limit == null) {
        return queryRaw(prisma, `SELECT * FROM customers ${whereSql} ${orderSql}`, ...params);
      }
      return queryRaw(
        prisma,
        `SELECT * FROM customers ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      );
    },

    async count({ q = '' } = {}) {
      const { whereSql, params } = buildCustomerSearch(q);
      const rows = await queryRaw(
        prisma,
        `SELECT COUNT(*) AS c FROM customers ${whereSql}`,
        ...params
      );
      return Number(rows[0]?.c) || 0;
    },

    async summaryWithSales({ q = '' } = {}) {
      const { whereSql, params } = buildCustomerSearch(q, 'c');
      const rows = await queryRaw(
        prisma,
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN inv.bills > 0 THEN 1 ELSE 0 END), 0) AS withSales,
           COALESCE(SUM(inv.spent), 0) AS totalSpent
         FROM customers c
         LEFT JOIN (
           SELECT customer_id,
                  COUNT(*) AS bills,
                  COALESCE(SUM(total), 0) AS spent
           FROM invoices
           WHERE customer_id IS NOT NULL AND customer_id != ''
           GROUP BY customer_id
         ) inv ON inv.customer_id = c.id
         ${whereSql}`,
        ...params
      );
      const agg = rows[0] || {};
      return {
        total: Number(agg.total) || 0,
        withSales: Number(agg.withSales) || 0,
        totalSpent: Number(agg.totalSpent) || 0,
      };
    },

    async invoiceStats(customerId) {
      const map = await this.invoiceStatsForIds([customerId]);
      return map.get(customerId) || { bills: 0, spent: 0, lastAt: undefined };
    },

    async invoiceStatsForIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      const map = new Map();
      if (!unique.length) return map;
      const ph = unique.map(() => '?').join(',');
      const rows = await queryRaw(
        prisma,
        `SELECT customer_id AS customerId, COUNT(*) AS bills,
                COALESCE(SUM(total), 0) AS spent, MAX(created_at) AS lastAt
         FROM invoices WHERE customer_id IN (${ph})
         GROUP BY customer_id`,
        ...unique
      );
      for (const r of rows) {
        map.set(r.customerId, {
          bills: Number(r.bills) || 0,
          spent: Number(r.spent) || 0,
          lastAt: r.lastAt || undefined,
        });
      }
      return map;
    },

    async ledgerActivityIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (!unique.length) return new Set();
      const ph = unique.map(() => '?').join(',');
      const rows = await queryRaw(
        prisma,
        `SELECT customer_id AS id FROM invoices WHERE customer_id IN (${ph})
         UNION SELECT customer_id FROM returns WHERE customer_id IN (${ph})
         UNION SELECT customer_id FROM credit_payments WHERE customer_id IN (${ph})
         UNION SELECT customer_id FROM held_bills WHERE customer_id IN (${ph})
         UNION SELECT customer_id FROM quotations WHERE customer_id IN (${ph}) AND status = 'open'`,
        ...unique,
        ...unique,
        ...unique,
        ...unique,
        ...unique
      );
      return new Set(rows.map((r) => r.id).filter(Boolean));
    },

    async listByIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      if (!unique.length) return [];
      const ph = unique.map(() => '?').join(',');
      const rows = await queryRaw(
        prisma,
        `SELECT * FROM customers WHERE id IN (${ph})`,
        ...unique
      );
      const byId = new Map(rows.map((r) => [r.id, r]));
      return unique.map((id) => byId.get(id)).filter(Boolean);
    },

    create(data) {
      return prisma.customers.create({ data });
    },

    update(id, data) {
      return prisma.customers.update({
        where: { id },
        data: {
          ...data,
          updated_at: nowSqlText(),
        },
      });
    },

    delete(id) {
      return prisma.customers.delete({ where: { id } });
    },

    async phoneTaken(phone, excludeId = null) {
      const variants = phoneLookupVariants(phone);
      if (!variants.length) return false;
      const placeholders = variants.map(() => '?').join(',');
      const params = [...variants];
      let sql = `SELECT id FROM customers WHERE ${PHONE_DIGITS_SQL} IN (${placeholders})`;
      if (excludeId) {
        sql += ' AND id != ?';
        params.push(excludeId);
      }
      sql += ' LIMIT 1';
      const rows = await queryRaw(prisma, sql, ...params);
      return rows.length > 0;
    },

    async hasLedgerActivity(customerId) {
      const [invoices, returns, payments, held, quotations] = await Promise.all([
        prisma.invoices.count({ where: { customer_id: customerId } }),
        prisma.returns.count({ where: { customer_id: customerId } }),
        prisma.credit_payments.count({ where: { customer_id: customerId } }),
        prisma.held_bills.count({ where: { customer_id: customerId } }),
        prisma.quotations.count({
          where: { customer_id: customerId, status: 'open' },
        }),
      ]);
      return invoices > 0 || returns > 0 || payments > 0 || held > 0 || quotations > 0;
    },

    async deleteBlockers(customerId) {
      const [invoiceCount, returnCount, paymentCount, quotationCount, heldCount] =
        await Promise.all([
          prisma.invoices.count({ where: { customer_id: customerId } }),
          prisma.returns.count({ where: { customer_id: customerId } }),
          prisma.credit_payments.count({ where: { customer_id: customerId } }),
          prisma.quotations.count({
            where: { customer_id: customerId, status: 'open' },
          }),
          prisma.held_bills.count({ where: { customer_id: customerId } }),
        ]);
      return { invoiceCount, returnCount, paymentCount, quotationCount, heldCount };
    },

    /** Keep denormalized customer_name in sync when master name changes. */
    async syncRelatedCustomerNames(customerId, name) {
      await prisma.$transaction([
        prisma.invoices.updateMany({
          where: { customer_id: customerId },
          data: { customer_name: name },
        }),
        prisma.returns.updateMany({
          where: { customer_id: customerId },
          data: { customer_name: name },
        }),
        prisma.credit_payments.updateMany({
          where: { customer_id: customerId },
          data: { customer_name: name },
        }),
        prisma.quotations.updateMany({
          where: { customer_id: customerId },
          data: { customer_name: name },
        }),
        prisma.held_bills.updateMany({
          where: { customer_id: customerId },
          data: { customer_name: name },
        }),
      ]);
    },

    listInvoicesForCustomer(customerId, { order = 'asc' } = {}) {
      return prisma.invoices.findMany({
        where: { customer_id: customerId },
        orderBy: { created_at: order },
      });
    },

    async listCreditReturnRows(customerId) {
      return queryRaw(
        prisma,
        `SELECT r.id as return_id, r.id, r.return_number, r.subtotal as return_subtotal,
                r.tax as return_tax, r.total as return_total, r.invoice_id,
                COALESCE(r.discount, 0) as return_discount, r.created_at,
                r.subtotal, r.tax, r.total, r.discount,
                i.total as invoice_total, i.credit_amount, i.payment_method,
                i.cash_amount, i.card_amount, i.bank_amount, i.cheque_amount,
                i.jazzcash_amount, i.easypaisa_amount,
                i.subtotal as invoice_subtotal, i.discount as invoice_discount,
                i.tax as invoice_tax
         FROM returns r
         INNER JOIN invoices i ON i.id = r.invoice_id
         WHERE i.customer_id = ?
         ORDER BY r.created_at ASC`,
        customerId
      );
    },

    sumCreditPayments(customerId) {
      return prisma.credit_payments
        .aggregate({
          where: { customer_id: customerId },
          _sum: { amount: true },
        })
        .then((r) => Number(r._sum.amount) || 0);
    },

    listCreditPayments(customerId) {
      return prisma.credit_payments.findMany({
        where: { customer_id: customerId },
        orderBy: { created_at: 'asc' },
      });
    },

    listRecentCreditPayments(limit = null, offset = 0) {
      return prisma.credit_payments.findMany({
        orderBy: { created_at: 'desc' },
        ...(limit != null
          ? { take: Math.max(1, Number(limit) || 100), skip: Math.max(0, Number(offset) || 0) }
          : {}),
      });
    },

    getCreditPayment(id) {
      return prisma.credit_payments.findUnique({ where: { id } });
    },

    createCreditPayment(data) {
      return prisma.credit_payments.create({ data });
    },

    deleteCreditPayment(id) {
      return prisma.credit_payments.delete({ where: { id } });
    },

    async nextCreditPaymentNumber(prefix = 'CRP') {
      const like = `${prefix}-%`;
      const rows = await queryRaw(
        prisma,
        `SELECT payment_number AS n FROM credit_payments WHERE payment_number LIKE ?`,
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

    listCustomersForAging() {
      return prisma.customers.findMany({
        select: {
          id: true,
          name: true,
          phone: true,
          opening_balance: true,
          created_at: true,
        },
      });
    },

    listAllInvoices() {
      return prisma.invoices.findMany();
    },

    async listAllCreditReturnRows() {
      return queryRaw(
        prisma,
        `SELECT r.subtotal, r.tax, r.total, r.invoice_id, COALESCE(r.discount, 0) AS discount,
                i.customer_id, i.total AS invoice_total,
                i.credit_amount, i.payment_method,
                i.cash_amount, i.card_amount, i.bank_amount, i.cheque_amount,
                i.jazzcash_amount, i.easypaisa_amount,
                i.subtotal as invoice_subtotal, i.discount as invoice_discount,
                i.tax as invoice_tax
         FROM returns r
         INNER JOIN invoices i ON i.id = r.invoice_id`
      );
    },

    async sumPaymentsGrouped() {
      const rows = await queryRaw(
        prisma,
        `SELECT customer_id, COALESCE(SUM(amount), 0) AS total
         FROM credit_payments
         GROUP BY customer_id`
      );
      return rows;
    },

    /** Run a callback inside a Prisma interactive transaction (same client API). */
    transaction(fn) {
      return prisma.$transaction(fn);
    },
  };
}
