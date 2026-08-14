export type LockedShopFields = {
  name: string;
  shortName: string;
  tagline: string;
  shortTagline: string;
  phone: string;
  email: string;
  address: string;
  promoThermal: string;
  promoA4: string;
  promoReport: string;
};

export type ShopBrandState = {
  locked: boolean;
  shop: LockedShopFields | null;
  iconDataUrl: string | null;
  error: string | null;
};

export const EMPTY_SHOP_BRAND: ShopBrandState = {
  locked: false,
  shop: null,
  iconDataUrl: null,
  error: null,
};

let cached: ShopBrandState = EMPTY_SHOP_BRAND;

export function getCachedShopBrand(): ShopBrandState {
  return cached;
}

export function setCachedShopBrand(next: ShopBrandState | null | undefined) {
  cached = next && typeof next === 'object' ? next : EMPTY_SHOP_BRAND;
}

/** JWT locks a field only when that value is non-empty. Omit or blank in JSON → editable in the app. `name` is always locked when branding is valid. */
export function isLockedShopField(
  shop: LockedShopFields | null | undefined,
  key: keyof LockedShopFields
): boolean {
  if (!shop?.name) return false;
  if (key === 'name') return true;
  return Boolean(String(shop[key] || '').trim());
}
