import { SETTINGS_FIELD_LIMITS } from './printLimits.js';

/** Keep in sync with DEFAULT_LOW_STOCK_THRESHOLD in src/lib/print/types.ts */
export const DEFAULT_REORDER_LEVEL = 10;

/** Keep in sync with DEFAULT_PRINT_TEMPLATE.expiryWarnDays in src/lib/print/types.ts */
export const DEFAULT_EXPIRY_WARN_DAYS = 30;

export function getDefaultExpiryWarnDays(db) {
  try {
    const row = db.prepare('SELECT template_config FROM invoice_settings LIMIT 1').get();
    if (!row?.template_config) return DEFAULT_EXPIRY_WARN_DAYS;
    const tpl = JSON.parse(row.template_config);
    const n = Number(tpl.expiryWarnDays);
    if (!Number.isFinite(n)) return DEFAULT_EXPIRY_WARN_DAYS;
    return Math.min(
      SETTINGS_FIELD_LIMITS.expiryMax,
      Math.max(SETTINGS_FIELD_LIMITS.expiryMin, Math.floor(n))
    );
  } catch {
    return DEFAULT_EXPIRY_WARN_DAYS;
  }
}

export function getDefaultReorderLevel(db) {
  try {
    const row = db.prepare('SELECT template_config FROM invoice_settings LIMIT 1').get();
    if (!row?.template_config) return DEFAULT_REORDER_LEVEL;
    const tpl = JSON.parse(row.template_config);
    const n = Number(tpl.lowStockThreshold);
    if (!Number.isFinite(n)) return DEFAULT_REORDER_LEVEL;
    return Math.min(
      SETTINGS_FIELD_LIMITS.lowStockMax,
      Math.max(SETTINGS_FIELD_LIMITS.lowStockMin, Math.floor(n))
    );
  } catch {
    return DEFAULT_REORDER_LEVEL;
  }
}

export function resolveReorderLevel(reorderLevel, defaultReorder = DEFAULT_REORDER_LEVEL) {
  // Explicit 0 = disable low-stock alerts for this product.
  if (reorderLevel === 0 || reorderLevel === '0') return 0;
  const reorder = Number(reorderLevel);
  if (Number.isFinite(reorder) && reorder === 0) return 0;
  if (Number.isFinite(reorder) && reorder > 0) return Math.floor(reorder);
  const fallback = Math.floor(Number(defaultReorder));
  return Math.max(1, Number.isFinite(fallback) ? fallback : DEFAULT_REORDER_LEVEL);
}

export function isProductLowStock(
  stock,
  reorderLevel,
  defaultReorder = DEFAULT_REORDER_LEVEL,
  looseQty = 0,
  pack = 0
) {
  const strips = Number(stock) || 0;
  const loose = Number(looseQty) || 0;
  const p = Number(pack) || 0;
  const effective = p > 1 ? strips + loose / p : strips;
  if (effective <= 0) return false;
  const reorder = resolveReorderLevel(reorderLevel, defaultReorder);
  if (reorder <= 0) return false;
  return effective <= reorder;
}
