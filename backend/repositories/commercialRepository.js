import { nextPrefixed } from './nextPrefixed.js';
import { queryRaw } from '../utils/rawSql.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function roundMoney2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function buildExpenseFilter({
  from = null,
  to = null,
  category = null,
  method = null,
  q = '',
} = {}) {
  const where = [];
  const params = [];
  if (from) {
    where.push('expense_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('expense_date <= ?');
    params.push(to);
  }
  if (category && category !== 'all') {
    where.push('lower(category) = ?');
    params.push(String(category).toLowerCase());
  }
  if (method && method !== 'all') {
    where.push("lower(COALESCE(method, 'cash')) = ?");
    params.push(String(method).toLowerCase());
  }
  const needle = String(q || '').trim().toLowerCase();
  if (needle) {
    where.push(`(
      lower(COALESCE(expense_number, '')) LIKE ? OR
      lower(COALESCE(description, '')) LIKE ? OR
      lower(COALESCE(notes, '')) LIKE ?
    )`);
    const like = `%${needle}%`;
    params.push(like, like, like);
  }
  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

function buildQuotationFilter({
  q = '',
  startSql = null,
  endSql = null,
  status = '',
} = {}) {
  const where = [];
  const params = [];
  if (q) {
    where.push(
      `(LOWER(COALESCE(quotation_number,'')) LIKE LOWER(?) OR LOWER(COALESCE(customer_name,'')) LIKE LOWER(?) OR LOWER(COALESCE(notes,'')) LIKE LOWER(?))`
    );
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  const st = String(status || '').trim().toLowerCase();
  if (st === 'open' || st === 'converted' || st === 'cancelled') {
    where.push('LOWER(COALESCE(status, \'open\')) = ?');
    params.push(st);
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
 * Prisma-backed expenses, quotations, purchases, and purchase returns
 * (create/delete run inside stockService.transaction alongside the
 * batch/loose-stock side-effects).
 */
export function createCommercialRepository(prisma) {
  async function listPurchasesSearch({
    q = '',
    status = '',
    startSql = null,
    endSql = null,
    limit = 50,
    offset = 0,
    paged = false,
    cap = 5000,
  } = {}) {
    const where = [];
    const params = [];
    if (startSql) {
      where.push('p.created_at >= ?');
      params.push(startSql);
    }
    if (endSql) {
      where.push('p.created_at < ?');
      params.push(endSql);
    }
    const needle = String(q || '').trim().toLowerCase();
    if (needle) {
      where.push(`(
        LOWER(COALESCE(p.purchase_number,'')) LIKE ? OR
        LOWER(COALESCE(p.supplier_name,'')) LIKE ? OR
        LOWER(COALESCE(p.items,'')) LIKE ?
      )`);
      const like = `%${needle}%`;
      params.push(like, like, like);
    }

    // Mirror purchasePayStatus(paid, total, returnCredit):
    //   netDue = max(0, total - returnCredit)
    //   paid    if netDue <= 0.001 OR paid + 0.001 >= netDue
    //   unpaid  if paid <= 0 AND netDue > 0.001
    //   partial otherwise (paid > 0 AND paid + 0.001 < netDue)
    const netDueSql = `CASE
      WHEN (COALESCE(p.total, 0) - COALESCE(rc.credit, 0)) > 0
      THEN (COALESCE(p.total, 0) - COALESCE(rc.credit, 0))
      ELSE 0
    END`;
    const st = String(status || '').trim().toLowerCase();
    if (st === 'paid') {
      where.push(
        `(${netDueSql} <= 0.001 OR COALESCE(p.paid_amount, 0) + 0.001 >= ${netDueSql})`
      );
    } else if (st === 'unpaid') {
      where.push(`COALESCE(p.paid_amount, 0) <= 0 AND ${netDueSql} > 0.001`);
    } else if (st === 'partial') {
      where.push(
        `COALESCE(p.paid_amount, 0) > 0 AND COALESCE(p.paid_amount, 0) + 0.001 < ${netDueSql}`
      );
    }

    const joinSql = `LEFT JOIN (
      SELECT purchase_id, COALESCE(SUM(total), 0) AS credit
      FROM purchase_returns
      GROUP BY purchase_id
    ) rc ON rc.purchase_id = p.id`;
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY p.created_at DESC';
    const selectFrom = `SELECT p.*, COALESCE(rc.credit, 0) AS return_credit
       FROM purchases p
       ${joinSql}
       ${whereSql}`;

    if (!paged) {
      const pageCap = Math.min(Math.max(1, Number(cap) || 5000), 5000);
      const skip = Math.max(0, Number(offset) || 0);
      const rows = await queryRaw(
        prisma,
        `${selectFrom} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        pageCap,
        skip
      );
      return { rows, total: rows.length };
    }

    const pageLimit = Math.min(500, Math.max(1, Number(limit) || 50));
    const skip = Math.max(0, Number(offset) || 0);
    const countRows = await queryRaw(
      prisma,
      `SELECT COUNT(*) AS c
       FROM purchases p
       ${joinSql}
       ${whereSql}`,
      ...params
    );
    const total = Number(countRows[0]?.c) || 0;
    const rows = await queryRaw(
      prisma,
      `${selectFrom} ${orderSql} LIMIT ? OFFSET ?`,
      ...params,
      pageLimit,
      skip
    );
    return { rows, total };
  }

  return {
    // ---------- Expenses ----------
    async listExpenses({
      from = null,
      to = null,
      category = null,
      method = null,
      q = '',
      limit = 1000,
      offset = 0,
    } = {}) {
      const { whereSql, params } = buildExpenseFilter({ from, to, category, method, q });
      const cap = Math.min(1000, Math.max(1, Number(limit) || 1000));
      const skip = Math.max(0, Number(offset) || 0);
      return queryRaw(
        prisma,
        `SELECT * FROM expenses ${whereSql}
         ORDER BY expense_date DESC, created_at DESC
         LIMIT ? OFFSET ?`,
        ...params,
        cap,
        skip
      );
    },

    async expenseTotals({
      from = null,
      to = null,
      category = null,
      method = null,
      q = '',
    } = {}) {
      const { whereSql, params } = buildExpenseFilter({ from, to, category, method, q });
      const [aggRows, catRows] = await Promise.all([
        queryRaw(
          prisma,
          `SELECT COUNT(*) AS c,
                  COALESCE(SUM(amount), 0) AS total,
                  COALESCE(SUM(CASE WHEN lower(COALESCE(method, 'cash')) = 'cash' THEN amount ELSE 0 END), 0) AS cash_total,
                  COALESCE(SUM(CASE WHEN lower(COALESCE(method, 'cash')) = 'card' THEN amount ELSE 0 END), 0) AS card_total,
                  COALESCE(SUM(CASE WHEN lower(COALESCE(method, 'cash')) = 'bank' THEN amount ELSE 0 END), 0) AS bank_total
           FROM expenses ${whereSql}`,
          ...params
        ),
        queryRaw(
          prisma,
          `SELECT COALESCE(category, 'misc') AS category, COALESCE(SUM(amount), 0) AS amount
           FROM expenses ${whereSql}
           GROUP BY COALESCE(category, 'misc')
           ORDER BY amount DESC`,
          ...params
        ),
      ]);
      const a = aggRows[0] || {};
      const cashTotal = roundMoney2(a.cash_total);
      const cardTotal = roundMoney2(a.card_total);
      const bankTotal = roundMoney2(a.bank_total);
      return {
        count: Number(a.c) || 0,
        total: roundMoney2(a.total),
        cashTotal,
        cardTotal,
        bankTotal,
        byMethod: { cash: cashTotal, card: cardTotal, bank: bankTotal, other: 0 },
        byCategory: catRows.map((r) => ({
          category: r.category || 'misc',
          amount: roundMoney2(r.amount),
        })),
      };
    },

    getExpense(id) {
      return prisma.expenses.findUnique({ where: { id } });
    },

    createExpense(data) {
      return prisma.expenses.create({ data });
    },

    updateExpense(id, data) {
      return prisma.expenses.update({ where: { id }, data });
    },

    deleteExpense(id) {
      return prisma.expenses.delete({ where: { id } });
    },

    async nextExpenseNumber(prefix = 'EXP') {
      return nextPrefixed(prisma, 'expenses', 'expense_number', prefix);
    },

    // ---------- Quotations ----------
    async listQuotations({
      q = '',
      startSql = null,
      endSql = null,
      status = '',
      limit = null,
      offset = 0,
    } = {}) {
      const { whereSql, params } = buildQuotationFilter({ q, startSql, endSql, status });
      const orderSql = 'ORDER BY created_at DESC';
      if (limit == null) {
        return queryRaw(
          prisma,
          `SELECT * FROM quotations ${whereSql} ${orderSql} LIMIT 5000`,
          ...params
        );
      }
      return queryRaw(
        prisma,
        `SELECT * FROM quotations ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      );
    },

    async countQuotations({ q = '', startSql = null, endSql = null, status = '' } = {}) {
      const { whereSql, params } = buildQuotationFilter({ q, startSql, endSql, status });
      const rows = await queryRaw(
        prisma,
        `SELECT COUNT(*) AS c FROM quotations ${whereSql}`,
        ...params
      );
      return Number(rows[0]?.c) || 0;
    },

    async quotationAggregates({ q = '', startSql = null, endSql = null } = {}) {
      const { whereSql, params } = buildQuotationFilter({ q });
      const dateOpen = startSql ? ' AND created_at >= ?' : '';
      const dateClose = endSql ? ' AND created_at < ?' : '';
      const dateParams = [];
      if (startSql) dateParams.push(startSql);
      if (endSql) dateParams.push(endSql);
      const rows = await queryRaw(
        prisma,
        `SELECT
            COALESCE(SUM(CASE WHEN LOWER(COALESCE(status,'open')) = 'open' THEN 1 ELSE 0 END), 0) AS open_count,
            COALESCE(SUM(CASE WHEN LOWER(COALESCE(status,'open')) = 'open' THEN total ELSE 0 END), 0) AS open_value,
            COALESCE(SUM(CASE WHEN LOWER(COALESCE(status,'')) = 'converted'${dateOpen}${dateClose} THEN 1 ELSE 0 END), 0) AS converted_count,
            COALESCE(SUM(CASE WHEN LOWER(COALESCE(status,'')) = 'converted'${dateOpen}${dateClose} THEN total ELSE 0 END), 0) AS converted_value
         FROM quotations ${whereSql}`,
        ...params,
        ...dateParams,
        ...dateParams
      );
      const row = rows[0] || {};
      return {
        openCount: Number(row.open_count) || 0,
        openValue: Number(row.open_value) || 0,
        convertedCount: Number(row.converted_count) || 0,
        convertedValue: Number(row.converted_value) || 0,
      };
    },

    getQuotation(id) {
      return prisma.quotations.findUnique({ where: { id } });
    },

    createQuotation(data) {
      return prisma.quotations.create({ data });
    },

    updateQuotation(id, data) {
      return prisma.quotations.update({
        where: { id },
        data: { ...data, updated_at: nowSqlText() },
      });
    },

    deleteQuotation(id) {
      return prisma.quotations.delete({ where: { id } });
    },

    async nextQuotationNumber(prefix = 'QTN') {
      return nextPrefixed(prisma, 'quotations', 'quotation_number', prefix);
    },

    // ---------- Purchases (read) ----------
    listPurchasesSearch,

    /** Date-range helper (no q/status). Prefer listPurchasesSearch for list APIs. */
    async listPurchasesInRange({ startSql = null, endSql = null } = {}) {
      const { rows } = await listPurchasesSearch({
        startSql,
        endSql,
        paged: false,
        cap: 5000,
      });
      return rows;
    },

    getPurchase(id) {
      return prisma.purchases.findUnique({ where: { id } });
    },

    updatePurchase(id, data) {
      return prisma.purchases.update({
        where: { id },
        data: { ...data, updated_at: nowSqlText() },
      });
    },

    async purchaseReturnCredit(purchaseId) {
      if (!purchaseId) return 0;
      const rows = await queryRaw(
        prisma,
        `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns WHERE purchase_id = ?`,
        purchaseId
      );
      return Number(rows[0]?.t) || 0;
    },

    async purchaseReturnCreditsByPurchaseIds(ids) {
      const unique = [...new Set((ids || []).filter(Boolean))];
      const map = new Map();
      if (!unique.length) return map;
      const ph = unique.map(() => '?').join(',');
      const rows = await queryRaw(
        prisma,
        `SELECT purchase_id AS pid, COALESCE(SUM(total), 0) AS t
         FROM purchase_returns WHERE purchase_id IN (${ph})
         GROUP BY purchase_id`,
        ...unique
      );
      for (const r of rows) map.set(r.pid, Number(r.t) || 0);
      return map;
    },

    async countPurchaseReturns(purchaseId) {
      if (!purchaseId) return 0;
      return prisma.purchase_returns.count({ where: { purchase_id: purchaseId } });
    },

    createPurchase(data) {
      return prisma.purchases.create({ data });
    },

    deletePurchase(id) {
      return prisma.purchases.delete({ where: { id } });
    },

    async nextPurchaseNumber(prefix = 'PUR') {
      return nextPrefixed(prisma, 'purchases', 'purchase_number', prefix);
    },

    // ---------- Purchase returns ----------
    getPurchaseReturn(id) {
      return prisma.purchase_returns.findUnique({ where: { id } });
    },

    /** Full rows (not just `items`) so callers can reuse for both the returned-qty
     * caps map and the prior-discount sum without a second query. */
    listPurchaseReturnsForPurchase(purchaseId) {
      if (!purchaseId) return Promise.resolve([]);
      return prisma.purchase_returns.findMany({ where: { purchase_id: purchaseId } });
    },

    createPurchaseReturn(data) {
      return prisma.purchase_returns.create({ data });
    },

    deletePurchaseReturn(id) {
      return prisma.purchase_returns.delete({ where: { id } });
    },

    async nextPurchaseReturnNumber(prefix = 'PRT') {
      return nextPrefixed(prisma, 'purchase_returns', 'return_number', prefix);
    },

    async listPurchaseReturnsSearch({ q = '', purchaseId = '', limit = 50, offset = 0, paged = false, cap = 2000 } = {}) {
      const where = [];
      const params = [];
      if (purchaseId) {
        where.push(`purchase_id = ?`);
        params.push(purchaseId);
      } else if (q) {
        where.push(
          `(LOWER(COALESCE(return_number,'')) LIKE LOWER(?) OR LOWER(COALESCE(purchase_number,'')) LIKE LOWER(?) OR LOWER(COALESCE(supplier_name,'')) LIKE LOWER(?) OR LOWER(COALESCE(notes,'')) LIKE LOWER(?))`
        );
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const orderSql = 'ORDER BY created_at DESC';
      if (!paged) {
        const rows = await queryRaw(
          prisma,
          `SELECT * FROM purchase_returns ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
          ...params,
          cap,
          offset
        );
        return { rows, total: rows.length };
      }
      const countRows = await queryRaw(
        prisma,
        `SELECT COUNT(*) AS c FROM purchase_returns ${whereSql}`,
        ...params
      );
      const total = Number(countRows[0]?.c) || 0;
      const rows = await queryRaw(
        prisma,
        `SELECT * FROM purchase_returns ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      );
      return { rows, total };
    },

    updatePurchaseStatus(id, status) {
      return prisma.purchases.update({ where: { id }, data: { status } });
    },

    // ---------- Purchase orders ----------
    async listPurchaseOrdersSearch({
      q = '',
      status = '',
      limit = 50,
      offset = 0,
      paged = false,
      cap = 2000,
    } = {}) {
      const where = [];
      const params = [];
      if (q) {
        where.push(
          `(LOWER(COALESCE(po_number,'')) LIKE LOWER(?) OR LOWER(COALESCE(supplier_name,'')) LIKE LOWER(?) OR LOWER(COALESCE(notes,'')) LIKE LOWER(?) OR LOWER(COALESCE(items,'')) LIKE LOWER(?))`
        );
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }
      if (status) {
        where.push(`LOWER(COALESCE(status,'')) = LOWER(?)`);
        params.push(status);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const orderSql = 'ORDER BY created_at DESC';
      if (!paged) {
        const rows = await queryRaw(
          prisma,
          `SELECT * FROM purchase_orders ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
          ...params,
          cap,
          offset
        );
        return { rows, total: rows.length };
      }
      const countRows = await queryRaw(
        prisma,
        `SELECT COUNT(*) AS c FROM purchase_orders ${whereSql}`,
        ...params
      );
      const total = Number(countRows[0]?.c) || 0;
      const rows = await queryRaw(
        prisma,
        `SELECT * FROM purchase_orders ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      );
      return { rows, total };
    },

    getPurchaseOrder(id) {
      return prisma.purchase_orders.findUnique({ where: { id } });
    },

    createPurchaseOrder(data) {
      return prisma.purchase_orders.create({ data });
    },

    updatePurchaseOrder(id, data) {
      return prisma.purchase_orders.update({
        where: { id },
        data: { ...data, updated_at: nowSqlText() },
      });
    },

    deletePurchaseOrder(id) {
      return prisma.purchase_orders.delete({ where: { id } });
    },

    async nextPurchaseOrderNumber(prefix = 'PO') {
      return nextPrefixed(prisma, 'purchase_orders', 'po_number', prefix);
    },

    listPurchasesForOrder(purchaseOrderId) {
      if (!purchaseOrderId) return Promise.resolve([]);
      return prisma.purchases.findMany({
        where: { purchase_order_id: purchaseOrderId },
        orderBy: { created_at: 'desc' },
      });
    },
  };
}
