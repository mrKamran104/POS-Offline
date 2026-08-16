/**
 * Digits-only phone key for uniqueness (0300-1234567 ≡ 03001234567).
 */

export function normalizePhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('92')) {
    return `0${digits.slice(2)}`;
  }
  if (digits.length === 11 && digits.startsWith('3')) {
    return `0${digits}`;
  }
  return digits;
}

/** Stored / typed forms that collapse to the same normalizePhoneKey. */
export function phoneLookupVariants(phone) {
  const key = normalizePhoneKey(phone);
  if (!key) return [];
  const variants = new Set([key]);
  if (key.startsWith('0') && key.length > 1) {
    variants.add(`92${key.slice(1)}`);
    variants.add(key.slice(1));
  }
  return [...variants];
}

/** SQLite expression: strip common punctuation so digits can be compared. */
export const PHONE_DIGITS_SQL = `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone,''), '-', ''), ' ', ''), '+', ''), '(', ''), ')', ''), '.', ''), '/', '')`;
