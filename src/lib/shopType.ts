import type { PrintTemplateConfig } from '@/lib/print/types';

/** Shop type — chosen once during first-run setup, stored in shop settings. */
export type ShopType = 'general' | 'pharmacy';

export const DEFAULT_SHOP_TYPE: ShopType = 'general';

export type ShopTypeOption = {
  value: ShopType;
  label: string;
  description: string;
};

export const SHOP_TYPE_OPTIONS: ShopTypeOption[] = [
  {
    value: 'general',
    label: 'General retail',
    description: 'Kiryana, mixed shop — batch & expiry optional',
  },
  {
    value: 'pharmacy',
    label: 'Pharmacy / medical',
    description: 'Medicines — batch no. & expiry on by default',
  },
];

const SHOP_TYPES = new Set<ShopType>(SHOP_TYPE_OPTIONS.map((o) => o.value));

/** Legacy saves (grocery / mobile / cafe) map to general. */
export function normalizeShopType(raw: unknown): ShopType {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'grocery' || v === 'mobile' || v === 'cafe') return 'general';
  return SHOP_TYPES.has(v as ShopType) ? (v as ShopType) : DEFAULT_SHOP_TYPE;
}

export function getEditionMeta(shopType: ShopType): ShopTypeOption {
  return SHOP_TYPE_OPTIONS.find((o) => o.value === normalizeShopType(shopType)) ?? SHOP_TYPE_OPTIONS[0];
}

export function defaultShowBatchExpiry(shopType: ShopType): boolean {
  return shopType === 'pharmacy';
}

export function resolveShowBatchExpiry(tpl: Pick<PrintTemplateConfig, 'shopType' | 'showBatchExpiry'>): boolean {
  const shopType = normalizeShopType(tpl.shopType);
  if (shopType === 'pharmacy') return true;
  if (typeof tpl.showBatchExpiry === 'boolean') return tpl.showBatchExpiry;
  return defaultShowBatchExpiry(shopType);
}

export function getShopTypeDefaults(shopType: ShopType = DEFAULT_SHOP_TYPE): Pick<
  PrintTemplateConfig,
  | 'shopType'
  | 'showBatchExpiry'
  | 'expiryWarnDays'
  | 'lowStockThreshold'
  | 'enableCustomers'
  | 'enableSuppliers'
  | 'enablePurchases'
> {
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

/** Column / form label for catalog lines (POS, Products, receipts). */
export function productLineLabel(shopType: ShopType | string): string {
  return normalizeShopType(shopType) === 'pharmacy' ? 'Medicine' : 'Item';
}

export function shopTypeLabel(shopType: ShopType): string {
  return getEditionMeta(shopType).label;
}
