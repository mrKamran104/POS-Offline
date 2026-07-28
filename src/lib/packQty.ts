import type { Product } from '@/types/pos';
import { resolvePackQty } from '@/lib/looseStock';

/** @deprecated use resolvePackQty from looseStock */
export function parsePackQty(packSize?: string | null, unit?: string | null): number | null {
  return resolvePackQty({ packSize: packSize || '', unit: unit || '', unitsPerPack: 0 });
}

export function isStripPackProduct(
  product: Pick<Product, 'unit' | 'packSize' | 'unitsPerPack'> | undefined
): boolean {
  return resolvePackQty(product) != null;
}

export function stripQtyFromTablets(tablets: number, packQty: number): number {
  if (packQty <= 0) return tablets;
  return Math.round((tablets / packQty) * 1000) / 1000;
}

export function tabletsFromStripQty(qty: number, packQty: number): number {
  return Math.round(qty * packQty * 100) / 100;
}

export function formatStripQtyHint(
  qty: number,
  packQty: number,
  saleUnit: 'strip' | 'loose' = 'loose'
): string {
  if (saleUnit === 'strip') return `${qty} str · ${tabletsFromStripQty(qty, packQty)} tab`;
  const tabs = Math.round(qty * 100) / 100;
  const strEq = stripQtyFromTablets(tabs, packQty);
  if (strEq > 0 && strEq < 1) return `${tabs} tab · ≈${strEq} str`;
  if (strEq >= 1) return `${tabs} tab · ${strEq} str`;
  return `${tabs} tab`;
}

export function normalizePosQty(
  nextQty: number,
  /** When packQty > 1 this is always total tablets available (strips*pack + loose). */
  stockCapTablets: number,
  saleUnit: 'strip' | 'loose',
  packQty: number
): number {
  if (packQty > 1 && saleUnit === 'loose') {
    const raw = Math.round(Math.max(0, nextQty) * 100) / 100;
    return Math.min(stockCapTablets, raw);
  }
  if (packQty > 1 && saleUnit === 'strip') {
    // Cart qty is in strips; stockCap is in tablets — convert before clamping.
    const maxStrips = Math.round((Math.max(0, stockCapTablets) / packQty) * 1000) / 1000;
    const raw = Math.round(Math.max(0, nextQty) * 1000) / 1000;
    return Math.min(maxStrips, raw);
  }
  const raw = Math.max(0, Math.floor(nextQty));
  return Math.min(stockCapTablets, raw);
}

/** Max sellable qty in the line's sale unit given tablet (or plain) stock. */
export function maxQtyForSaleUnit(
  stockCapTablets: number,
  saleUnit: 'strip' | 'loose',
  packQty: number | null
): number {
  if (packQty && packQty > 1) {
    if (saleUnit === 'strip') {
      return Math.round((Math.max(0, stockCapTablets) / packQty) * 1000) / 1000;
    }
    return Math.max(0, stockCapTablets);
  }
  return Math.max(0, Math.floor(stockCapTablets));
}


export function qtyStep(saleUnit: 'strip' | 'loose', packQty: number): number {
  if (packQty <= 1) return 1;
  return saleUnit === 'loose' ? 1 : 1;
}
