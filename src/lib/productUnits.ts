import { normalizeShopType, type ShopType } from '@/lib/shopType';

/**
 * Pharmacy master — Pack opens pack/loose (pieces) mode.
 * Legacy Strip / Tablet / Loose still work when already saved on a product.
 */
export const PHARMACY_PRODUCT_UNITS = ['Pack', 'Bottle', 'Box', 'Pcs', 'Kg', 'Liter'] as const;

/** General retail — Pack for multi-piece bags (e.g. diapers); plain units otherwise. */
export const GENERAL_PRODUCT_UNITS = [
  'Pcs',
  'Pack',
  'Box',
  'Kg',
  'Gram',
  'Liter',
  'Bottle',
  'Dozen',
] as const;

export function defaultProductUnit(shopType: ShopType | string): string {
  return normalizeShopType(shopType) === 'pharmacy' ? 'Pack' : 'Pcs';
}

/** Dropdown options; keeps a legacy saved unit visible so edits don't blank. */
export function productUnitOptions(
  shopType: ShopType | string,
  savedUnit?: string | null
): string[] {
  const base =
    normalizeShopType(shopType) === 'pharmacy'
      ? [...PHARMACY_PRODUCT_UNITS]
      : [...GENERAL_PRODUCT_UNITS];
  const saved = String(savedUnit || '').trim();
  if (!saved) return base;
  if (base.some((u) => u.toLowerCase() === saved.toLowerCase())) return base;
  return [...base, saved];
}
