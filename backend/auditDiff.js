/**
 * Build readable before→after field lists for audit meta.changes.
 */

const SENSITIVE_FIELD = /password|passphrase|secret|token|salt|hash|managerPin|pin$/i;

function isPlainObject(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

/** Prisma Decimal / numeric-ish → number when possible. */
function toNumberIfPossible(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) {
    return Number(v);
  }
  if (isPlainObject(v) && typeof v.toNumber === 'function') {
    try {
      const n = v.toNumber();
      return Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  }
  if (isPlainObject(v) && typeof v.toString === 'function' && v.constructor?.name === 'Decimal') {
    const n = Number(String(v));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Normalize values for comparison / display (never store raw secrets). */
export function normalizeAuditValue(v) {
  if (v == null) return null;
  if (typeof v === 'boolean') return v;
  const asNum = toNumberIfPossible(v);
  if (asNum != null && (typeof v === 'number' || typeof v === 'object' || typeof v === 'string')) {
    // Keep pure numeric strings / Decimals as numbers; leave non-numeric strings alone.
    if (typeof v === 'number' || typeof v === 'object') return asNum;
    if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return asNum;
  }
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const s = v.trim();
    return s === '' ? null : s;
  }
  if (Array.isArray(v)) {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  if (isPlainObject(v)) {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v);
}

export function auditValuesEqual(a, b) {
  const na = normalizeAuditValue(a);
  const nb = normalizeAuditValue(b);
  if (na == null && nb == null) return true;
  if (typeof na === 'number' && typeof nb === 'number') {
    return Math.abs(na - nb) < 0.0001;
  }
  return String(na) === String(nb);
}

/**
 * Flatten nested plain objects to dotted keys for template diffs.
 * Arrays / scalars stay as leaf values.
 */
export function flattenAuditObject(obj, prefix = '', out = {}) {
  if (!isPlainObject(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (!k || SENSITIVE_FIELD.test(k)) continue;
    const key = prefix ? `${prefix}.${k}` : k;
    if (isPlainObject(v) && !Array.isArray(v)) {
      flattenAuditObject(v, key, out);
    } else {
      out[key] = v;
    }
  }
  return out;
}

/**
 * @param {Record<string, unknown>} before
 * @param {Record<string, unknown>} after
 * @param {string[] | null} [fields] — if omitted, union of keys
 * @returns {{ field: string, from: unknown, to: unknown }[]}
 */
export function collectChanges(before = {}, after = {}, fields = null) {
  const keys =
    fields ||
    [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].sort();
  const changes = [];
  for (const field of keys) {
    if (!field || SENSITIVE_FIELD.test(field)) continue;
    const fromRaw = before?.[field];
    const toRaw = after?.[field];
    if (auditValuesEqual(fromRaw, toRaw)) continue;
    changes.push({
      field,
      from: normalizeAuditValue(fromRaw),
      to: normalizeAuditValue(toRaw),
    });
  }
  return changes;
}

/** Diff including nested objects (invoice template thermal/a4, etc.). */
export function collectNestedChanges(before = {}, after = {}) {
  return collectChanges(flattenAuditObject(before || {}), flattenAuditObject(after || {}));
}

/** Merge changes into audit meta (omit meta entirely when empty unless force). */
export function withChangesMeta(meta, changes, { always = false } = {}) {
  if (!changes?.length && !always) return meta ?? undefined;
  return { ...(meta || {}), changes: changes || [] };
}

/** Short summary suffix e.g. " — name, selling_price (+1)". */
export function changesSummarySuffix(changes, maxFields = 4) {
  if (!changes?.length) return '';
  const names = changes.map((c) => c.field);
  const shown = names.slice(0, maxFields).join(', ');
  const more = names.length > maxFields ? ` (+${names.length - maxFields})` : '';
  return ` — ${shown}${more}`;
}
