import { sanitizeTemplateConfig } from './printLimits.js';
import { SETTINGS_FIELD_LIMITS } from './printLimits.js';
import { DEFAULT_REORDER_LEVEL, DEFAULT_EXPIRY_WARN_DAYS } from './stockAlerts.js';

/** Parse and sanitize invoice_settings.template_config JSON. */
export function parseTemplateConfig(rawJson) {
  let raw = {};
  if (rawJson) {
    try {
      raw = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    } catch {
      raw = {};
    }
  }
  return sanitizeTemplateConfig(raw) || {};
}

export function templateShopTimezone(tpl) {
  const tz = String(tpl?.timezone || '').trim();
  return tz || 'Asia/Karachi';
}

export function isBatchInventoryEnabledFromTemplate(tpl) {
  return Boolean(tpl?.showBatchExpiry);
}

export function defaultReorderLevelFromTemplate(tpl) {
  const n = Number(tpl?.lowStockThreshold);
  if (!Number.isFinite(n)) return DEFAULT_REORDER_LEVEL;
  return Math.min(
    SETTINGS_FIELD_LIMITS.lowStockMax,
    Math.max(SETTINGS_FIELD_LIMITS.lowStockMin, Math.floor(n))
  );
}

export function defaultExpiryWarnDaysFromTemplate(tpl) {
  const n = Number(tpl?.expiryWarnDays);
  if (!Number.isFinite(n)) return DEFAULT_EXPIRY_WARN_DAYS;
  return Math.min(
    SETTINGS_FIELD_LIMITS.expiryMax,
    Math.max(SETTINGS_FIELD_LIMITS.expiryMin, Math.floor(n))
  );
}
