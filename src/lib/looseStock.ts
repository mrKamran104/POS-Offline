import type { Product, ProductBatch } from '@/types/pos';

export type SaleUnit = 'strip' | 'loose';

/** Table column / form labels — generic (Pcs, Strip, Box, etc.). */
export const UNITS_COLUMN_LABEL = 'Units';
export const LOOSE_COLUMN_LABEL = 'Loose (tabs)';

export const UNITS_COLUMN_HELP =
  'full pack count on the bill — pcs, strip, box, etc.';

export const LOOSE_COLUMN_HELP =
  'open tablets inside a pack — less than pack size. only when pack size is greater than 1.';

/** True when any line needs a separate loose-qty column (pharmacy pack > 1). */
export function usesLooseQtyColumn(lines: { unitsPerPack?: number }[]): boolean {
  return lines.some((l) => (Number(l.unitsPerPack) || 0) > 1);
}

export function looseQtyInputTitle(action = 'enter'): string {
  return `Loose (tabs) to ${action} — less than pack size`;
}

/** POS / quotation toggle — compact unit mode label. */
export function saleUnitToggleLabel(saleUnit: SaleUnit): string {
  return saleUnit === 'loose' ? 'Loose' : UNITS_COLUMN_LABEL;
}

export function resolvePackQty(
  product: Pick<Product, 'unit' | 'packSize' | 'unitsPerPack'> | undefined
): number | null {
  if (!product) return null;
  const explicit = Number(product.unitsPerPack) || 0;
  if (explicit > 1) return explicit;

  const parsePackSize = (): number | null => {
    const s = String(product.packSize || '').trim();
    // Only tablet packs like 10's / 10s / 10 — never 100ml
    const m = s.match(/^(\d+)\s*'?s?\s*$/i);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) && n > 1 ? n : null;
  };

  const u = String(product.unit || '').toLowerCase();
  const stripLike = u === 'strip' || u === 'tablet' || u === 'loose';
  if (stripLike) return parsePackSize();

  return null;
}

/** True when product should show strips + loose tablets (not plain integer stock). */
export function usesStripLooseStock(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): boolean {
  const pack = resolvePackQty(product);
  if (!pack || pack <= 1) return false;
  const loose = Number(product.looseQty) || 0;
  if (loose > 0) return true;
  const u = String(product.unit || '').toLowerCase();
  return u === 'strip' || u === 'tablet' || u === 'loose' || (Number(product.unitsPerPack) || 0) > 1;
}

/** Stock label for lists / lookup — e.g. `3 Str + 5 Tab`. */
export function formatProductStockLabel(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): string {
  const pack = resolvePackQty(product);
  if (usesStripLooseStock(product) && pack) {
    return formatLooseStockDisplay(
      Number(product.stock) || 0,
      Number(product.looseQty) || 0,
      pack,
      product.unit || 'Tab'
    );
  }
  return String(Number(product.stock) || 0);
}

export function isProductOutOfStock(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): boolean {
  const pack = resolvePackQty(product);
  if (usesStripLooseStock(product) && pack) {
    return productTabletsAvailable(product, pack) < 1;
  }
  return (Number(product.stock) || 0) < 1;
}

export function isLooseCapableProduct(
  product: Pick<Product, 'unit' | 'packSize' | 'unitsPerPack'> | undefined
): boolean {
  return resolvePackQty(product) != null;
}

export function formatLooseStockDisplay(
  strips: number,
  looseQty: number,
  pack: number,
  unit = 'Pcs'
): string {
  const s = Math.max(0, Math.floor(strips));
  const lo = Math.max(0, Math.round(looseQty * 100) / 100);
  if (pack <= 1) return `${s} ${unit}`;
  if (s > 0 && lo > 0) return `${s} ${UNITS_COLUMN_LABEL} + ${lo} Loose`;
  if (s > 0) return `${s} ${UNITS_COLUMN_LABEL}`;
  if (lo > 0) return `${lo} Loose`;
  return '0';
}

/** Pharmacy screens — Strip / Tab (Products, Stock Report, Stock Adjust). */
export function formatStripTabStockDisplay(
  strips: number,
  looseQty: number,
  pack: number,
  unit = 'Pcs'
): string {
  const s = Math.max(0, Math.floor(strips));
  const lo = Math.max(0, Math.round(looseQty * 100) / 100);
  if (pack <= 1) return `${s} ${unit}`;
  if (s > 0 && lo > 0) return `${s} Strip + ${lo} Tab`;
  if (s > 0) return `${s} Strip`;
  if (lo > 0) return `${lo} Tab`;
  return '0';
}

export function formatProductStripTabStockLabel(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): string {
  const pack = resolvePackQty(product);
  if (usesStripLooseStock(product) && pack) {
    return formatStripTabStockDisplay(
      Number(product.stock) || 0,
      Number(product.looseQty) || 0,
      pack,
      product.unit || 'Tab'
    );
  }
  return String(Number(product.stock) || 0);
}

export function productTabletsAvailable(
  product: Pick<Product, 'stock' | 'looseQty' | 'unitsPerPack' | 'packSize' | 'unit'>,
  pack: number
): number {
  const strips = Number(product.stock) || 0;
  const loose = Number(product.looseQty) || 0;
  return strips * pack + loose;
}

export function batchTabletsAvailable(batch: Pick<ProductBatch, 'quantity' | 'looseQty'>, pack: number): number {
  return (Number(batch.quantity) || 0) * pack + (Number(batch.looseQty) || 0);
}

export function formatSaleQtyLabel(qty: number, saleUnit: SaleUnit, pack: number): string {
  if (saleUnit === 'loose' && pack > 1) {
    const tabs = Math.round(qty * 100) / 100;
    return `${tabs} Loose`;
  }
  if (pack > 1 && saleUnit === 'strip') {
    return `${qty} ${UNITS_COLUMN_LABEL}`;
  }
  return `${qty}`;
}

export function stripPriceToTabletPrice(stripPrice: number, pack: number): number {
  if (pack <= 0) return stripPrice;
  return Math.round((stripPrice / pack) * 10000) / 10000;
}

export function lineTotal(qty: number, unitPrice: number): number {
  return Math.round(qty * unitPrice * 100) / 100;
}

export function saleQtyToTablets(qty: number, saleUnit: SaleUnit | undefined, pack: number): number {
  const q = Number(qty) || 0;
  if (q <= 0 || pack <= 0) return q;
  return saleUnit === 'strip' ? q * pack : q;
}

/** Client-side mirror of backend deductTabletsFromProduct — returns updated product row. */
export function deductTabletsFromProductCopy(product: Product, tabletsNeeded: number, pack: number): Product {
  const need = Math.max(0, Number(tabletsNeeded) || 0);
  let strips = Number(product.stock) || 0;
  let loose = Number(product.looseQty) || 0;
  let remaining = need;

  while (remaining > 0) {
    if (loose > 0) {
      const use = Math.min(remaining, loose);
      loose -= use;
      remaining -= use;
      continue;
    }
    if (strips > 0 && pack > 0) {
      strips -= 1;
      loose += pack;
      continue;
    }
    break;
  }

  return {
    ...product,
    stock: Math.max(0, strips),
    looseQty: Math.max(0, Math.round(loose * 100) / 100),
  };
}

/** Client-side mirror of backend restoreTabletsToProduct — returns updated product row. */
export function restoreTabletsToProductCopy(product: Product, tablets: number, pack: number): Product {
  const qty = Math.max(0, Number(tablets) || 0);
  let loose = (Number(product.looseQty) || 0) + qty;
  let strips = Number(product.stock) || 0;

  if (pack > 1) {
    while (loose >= pack) {
      loose -= pack;
      strips += 1;
    }
  }

  return {
    ...product,
    stock: Math.max(0, strips),
    looseQty: Math.max(0, Math.round(loose * 100) / 100),
  };
}

export function cartUnitsReserved(
  cart: { productId: string; quantity: number; saleUnit?: SaleUnit; unitsPerPack?: number }[],
  product: Product
): number {
  const pack = resolvePackQty(product);
  let total = 0;
  for (const line of cart) {
    if (line.productId !== product.id) continue;
    if (pack && pack > 1) {
      const saleUnit = line.saleUnit || 'loose';
      total += saleQtyToTablets(line.quantity, saleUnit, pack);
    } else {
      total += Number(line.quantity) || 0;
    }
  }
  return total;
}

/** Preview on-hand after items already in cart (lookup display only). */
export function productAfterCartReservation(product: Product, reservedUnits: number): Product {
  if (reservedUnits <= 0) return product;
  const pack = resolvePackQty(product);
  if (pack && pack > 1) {
    return deductTabletsFromProductCopy(product, reservedUnits, pack);
  }
  return { ...product, stock: Math.max(0, (Number(product.stock) || 0) - reservedUnits) };
}
