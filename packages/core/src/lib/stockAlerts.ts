import { DEFAULT_LOW_STOCK_THRESHOLD } from '@/lib/print/types';
import { productTabletsAvailable, resolvePackQty, usesStripLooseStock } from '@/lib/looseStock';

/** Shop default from Settings — used when a product has no reorder level (null/blank).
 * Explicit 0 disables low-stock alerts for that product. */
export function resolveReorderLevel(
  product: { reorderLevel?: number | null },
  defaultReorder = DEFAULT_LOW_STOCK_THRESHOLD
): number {
  if (product.reorderLevel === 0) return 0;
  const reorder = Number(product.reorderLevel);
  if (Number.isFinite(reorder) && reorder === 0) return 0;
  if (Number.isFinite(reorder) && reorder > 0) return Math.floor(reorder);
  const fallback = Math.floor(Number(defaultReorder));
  return Math.max(1, Number.isFinite(fallback) ? fallback : DEFAULT_LOW_STOCK_THRESHOLD);
}

export function productOnHandUnits(product: {
  stock?: number;
  looseQty?: number;
  reorderLevel?: number | null;
  unit?: string;
  packSize?: string;
  unitsPerPack?: number;
}): number {
  const pack = resolvePackQty(product);
  if (usesStripLooseStock(product) && pack) {
    return productTabletsAvailable(product, pack) / pack;
  }
  return Number(product.stock) || 0;
}

export function isProductLowStock(
  product: {
    stock?: number;
    looseQty?: number;
    reorderLevel?: number | null;
    unit?: string;
    packSize?: string;
    unitsPerPack?: number;
  },
  defaultReorder = DEFAULT_LOW_STOCK_THRESHOLD
): boolean {
  const onHand = productOnHandUnits(product);
  if (onHand <= 0) return false;
  const reorder = resolveReorderLevel(product, defaultReorder);
  if (reorder <= 0) return false;
  return onHand <= reorder;
}

export function emptyProductForm(defaultReorder = DEFAULT_LOW_STOCK_THRESHOLD) {
  return String(Math.max(1, Math.floor(defaultReorder) || DEFAULT_LOW_STOCK_THRESHOLD));
}
