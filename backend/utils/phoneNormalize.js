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
