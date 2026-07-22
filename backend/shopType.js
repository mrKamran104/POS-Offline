/** Keep in sync with src/lib/shopType.ts */

export const SHOP_TYPES = ['general', 'pharmacy'];
export const DEFAULT_SHOP_TYPE = 'general';

export function normalizeShopType(raw) {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (v === 'grocery') return 'general';
  return SHOP_TYPES.includes(v) ? v : DEFAULT_SHOP_TYPE;
}

export function defaultShowBatchExpiry(shopType) {
  return normalizeShopType(shopType) === 'pharmacy';
}

export function getShopTypeDefaults(shopType) {
  const type = normalizeShopType(shopType);
  if (type === 'pharmacy') {
    return {
      shopType: 'pharmacy',
      showBatchExpiry: true,
      expiryWarnDays: 60,
      lowStockThreshold: 15,
    };
  }
  return {
    shopType: 'general',
    showBatchExpiry: false,
    expiryWarnDays: 30,
    lowStockThreshold: 10,
  };
}
