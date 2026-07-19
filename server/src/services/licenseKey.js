import crypto from 'crypto';

const CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Short offline windows so admin block/revoke takes effect sooner. */
export const MIN_VALIDATION_PERIOD_DAYS = 7;
export const MAX_VALIDATION_PERIOD_DAYS = 30;
export const DEFAULT_VALIDATION_PERIOD_DAYS = 30;

export const PLAN_PRESETS = {
  starter: { planName: 'starter', maxDevices: 1, validationPeriodDays: 14 },
  standard: { planName: 'standard', maxDevices: 2, validationPeriodDays: 30 },
  professional: { planName: 'professional', maxDevices: 5, validationPeriodDays: 30 },
  enterprise: { planName: 'enterprise', maxDevices: 10, validationPeriodDays: 30 },
};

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
