import { SETTINGS_FIELD_LIMITS } from './printLimits.js';
import {
  defaultExpiryWarnDaysFromTemplate,
  defaultReorderLevelFromTemplate,
} from './templateConfig.js';

/** Keep in sync with DEFAULT_LOW_STOCK_THRESHOLD in src/lib/print/types.ts */
export const DEFAULT_REORDER_LEVEL = 10;

/** Keep in sync with DEFAULT_PRINT_TEMPLATE.expiryWarnDays in src/lib/print/types.ts */
export const DEFAULT_EXPIRY_WARN_DAYS = 30;

export function getDefaultExpiryWarnDays(tpl) {
  try {
    return defaultExpiryWarnDaysFromTemplate(tpl || {});
  } catch {
    return DEFAULT_EXPIRY_WARN_DAYS;
  }
}

export function getDefaultReorderLevel(tpl) {
  try {
    return defaultReorderLevelFromTemplate(tpl || {});
  } catch {
    return DEFAULT_REORDER_LEVEL;
  }
}

export function resolveReorderLevel(reorderLevel, defaultReorder = DEFAULT_REORDER_LEVEL) {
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
