import { queryRaw } from '../utils/rawSql.js';

/** Match supplier refund allocations written as {"kind":"refund"} (optional space). */
const spRefundSql = `(
  COALESCE(sp.allocations, '') LIKE '%"kind":"refund"%'
  OR COALESCE(sp.allocations, '') LIKE '%"kind": "refund"%'
)`;

/**
 * Unified payment / receipt voucher register (supplier payments + customer receipts).
 * True SQL LIMIT/OFFSET — no hard 500 ceiling.
 */
export function createVouchersRepository(prisma) {
  return {
    /**
     * @param {{
     *   q?: string,
     *   type?: 'payment' | 'receipt' | '',
     *   limit?: number,
     *   offset?: number,
     * }} opts
     */
    async listPage({ q = '', type = '', limit = 100, offset = 0 } = {}) {
      const pageLimit = Math.min(500, Math.max(1, Number(limit) || 100));
      const skip = Math.max(0, Number(offset) || 0);
      const needle = String(q || '').trim().toLowerCase();
      const typeNorm = String(type || '').trim().toLowerCase();

      const arms = [];

      if (typeNorm === 'payment') {
        arms.push(`
          SELECT
            sp.id AS id,
            'payment' AS voucher_type,
            sp.payment_number AS voucher_number,
            sp.supplier_name AS party_name,
            sp.supplier_id AS party_id,
            sp.amount AS amount,
            COALESCE(sp.method, 'cash') AS method,
            sp.notes AS notes,
            sp.created_at AS created_at
          FROM supplier_payments sp
          WHERE NOT ${spRefundSql}
        `);
      } else if (typeNorm === 'receipt') {
        arms.push(`
          SELECT
            sp.id AS id,
            'receipt' AS voucher_type,
            sp.payment_number AS voucher_number,
            sp.supplier_name AS party_name,
            sp.supplier_id AS party_id,
            sp.amount AS amount,
            COALESCE(sp.method, 'cash') AS method,
            sp.notes AS notes,
            sp.created_at AS created_at
          FROM supplier_payments sp
          WHERE ${spRefundSql}
        `);
        arms.push(`
          SELECT
            cp.id AS id,
            'receipt' AS voucher_type,
            cp.payment_number AS voucher_number,
            cp.customer_name AS party_name,
            cp.customer_id AS party_id,
            cp.amount AS amount,
            COALESCE(cp.method, 'cash') AS method,
            cp.notes AS notes,
            cp.created_at AS created_at
          FROM credit_payments cp
        `);
      } else {
        arms.push(`
          SELECT
            sp.id AS id,
            CASE WHEN ${spRefundSql} THEN 'receipt' ELSE 'payment' END AS voucher_type,
            sp.payment_number AS voucher_number,
            sp.supplier_name AS party_name,
            sp.supplier_id AS party_id,
            sp.amount AS amount,
            COALESCE(sp.method, 'cash') AS method,
            sp.notes AS notes,
            sp.created_at AS created_at
          FROM supplier_payments sp
        `);
        arms.push(`
          SELECT
            cp.id AS id,
            'receipt' AS voucher_type,
            cp.payment_number AS voucher_number,
            cp.customer_name AS party_name,
            cp.customer_id AS party_id,
            cp.amount AS amount,
            COALESCE(cp.method, 'cash') AS method,
            cp.notes AS notes,
            cp.created_at AS created_at
          FROM credit_payments cp
        `);
      }

      const unionSql = arms.join('\nUNION ALL\n');
      const whereParams = [];
      let whereSql = '';
      if (needle) {
        const like = `%${needle}%`;
        whereSql = `WHERE (
          LOWER(COALESCE(v.voucher_number,'')) LIKE ?
          OR LOWER(COALESCE(v.party_name,'')) LIKE ?
          OR LOWER(COALESCE(v.method,'')) LIKE ?
          OR LOWER(COALESCE(v.notes,'')) LIKE ?
        )`;
        whereParams.push(like, like, like, like);
      }

      const countRows = await queryRaw(
        prisma,
        `SELECT COUNT(*) AS c FROM (${unionSql}) v ${whereSql}`,
        ...whereParams
      );
      const total = Number(countRows[0]?.c) || 0;

      const rows = await queryRaw(
        prisma,
        `SELECT v.* FROM (${unionSql}) v
         ${whereSql}
         ORDER BY v.created_at DESC
         LIMIT ? OFFSET ?`,
        ...whereParams,
        pageLimit,
        skip
      );

      return {
        items: (rows || []).map((r) => ({
          id: r.id,
          voucherType: r.voucher_type,
          voucherNumber: r.voucher_number,
          partyName: r.party_name,
          partyId: r.party_id,
          amount: Number(r.amount) || 0,
          method: r.method || 'cash',
          notes: r.notes || undefined,
          createdAt: r.created_at,
        })),
        total,
        limit: pageLimit,
        offset: skip,
      };
    },
  };
}
