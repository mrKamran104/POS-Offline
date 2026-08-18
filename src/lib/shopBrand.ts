import type { ShopBrandPrint } from '@/lib/applyBrandPrint';

export type LockedShopFields = {
  name: string;
  phone: string;
  email: string;
  address: string;
  footerText: string;
  /** Legacy JWTs only — promo now lives on `app`. */
  promoThermal?: string;
  promoA4?: string;
  promoReport?: string;
};

/** Sidebar / login / window title + Powered-by print line. Receipts use `shop`. */
export type LockedAppFields = {
  name: string;
  shortName: string;
  tagline: string;
  promoThermal: string;
  promoA4: string;
  promoReport: string;
};

export type ShopBrandState = {
  locked: boolean;
  shop: LockedShopFields | null;
  iconDataUrl: string | null;
  app: LockedAppFields | null;
  appIconDataUrl: string | null;
  error: string | null;
  /** user = data-folder shop pack; bundled = installer Payilo JWT */
  source?: 'user' | 'bundled' | null;
  print?: ShopBrandPrint | null;
};

export const EMPTY_SHOP_BRAND: ShopBrandState = {
  locked: false,
  shop: null,
  iconDataUrl: null,
  app: null,
  appIconDataUrl: null,
  error: null,
  source: null,
  print: null,
};

let cached: ShopBrandState = EMPTY_SHOP_BRAND;

export function getCachedShopBrand(): ShopBrandState {
  return cached;
}

export function setCachedShopBrand(next: ShopBrandState | null | undefined) {
  cached = next && typeof next === 'object' ? next : EMPTY_SHOP_BRAND;
}

/** JWT present → field is locked when non-empty. Production has no editor; Brand Studio (dev) ignores this. */
export function isLockedShopField(
  shop: LockedShopFields | null | undefined,
  key: keyof LockedShopFields
): boolean {
  if (!shop?.name) return false;
  if (key === 'name') return true;
  return Boolean(String(shop[key] || '').trim());
}
