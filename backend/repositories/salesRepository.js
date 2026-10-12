import { nextPrefixed } from './nextPrefixed.js';
import { queryRaw } from '../utils/rawSql.js';
import { isPostgresqlProvider, resolveRuntimeDbProvider } from '../dbProvider.js';

const INVOICE_PAY_METHODS = new Set([
  'cash',
  'card',
  'credit',
  'bank',
  'cheque',
  'jazzcash',
  'easypaisa',
  'mixed',
]);

function buildInvoiceFilter({ q = '', startSql = null, endSql = null, pay = '', fbr = '' } = {}) {
  const where = [];
  const params = [];
  if (q) {
    where.push(
      `(LOWER(COALESCE(invoice_number,'')) LIKE LOWER(?) OR LOWER(COALESCE(customer_name,'')) LIKE LOWER(?) OR LOWER(COALESCE(notes,'')) LIKE LOWER(?))`
    );
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  const method = String(pay || '').trim().toLowerCase();
  if (INVOICE_PAY_METHODS.has(method)) {
    where.push(`LOWER(COALESCE(payment_method, 'cash')) = ?`);
    params.push(method);
  }
  const fbrStatus = String(fbr || '').trim().toLowerCase();
  if (fbrStatus === 'needs_attention' || fbrStatus === 'retry') {
    where.push(`LOWER(COALESCE(fbr_status, '')) IN ('pending', 'failed')`);
  } else if (fbrStatus === 'pending' || fbrStatus === 'failed' || fbrStatus === 'submitted') {
    where.push(`LOWER(COALESCE(fbr_status, '')) = ?`);
    params.push(fbrStatus);
  }
  if (startSql) {
    where.push('created_at >= ?');
    params.push(startSql);
  }
  if (endSql) {
    where.push('created_at < ?');
    params.push(endSql);
  }
  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

function buildReturnFilter({ q = '', invoiceId = '', startSql = null, endSql = null } = {}) {
  const where = [];
  const params = [];
  if (invoiceId) {
    where.push('invoice_id = ?');
    params.push(invoiceId);
  }
  if (q) {
    where.push(
      `(LOWER(COALESCE(return_number,'')) LIKE LOWER(?) OR LOWER(COALESCE(invoice_number,'')) LIKE LOWER(?) OR LOWER(COALESCE(customer_name,'')) LIKE LOWER(?) OR LOWER(COALESCE(notes,'')) LIKE LOWER(?))`
    );
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  if (startSql) {
    where.push('created_at >= ?');
    params.push(startSql);
  }
  if (endSql) {
    where.push('created_at < ?');
    params.push(endSql);
  }
  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

/**
 * Prisma-backed sale register, sale returns, and day-close persistence.
 * Sale/return stock mutations remain on the stock transaction path until Phase 8.
 */
export function createSalesRepository(prisma) {
  return {
    async listInvoices({
      q = '',
      startSql = null,
      endSql = null,
      pay = '',
      fbr = '',
      limit = null,
      offset = 0,
    } = {}) {
      const { whereSql, params } = buildInvoiceFilter({ q, startSql, endSql, pay, fbr });
      const orderSql = 'ORDER BY created_at DESC';
      if (limit == null) {
        return queryRaw(
          prisma,
          `SELECT * FROM invoices ${whereSql} ${orderSql}`,
          ...params
        );
      }
      return queryRaw(
        prisma,
        `SELECT * FROM invoices ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        Math.max(1, Number(limit) || 100),
        Math.max(0, Number(offset) || 0)
      );
    },

    async invoiceAggregates({ q = '', startSql = null, endSql = null, pay = '', fbr = '' } = {}) {
      const { whereSql, params } = buildInvoiceFilter({ q, startSql, endSql, pay, fbr });
      const returnWhere = [];
      const returnParams = [];
      if (startSql) {
        returnWhere.push('created_at >= ?');
        returnParams.push(startSql);
      }
      if (endSql) {
        returnWhere.push('created_at < ?');
        returnParams.push(endSql);
      }
      const returnWhereSql = returnWhere.length ? `WHERE ${returnWhere.join(' AND ')}` : '';
      const [rows, returnRows] = await Promise.all([
        queryRaw(
          prisma,
          `SELECT COUNT(*) AS count,
                  COALESCE(SUM(total), 0) AS sales,
                  COALESCE(SUM(discount), 0) AS discount,
                  COALESCE(SUM(profit), 0) AS profit
           FROM invoices ${whereSql}`,
          ...params
        ),
        queryRaw(
          prisma,
          `SELECT COUNT(*) AS count, COALESCE(SUM(total), 0) AS total
           FROM returns ${returnWhereSql}`,
          ...returnParams
        ),
      ]);
      const row = rows[0] || {};
      const ret = returnRows[0] || {};
      return {
        count: Number(row.count) || 0,
        sales: Number(row.sales) || 0,
        discount: Number(row.discount) || 0,
        profit: Number(row.profit) || 0,
        returnCount: Number(ret.count) || 0,
        returnTotal: Number(ret.total) || 0,
      };
    },

    countInvoices() {
      return prisma.invoices.count();
    },

    getInvoice(id) {
      return prisma.invoices.findUnique({ where: { id } });
    },

    createInvoice(data) {
      return prisma.invoices.create({ data });
    },

    updateInvoice(id, data) {
      return prisma.invoices.update({ where: { id }, data });
    },

    deleteInvoice(id) {
      return prisma.invoices.delete({ where: { id } });
    },

    async nextInvoiceNumber(prefix = 'INV') {
      return nextPrefixed(prisma, 'invoices', 'invoice_number', prefix);
    },

    async returnCountsByInvoiceIds(ids) {
      const map = Object.create(null);
      if (!ids?.length) return map;
      const rows = await prisma.returns.groupBy({
        by: ['invoice_id'],
        where: { invoice_id: { in: ids } },
        _count: { _all: true },
      });
      for (const row of rows) {
        map[row.invoice_id] = Number(row._count._all) || 0;
      }
      return map;
    },

    async listReturns({
      q = '',
      invoiceId = '',
      startSql = null,
      endSql = null,
      limit = null,
      offset = 0,
    } = {}) {
      const { whereSql, params } = buildReturnFilter({ q, invoiceId, startSql, endSql });
      const orderSql = 'ORDER BY created_at DESC';
      if (limit == null) {
        return queryRaw(prisma, `SELECT * FROM returns ${whereSql} ${orderSql}`, ...params);
      }
      return queryRaw(
        prisma,
        `SELECT * FROM returns ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        Math.max(1, Number(limit) || 100),
        Math.max(0, Number(offset) || 0)
      );
    },

    async returnAggregates({ q = '', invoiceId = '', startSql = null, endSql = null } = {}) {
      const { whereSql, params } = buildReturnFilter({ q, invoiceId, startSql, endSql });
      const rows = await queryRaw(
        prisma,
        `SELECT total, items FROM returns ${whereSql}`,
        ...params
      );
      return {
        count: rows.length,
        refund: rows.reduce((sum, row) => sum + (Number(row.total) || 0), 0),
        lines: rows.reduce((sum, row) => {
          try {
            const items = JSON.parse(row.items || '[]');
            return sum + (Array.isArray(items) ? items.length : 0);
          } catch {
            return sum;
          }
        }, 0),
        qty: rows.reduce((sum, row) => {
          try {
            const items = JSON.parse(row.items || '[]');
            if (!Array.isArray(items)) return sum;
            return sum + items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
          } catch {
            return sum;
          }
        }, 0),
      };
    },

    getReturnsForInvoice(invoiceId) {
      return prisma.returns.findMany({
        where: { invoice_id: invoiceId },
        orderBy: { created_at: 'desc' },
      });
    },

    getReturn(id) {
      return prisma.returns.findUnique({ where: { id } });
    },

    createReturn(data) {
      return prisma.returns.create({ data });
    },

    deleteReturn(id) {
      return prisma.returns.delete({ where: { id } });
    },

    async nextReturnNumber(prefix = 'RET') {
      return nextPrefixed(prisma, 'returns', 'return_number', prefix);
    },

    countReturnsForInvoice(invoiceId) {
      return prisma.returns.count({ where: { invoice_id: invoiceId } });
    },

    getDayCloseByBusinessDate(businessDate) {
      return prisma.day_closes.findUnique({ where: { business_date: businessDate } });
    },

    getDayCloseById(id) {
      return prisma.day_closes.findUnique({ where: { id } });
    },

    getPreviousDayClose(businessDate) {
      return prisma.day_closes.findFirst({
        where: { business_date: { lt: businessDate } },
        orderBy: { business_date: 'desc' },
      });
    },

    listDayCloses({ limit = null, offset = 0 } = {}) {
      return prisma.day_closes.findMany({
        orderBy: { business_date: 'desc' },
        ...(limit != null ? { take: limit, skip: offset } : {}),
      });
    },

    countDayCloses() {
      return prisma.day_closes.count();
    },

    createDayClose(data) {
      return prisma.day_closes.create({ data });
    },

    deleteDayClose(id) {
      return prisma.day_closes.delete({ where: { id } });
    },

    async loadDaySummaryRows({ startSql, endSql }) {
      const range = {
        created_at: {
          ...(startSql ? { gte: startSql } : {}),
          ...(endSql ? { lt: endSql } : {}),
        },
      };
      const returnClauses = [];
      const returnParams = [];
      if (startSql) {
        returnClauses.push('r.created_at >= ?');
        returnParams.push(startSql);
      }
      if (endSql) {
        returnClauses.push('r.created_at < ?');
        returnParams.push(endSql);
      }
      const returnWhere = returnClauses.length
        ? `WHERE ${returnClauses.join(' AND ')}`
        : '';
      const [invoices, returns, purchases, creditPayments, supplierPayments, expenses] =
        await Promise.all([
          prisma.invoices.findMany({ where: range }),
          queryRaw(
            prisma,
            `SELECT r.*,
                    i.subtotal AS invoice_subtotal,
                    i.discount AS invoice_discount,
                    i.tax AS invoice_tax,
                    i.total AS invoice_total
             FROM returns r
             LEFT JOIN invoices i ON i.id = r.invoice_id
             ${returnWhere}`,
            ...returnParams
          ),
          prisma.purchases.findMany({ where: range }),
          prisma.credit_payments.findMany({ where: range }),
          prisma.supplier_payments.findMany({ where: range }),
          prisma.expenses.findMany(),
        ]);
      return {
        invoices,
        returns,
        purchases,
        creditPayments,
        supplierPayments,
        expenses,
      };
    },

    async listProductSaleLines(productId, { limit = 100, offset = 0, startSql = null, endSql = null } = {}) {
      if (!productId) return { rows: [], total: 0 };
      const cap = Math.min(500, Math.max(1, Number(limit) || 100));
      const off = Math.max(0, Number(offset) || 0);
      const dateClauses = [];
      const dateParams = [];
      if (startSql) {
        dateClauses.push('i.created_at >= ?');
        dateParams.push(startSql);
      }
      if (endSql) {
        dateClauses.push('i.created_at < ?');
        dateParams.push(endSql);
      }
      const dateSql = dateClauses.length ? ` AND ${dateClauses.join(' AND ')}` : '';
      const pg = isPostgresqlProvider(resolveRuntimeDbProvider());

      // Invoice items are a JSON array of lines. SQLite uses json_each; Postgres jsonb.
      const fromJoin = pg
        ? `FROM invoices i
           CROSS JOIN LATERAL jsonb_array_elements(
             CASE
               WHEN jsonb_typeof(i.items::jsonb) = 'array' THEN i.items::jsonb
               ELSE '[]'::jsonb
             END
           ) AS j(value)`
        : `FROM invoices i, json_each(i.items) AS j`;
      const productPred = pg
        ? `j.value->>'productId' = ?`
        : `json_extract(j.value, '$.productId') = ?`;
      const qtyExpr = pg
        ? `COALESCE((j.value->>'quantity')::double precision, 0)`
        : `CAST(json_extract(j.value, '$.quantity') AS REAL)`;
      const priceExpr = pg
        ? `COALESCE((j.value->>'sellingPrice')::double precision, 0)`
        : `CAST(json_extract(j.value, '$.sellingPrice') AS REAL)`;
      const totalExpr = pg
        ? `COALESCE((j.value->>'total')::double precision, 0)`
        : `CAST(json_extract(j.value, '$.total') AS REAL)`;
      const discExpr = pg
        ? `COALESCE((j.value->>'discount')::double precision, 0)`
        : `CAST(json_extract(j.value, '$.discount') AS REAL)`;
      const unitExpr = pg
        ? `j.value->>'saleUnit'`
        : `json_extract(j.value, '$.saleUnit')`;

      const countRows = await queryRaw(
        prisma,
        `SELECT COUNT(*) AS c
         ${fromJoin}
         WHERE ${productPred}${dateSql}`,
        productId,
        ...dateParams
      );
      const total = Number(countRows[0]?.c) || 0;
      const rows = await queryRaw(
        prisma,
        `SELECT i.id AS invoice_id,
                i.invoice_number,
                i.customer_name,
                i.created_at,
                ${qtyExpr} AS quantity,
                ${priceExpr} AS selling_price,
                ${totalExpr} AS line_total,
                ${discExpr} AS line_discount,
                ${unitExpr} AS sale_unit
         ${fromJoin}
         WHERE ${productPred}${dateSql}
         ORDER BY i.created_at DESC
         LIMIT ? OFFSET ?`,
        productId,
        ...dateParams,
        cap,
        off
      );
      return { rows, total };
    },
  };
}
