import type { PrintTemplateConfig } from '@/lib/print/types';
import { getEditionBrand, getEditionProductName, type EditionId } from '@/lib/branding';

/** Shop edition — locked by SHOP_TYPE (pharmacy | general). */
export type ShopType = EditionId;

const DEFAULT_SHOP_TYPE: ShopType = 'pharmacy';

type ShopTypeOption = {
  value: ShopType;
  label: string;
  description: string;
};

const SHOP_TYPE_OPTIONS: ShopTypeOption[] = [
  {
    value: 'pharmacy',
    label: getEditionBrand('pharmacy').name,
    description: 'Medicines — batch no. & expiry on by default',
  },
  {
    value: 'general',
    label: getEditionBrand('general').name,
    description: 'Kiryana, mixed shop — batch & expiry optional',
  },
];

const SHOP_TYPES = new Set<ShopType>(SHOP_TYPE_OPTIONS.map((o) => o.value));

/** Legacy saves (grocery / mobile / cafe / choose) map to pharmacy default or general. */
export function normalizeShopType(raw: unknown): ShopType {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'grocery' || v === 'mobile' || v === 'cafe' || v === 'retail' || v === 'kiryana') {
    return 'general';
  }
  if (v === 'pharmacy' || v === 'medical') return 'pharmacy';
  return SHOP_TYPES.has(v as ShopType) ? (v as ShopType) : DEFAULT_SHOP_TYPE;
}

export function defaultShowBatchExpiry(shopType: ShopType): boolean {
  return shopType === 'pharmacy';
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
  | 'enableQuotations'
  | 'taxEnabled'
  | 'taxLabel'
> {
  const type = normalizeShopType(shopType);
  if (type === 'pharmacy') {
    return {
      shopType: 'pharmacy',
      showBatchExpiry: true,
      expiryWarnDays: 60,
      lowStockThreshold: 15,
      enableSuppliers: true,
      enablePurchases: true,
      enableQuotations: true,
      enableCustomers: false,
      taxEnabled: false,
      taxLabel: 'Sales Tax',
    };
  }
  return {
    shopType: 'general',
    showBatchExpiry: false,
    expiryWarnDays: 30,
    lowStockThreshold: 10,
    enableSuppliers: true,
    enablePurchases: true,
    enableQuotations: true,
    enableCustomers: true,
    taxEnabled: false,
    taxLabel: 'VAT',
  };
}

/** Column / form label for catalog lines (POS, Products, receipts). */
export function productLineLabel(_shopType: ShopType | string): string {
  return 'Item Name';
}

/** Product brand name for the edition (Payilo Pharmacy / Payilo Retail). */
export function shopTypeLabel(shopType: ShopType): string {
  return getEditionProductName(shopType);
}
