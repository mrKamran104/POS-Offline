/**
 * Digits-only phone key for uniqueness (0300-1234567 ≡ 03001234567).
 */

export function normalizePhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  // PK mobile: 923XXXXXXXXX → 03XXXXXXXXX
  if (digits.length === 12 && digits.startsWith('92')) {
    return `0${digits.slice(2)}`;
  }
  if (digits.length === 11 && digits.startsWith('3')) {
    return `0${digits}`;
  }
  return digits;
}

/** True if another row in table already uses the same normalized phone. */
export function phoneAlreadyTaken(db, table, phone, excludeId = null) {
  const key = normalizePhoneKey(phone);
  if (!key) return false;
  const rows = db.prepare(`SELECT id, phone FROM ${table}`).all();
  return rows.some(
    (r) => r.id !== excludeId && normalizePhoneKey(r.phone) === key
  );
}

export function nextPrefixedNumber(db, table, column, prefix) {
  const like = `${prefix}-%`;
  const rows = db
    .prepare(`SELECT ${column} AS n FROM ${table} WHERE ${column} LIKE ?`)
    .all(like);
  let max = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const row of rows) {
    const m = String(row.n || '').match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
  }
  return `${prefix}-${String(max + 1).padStart(6, '0')}`;
}
