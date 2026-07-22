import type { PrintTemplateConfig } from '@/lib/print/types';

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
    description: 'Kiryana, mixed shop — turn batch & expiry on from toggle if needed',
  },
  {
    value: 'pharmacy',
    label: 'Pharmacy / medical',
    description: 'Medicines — batch no. & expiry on by default',
  },
];

const SHOP_TYPES = new Set<ShopType>(SHOP_TYPE_OPTIONS.map((o) => o.value));

/** Legacy saves (grocery) map to general. */
export function normalizeShopType(raw: unknown): ShopType {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (v === 'grocery') return 'general';
  return SHOP_TYPES.has(v as ShopType) ? (v as ShopType) : DEFAULT_SHOP_TYPE;
}

export function defaultShowBatchExpiry(shopType: ShopType): boolean {
  return shopType === 'pharmacy';
}

export function resolveShowBatchExpiry(tpl: Pick<PrintTemplateConfig, 'shopType' | 'showBatchExpiry'>): boolean {
  if (typeof tpl.showBatchExpiry === 'boolean') return tpl.showBatchExpiry;
  return defaultShowBatchExpiry(normalizeShopType(tpl.shopType));
}

export function getShopTypeDefaults(shopType: ShopType): Pick<
  PrintTemplateConfig,
  'shopType' | 'showBatchExpiry' | 'expiryWarnDays' | 'lowStockThreshold'
> {
  if (shopType === 'pharmacy') {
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

export function shopTypeLabel(shopType: ShopType): string {
  return SHOP_TYPE_OPTIONS.find((o) => o.value === normalizeShopType(shopType))?.label ?? 'General retail';
}
