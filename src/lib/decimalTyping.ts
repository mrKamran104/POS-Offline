/** Allow typing decimals like "9." / "9.08" without wiping the trailing dot. Caps fraction digits. */

const DEFAULT_MAX_FRAC = 2;

export function sanitizeDecimalTyping(
  raw: string,
  maxFractionDigits: number = DEFAULT_MAX_FRAC
): string {
  const maxFrac = Math.max(0, Math.floor(maxFractionDigits));
  const cleaned = String(raw ?? '').replace(/[^\d.]/g, '');
  if (!cleaned) return '';
  const dot = cleaned.indexOf('.');
  if (dot < 0) return cleaned.replace(/^0+(?=\d)/, '') || cleaned;
  const intPart = cleaned.slice(0, dot).replace(/^0+(?=\d)/, '') || '0';
  const frac = cleaned.slice(dot + 1).replace(/\./g, '').slice(0, maxFrac);
  return `${intPart}.${frac}`;
}

/** True when the string is still an incomplete decimal (e.g. "" , "." , "9."). */
export function isIncompleteDecimal(raw: string): boolean {
  const s = String(raw ?? '').trim();
  if (s === '' || s === '.') return true;
  return /^\d+\.$/.test(s);
}

/** Round to N decimal places (default 2). */
export function roundDecimal(n: number, digits: number = DEFAULT_MAX_FRAC): number {
  const d = Math.max(0, Math.floor(digits));
  const f = 10 ** d;
  return Math.round((Number(n) || 0) * f) / f;
}

/** Parse a typed decimal; returns null while incomplete. Rounded to maxFractionDigits. */
export function parseDecimalTyping(
  raw: string,
  maxFractionDigits: number = DEFAULT_MAX_FRAC
): number | null {
  const s = String(raw ?? '').trim();
  if (isIncompleteDecimal(s)) return null;
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return null;
  return roundDecimal(n, maxFractionDigits);
}

/** Display helper: up to 2 decimals, trim trailing zeros optional — keep 2dp for money-like. */
export function formatDecimalPlaceholder(): string {
  return '0.00';
}
