export type LockedShopFields = {
  name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  /** Receipt / A4 / report page footer (empty = no Payilo line). */
  promo: string;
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
