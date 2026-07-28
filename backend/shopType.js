/** Keep in sync with src/lib/shopType.ts */

export const SHOP_TYPES = ['general', 'pharmacy'];
export const DEFAULT_SHOP_TYPE = 'general';

export function normalizeShopType(raw) {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'grocery') return 'general';
  return SHOP_TYPES.includes(v) ? v : DEFAULT_SHOP_TYPE;
}

export function defaultShowBatchExpiry(shopType) {
  return normalizeShopType(shopType) === 'pharmacy';
}

export function getShopTypeDefaults(shopType = DEFAULT_SHOP_TYPE) {
  const type = normalizeShopType(shopType);
  if (type === 'pharmacy') {
    return {
      shopType: 'pharmacy',
      showBatchExpiry: true,
      expiryWarnDays: 60,
      lowStockThreshold: 15,
      enableSuppliers: false,
      enablePurchases: false,
      enableCustomers: false,
    };
  }
  return {
    shopType: 'general',
    showBatchExpiry: false,
    expiryWarnDays: 30,
    lowStockThreshold: 10,
    enableSuppliers: true,
    enablePurchases: true,
    enableCustomers: true,
  };
}

/** Fill in shop-type defaults for any fields the client left unset. Never overrides an explicit value. */
export function applyShopTypeDefaults(tpl) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  const shopType = normalizeShopType(tpl.shopType);
  const defaults = getShopTypeDefaults(shopType);
  tpl.shopType = shopType;
  if (shopType === 'pharmacy') {
    tpl.showBatchExpiry = true;
  } else if (tpl.showBatchExpiry === undefined) {
    tpl.showBatchExpiry = defaults.showBatchExpiry;
  }
  if (typeof tpl.enableCustomers !== 'boolean') {
    tpl.enableCustomers = defaults.enableCustomers;
  }
  if (typeof tpl.enableSuppliers !== 'boolean') {
    tpl.enableSuppliers = defaults.enableSuppliers;
  }
  if (typeof tpl.enablePurchases !== 'boolean') {
    tpl.enablePurchases = defaults.enablePurchases;
  }
  return tpl;
}
