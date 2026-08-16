import type { Product, ProductBatch } from '@/types/pos';

export type SaleUnit = 'strip' | 'loose';

/** Table column / form labels — full sealed packs vs open pieces. */
export const UNITS_COLUMN_LABEL = 'Pack';
export const LOOSE_COLUMN_LABEL = 'Loose';

export const UNITS_COLUMN_HELP =
  'full sealed pack count on the bill — medicine strip, diaper pack, box, etc.';

export const LOOSE_COLUMN_HELP =
  'open pieces inside a pack — less than pack size. only when pieces per pack is greater than 1.';

/** True when any line needs a separate loose-qty column (pack size > 1). */
export function usesLooseQtyColumn(lines: { unitsPerPack?: number }[]): boolean {
  return lines.some((l) => (Number(l.unitsPerPack) || 0) > 1);
}

export function looseQtyInputTitle(action = 'enter'): string {
  return `Loose pieces to ${action} — less than pack size`;
}

/** Unit values that enable pack + loose stock / Pack↔Loose sale. */
export function isPackSaleUnit(unit: string | null | undefined): boolean {
  const u = String(unit || '').toLowerCase();
  return u === 'pack' || u === 'strip' || u === 'tablet' || u === 'loose';
}

export function resolvePackQty(
  product: Pick<Product, 'unit' | 'packSize' | 'unitsPerPack'> | undefined
): number | null {
  if (!product) return null;
  const explicit = Number(product.unitsPerPack) || 0;
  if (explicit > 1) return explicit;

  const parsePackSize = (): number | null => {
    const s = String(product.packSize || '').trim();
    // Only numeric packs like 10's / 10s / 10 — never 100ml
    const m = s.match(/^(\d+)\s*'?s?\s*$/i);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) && n > 1 ? n : null;
  };

  if (isPackSaleUnit(product.unit)) return parsePackSize();

  return null;
}

/** True when product should show packs + loose pieces (not plain integer stock). */
export function usesStripLooseStock(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): boolean {
  const pack = resolvePackQty(product);
  if (!pack || pack <= 1) return false;
  const loose = Number(product.looseQty) || 0;
  if (loose > 0) return true;
  return isPackSaleUnit(product.unit) || (Number(product.unitsPerPack) || 0) > 1;
}

/** Stock label for lists / lookup — e.g. `3 Pack + 5 Loose`. */
export function formatProductStockLabel(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): string {
  const pack = resolvePackQty(product);
  if (usesStripLooseStock(product) && pack) {
    return formatLooseStockDisplay(
      Number(product.stock) || 0,
      Number(product.looseQty) || 0,
      pack,
      product.unit || 'Pcs'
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
  if (pack > 1) return `0 ${UNITS_COLUMN_LABEL}`;
  return '0';
}

/** Signed pack/loose change for adjust log and count variance — e.g. `+2 Pack · −3 Loose`. */
export function formatStockDeltaLabel(
  packDelta: number,
  looseDelta: number,
  stripMode: boolean
): string {
  const pack = Number(packDelta) || 0;
  const loose = Number(looseDelta) || 0;
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
  if (!stripMode) {
    if (!pack) return '0';
    return signed(pack);
  }
  const parts: string[] = [];
  if (pack) parts.push(`${signed(pack)} ${UNITS_COLUMN_LABEL}`);
  if (loose) parts.push(`${signed(loose)} ${LOOSE_COLUMN_LABEL}`);
  return parts.length ? parts.join(' · ') : '0';
}

/** Pack + Loose stock display (alias kept for older call sites). */
export function formatStripTabStockDisplay(
  strips: number,
  looseQty: number,
  pack: number,
  unit = 'Pcs'
): string {
  return formatLooseStockDisplay(strips, looseQty, pack, unit);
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
      product.unit || 'Pcs'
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
  const q = Math.round(qty * 100) / 100;
  const num = Number.isInteger(q) ? String(q) : q.toFixed(2);
  if (pack > 1 && saleUnit === 'strip') return `${num}P`;
  return num;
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
