import type { PrintTemplateConfig } from '@/lib/print/types';

/** Vertical edition baked into each installer / Vite build. */
export type ShopType = 'general' | 'pharmacy' | 'mobile' | 'cafe';

export const DEFAULT_SHOP_TYPE: ShopType = 'general';

export type ShopTypeOption = {
  value: ShopType;
  label: string;
  description: string;
  /** Short name for installer / Start Menu */
  productName: string;
  /** electron-builder appId */
  appId: string;
  /** Setup artifact prefix, e.g. Payilo-Pharmacy-Setup */
  artifactPrefix: string;
  /** Whether this edition has a release build flavor yet */
  buildable: boolean;
};

export const SHOP_TYPE_OPTIONS: ShopTypeOption[] = [
  {
    value: 'general',
    label: 'General retail',
    description: 'Kiryana, mixed shop — batch & expiry optional',
    productName: 'Payilo General',
    appId: 'com.payilo.pos.general',
    artifactPrefix: 'Payilo-General-Setup',
    buildable: true,
  },
  {
    value: 'pharmacy',
    label: 'Pharmacy / medical',
    description: 'Medicines — batch no. & expiry on by default',
    productName: 'Payilo Pharmacy',
    appId: 'com.payilo.pos.pharmacy',
    artifactPrefix: 'Payilo-Pharmacy-Setup',
    buildable: true,
  },
  {
    value: 'mobile',
    label: 'Mobile shop',
    description: 'Phones & accessories — IMEI stock + supported models',
    productName: 'Payilo Mobile',
    appId: 'com.payilo.pos.mobile',
    artifactPrefix: 'Payilo-Mobile-Setup',
    buildable: true,
  },
  {
    value: 'cafe',
    label: 'Cafe / restaurant',
    description: 'Tables, kitchen, delivery (coming soon)',
    productName: 'Payilo Cafe',
    appId: 'com.payilo.pos.cafe',
    artifactPrefix: 'Payilo-Cafe-Setup',
    buildable: false,
  },
];

const SHOP_TYPES = new Set<ShopType>(SHOP_TYPE_OPTIONS.map((o) => o.value));

/** Legacy saves (grocery) map to general. */
export function normalizeShopType(raw: unknown): ShopType {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'grocery') return 'general';
  return SHOP_TYPES.has(v as ShopType) ? (v as ShopType) : DEFAULT_SHOP_TYPE;
}

export function getEditionMeta(shopType: ShopType = getBuiltEdition()): ShopTypeOption {
  return SHOP_TYPE_OPTIONS.find((o) => o.value === normalizeShopType(shopType)) ?? SHOP_TYPE_OPTIONS[0];
}

/**
 * Edition locked at build time (`VITE_SHOP_EDITION`).
 * Not changeable from Settings — separate installers per vertical.
 */
export function getBuiltEdition(): ShopType {
  return normalizeShopType(import.meta.env.VITE_SHOP_EDITION);
}

export function defaultShowBatchExpiry(shopType: ShopType): boolean {
  return shopType === 'pharmacy';
}

export function resolveShowBatchExpiry(tpl: Pick<PrintTemplateConfig, 'shopType' | 'showBatchExpiry'>): boolean {
  const edition = getBuiltEdition();
  if (edition === 'pharmacy') return true;
  if (typeof tpl.showBatchExpiry === 'boolean') return tpl.showBatchExpiry;
  return defaultShowBatchExpiry(edition);
}

export function getShopTypeDefaults(shopType: ShopType = getBuiltEdition()): Pick<
  PrintTemplateConfig,
  'shopType' | 'showBatchExpiry' | 'expiryWarnDays' | 'lowStockThreshold' | 'enableCustomers'
> {
  const type = normalizeShopType(shopType);
  if (type === 'pharmacy') {
    return {
      shopType: 'pharmacy',
      showBatchExpiry: true,
      expiryWarnDays: 60,
      lowStockThreshold: 15,
      enableCustomers: false,
    };
  }
  if (type === 'mobile') {
    return {
      shopType: 'mobile',
      showBatchExpiry: false,
      expiryWarnDays: 30,
      lowStockThreshold: 5,
      enableCustomers: true,
    };
  }
  if (type === 'cafe') {
    return {
      shopType: 'cafe',
      showBatchExpiry: false,
      expiryWarnDays: 14,
      lowStockThreshold: 10,
      enableCustomers: true,
    };
  }
  return {
    shopType: 'general',
    showBatchExpiry: false,
    expiryWarnDays: 30,
    lowStockThreshold: 10,
    enableCustomers: true,
  };
}

export function shopTypeLabel(shopType: ShopType): string {
  return getEditionMeta(shopType).label;
}
