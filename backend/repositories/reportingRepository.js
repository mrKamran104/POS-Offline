import { queryRaw } from '../utils/rawSql.js';

const USER_DISPLAY_NAME_SQL = `COALESCE(NULLIF(TRIM(u.full_name), ''), NULLIF(TRIM(u.email), ''), '')`;

function rangeWhere(startSql, endSql, alias = '') {
  const column = alias ? `${alias}.created_at` : 'created_at';
  const clauses = [];
  const params = [];
  if (startSql) {
    clauses.push(`${column} >= ?`);
    params.push(startSql);
  }
  if (endSql) {
    clauses.push(`${column} < ?`);
    params.push(endSql);
  }
  return {
    whereSql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    clauses,
    params,
  };
}

function auditWhere({
  startSql = null,
  endSql = null,
  entity = null,
  action = null,
  userId = null,
  userName = null,
  q = '',
} = {}) {
  const { clauses, params } = rangeWhere(startSql, endSql);
  if (entity) {
    clauses.push('entity = ?');
    params.push(entity);
  }
  if (action) {
    clauses.push('action = ?');
    params.push(action);
  }
  if (userId) {
    clauses.push('user_id = ?');
    params.push(userId);
  }
  if (userName) {
    clauses.push("TRIM(COALESCE(user_name, '')) = ?");
    params.push(userName);
  }
  if (q) {
    clauses.push(`(
      lower(COALESCE(summary, '')) LIKE ? OR
      lower(COALESCE(user_name, '')) LIKE ? OR
      lower(COALESCE(entity_id, '')) LIKE ?
    )`);
    const like = `%${String(q).toLowerCase()}%`;
    params.push(like, like, like);
  }
  return {
    whereSql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

/** Prisma-backed read models used by financial and audit reports. */
export function createReportingRepository(prisma) {
  async function listSaleReturns({ startSql = null, endSql = null } = {}) {
    const { whereSql, params } = rangeWhere(startSql, endSql, 'r');
    return queryRaw(
      prisma,
      `SELECT r.*,
              i.subtotal AS invoice_subtotal,
              i.discount AS invoice_discount,
              i.tax AS invoice_tax
       FROM returns r
       LEFT JOIN invoices i ON i.id = r.invoice_id
       ${whereSql}
       ORDER BY r.created_at DESC`,
      ...params
    );
  }

  return {
    async listPurchases({
      startSql = null,
      endSql = null,
      supplierId = null,
      descending = true,
    } = {}) {
      const { clauses, params } = rangeWhere(startSql, endSql, 'p');
      if (supplierId) {
        clauses.push('p.supplier_id = ?');
        params.push(supplierId);
      }
      const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      return queryRaw(
        prisma,
        `SELECT p.*, ${USER_DISPLAY_NAME_SQL} AS created_by_name
         FROM purchases p
         LEFT JOIN users u ON u.id = p.created_by
         ${whereSql} ORDER BY p.created_at ${descending ? 'DESC' : 'ASC'}`,
        ...params
      );
    },

    async listPurchaseReturns({
      startSql = null,
      endSql = null,
      supplierId = null,
      descending = true,
    } = {}) {
      const { clauses, params } = rangeWhere(startSql, endSql);
      if (supplierId) {
        clauses.push('supplier_id = ?');
        params.push(supplierId);
      }
      const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      return queryRaw(
        prisma,
        `SELECT * FROM purchase_returns ${whereSql} ORDER BY created_at ${descending ? 'DESC' : 'ASC'}`,
        ...params
      );
    },

    async listInvoices({ startSql = null, endSql = null, descending = true } = {}) {
      const { whereSql, params } = rangeWhere(startSql, endSql, 'i');
      return queryRaw(
        prisma,
        `SELECT i.*, ${USER_DISPLAY_NAME_SQL} AS created_by_name
         FROM invoices i
         LEFT JOIN users u ON u.id = i.created_by
         ${whereSql} ORDER BY i.created_at ${descending ? 'DESC' : 'ASC'}`,
        ...params
      );
    },

    listSaleReturns,

    listProducts() {
      return prisma.products.findMany();
    },

    async listExpensesForBusinessRange({
      from = null,
      to = null,
      timeZoneDateKey,
    } = {}) {
      const rows = await prisma.expenses.findMany();
      return rows.filter((row) => {
        const dayKey = row.expense_date
          ? String(row.expense_date).slice(0, 10)
          : timeZoneDateKey(row.created_at);
        if (from && dayKey < from) return false;
        if (to && dayKey > to) return false;
        return true;
      });
    },

    async getInvoicesByIds(ids) {
      if (!ids?.length) return [];
      return prisma.invoices.findMany({ where: { id: { in: [...new Set(ids)] } } });
    },

    async listAudit({
      startSql = null,
      endSql = null,
      entity = null,
      action = null,
      userId = null,
      userName = null,
      q = '',
      limit = 500,
      offset = 0,
    } = {}) {
      const filters = { startSql, endSql, entity, action, q };
      const { whereSql, params } = auditWhere({ ...filters, userId, userName });
      const { whereSql: usersWhereSql, params: usersParams } = auditWhere(filters);
      const usersSql = usersWhereSql
        ? `${usersWhereSql} AND TRIM(COALESCE(user_name, '')) != ''`
        : `WHERE TRIM(COALESCE(user_name, '')) != ''`;
      const [countRows, rows, userRows] = await Promise.all([
        queryRaw(prisma, `SELECT COUNT(*) AS c FROM audit_log ${whereSql}`, ...params),
        queryRaw(
          prisma,
          `SELECT * FROM audit_log ${whereSql}
           ORDER BY created_at DESC LIMIT ? OFFSET ?`,
          ...params,
          limit,
          offset
        ),
        queryRaw(
          prisma,
          `SELECT DISTINCT TRIM(user_name) AS user_name FROM audit_log ${usersSql} ORDER BY user_name ASC`,
          ...usersParams
        ),
      ]);
      return {
        rows,
        total: Number(countRows[0]?.c) || 0,
        users: userRows.map((r) => String(r.user_name || '').trim()).filter(Boolean),
      };
    },

    async lowStockCandidates() {
      return queryRaw(
        prisma,
        `SELECT id, name, sku, stock, loose_qty AS looseQty,
                units_per_pack AS unitsPerPack, reorder_level AS reorderLevel
         FROM products
         ORDER BY stock ASC, name ASC`
      );
    },
  };
}
