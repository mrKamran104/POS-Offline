import { DEFAULT_LOW_STOCK_THRESHOLD } from '@/lib/print/types';

/** Shop default from Settings — used when a product has no reorder level (0 or missing). */
export function resolveReorderLevel(
  product: { reorderLevel?: number | null },
  defaultReorder = DEFAULT_LOW_STOCK_THRESHOLD
): number {
  const reorder = Number(product.reorderLevel);
  if (Number.isFinite(reorder) && reorder > 0) return Math.floor(reorder);
  const fallback = Math.floor(Number(defaultReorder));
  return Math.max(1, Number.isFinite(fallback) ? fallback : DEFAULT_LOW_STOCK_THRESHOLD);
}

export function isProductLowStock(
  product: { stock?: number; reorderLevel?: number | null },
  defaultReorder = DEFAULT_LOW_STOCK_THRESHOLD
): boolean {
  const stock = Number(product.stock) || 0;
  if (stock <= 0) return false;
  return stock <= resolveReorderLevel(product, defaultReorder);
}

export function emptyProductForm(defaultReorder = DEFAULT_LOW_STOCK_THRESHOLD) {
  return String(Math.max(1, Math.floor(defaultReorder) || DEFAULT_LOW_STOCK_THRESHOLD));
}
