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
  stockCap: number,
  saleUnit: 'strip' | 'loose',
  packQty: number
): number {
  if (packQty > 1 && (saleUnit === 'loose' || saleUnit === 'strip')) {
    const raw =
      saleUnit === 'loose'
        ? Math.round(Math.max(0, nextQty) * 100) / 100
        : Math.round(Math.max(0, nextQty) * 1000) / 1000;
    return Math.min(stockCap, raw);
  }
  const raw = Math.max(0, Math.floor(nextQty));
  return Math.min(stockCap, raw);
}

export function qtyStep(saleUnit: 'strip' | 'loose', packQty: number): number {
  if (packQty <= 1) return 1;
  return saleUnit === 'loose' ? 1 : 1;
}
