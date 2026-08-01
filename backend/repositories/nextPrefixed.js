import { queryRaw } from '../utils/rawSql.js';

/**
 * Shared "PREFIX-000123" sequence-number generator for Prisma-backed document
 * tables (purchases, expenses, quotations, invoices, returns, purchase_returns...).
 * Reads the current max suffix for the prefix and returns the next zero-padded
 * number. Must be called with a client bound to the surrounding transaction
 * (or the root client for autocommit callers) so the read is consistent with
 * the row about to be inserted.
 */
export async function nextPrefixed(prisma, table, column, prefix) {
  const like = `${prefix}-%`;
  const rows = await queryRaw(
    prisma,
    `SELECT ${column} AS n FROM ${table} WHERE ${column} LIKE ?`,
    like
  );
  let max = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const row of rows) {
    const m = String(row.n || '').match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
  }
  return `${prefix}-${String(max + 1).padStart(6, '0')}`;
}
