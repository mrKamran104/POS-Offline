import crypto from 'crypto';

const CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Validation window: 1 day to 1 year. Longer periods delay offline revoke. */
export const MIN_VALIDATION_PERIOD_DAYS = 1;
export const MAX_VALIDATION_PERIOD_DAYS = 365;
export const DEFAULT_VALIDATION_PERIOD_DAYS = 30;

/** Per-license override — not a row in license_plans */
export const CUSTOM_PLAN_SLUG = 'custom';

export function isCustomPlanSlug(slug) {
  return String(slug || '').trim().toLowerCase() === CUSTOM_PLAN_SLUG;
}

/** Reject 0 / negative / NaN — do not silently coerce to 1. */
export function parseMaxDevices(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) {
    const err = new Error('maxDevices must be an integer of at least 1');
    err.status = 400;
    throw err;
  }
  return Math.max(1, Math.round(n));
}

export function clampValidationPeriodDays(days) {
  const n = Number(days);
  if (!Number.isFinite(n)) return DEFAULT_VALIDATION_PERIOD_DAYS;
  return Math.min(
    MAX_VALIDATION_PERIOD_DAYS,
    Math.max(MIN_VALIDATION_PERIOD_DAYS, Math.round(n))
  );
}

export function generateLicenseKey() {
  const segment = () =>
    Array.from({ length: 4 }, () => CHARSET[crypto.randomInt(0, CHARSET.length)]).join('');
  return `PAYILO-${segment()}-${segment()}-${segment()}`;
}

export function normalizeLicenseKey(key) {
  return (key || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidLicenseKeyFormat(key) {
  return /^PAYILO-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(normalizeLicenseKey(key));
}

export function hashFingerprint(fingerprintHash) {
  return crypto.createHash('sha256').update(String(fingerprintHash)).digest('hex');
}
