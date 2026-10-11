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

/** On-hand in base units (tablets/pcs) from API pack+loose split. */
export function productBaseQty(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): number {
  const pack = resolvePackQty(product);
  const strips = Number(product.stock) || 0;
  const loose = Number(product.looseQty) || 0;
  if (pack && pack > 1) return strips * pack + loose;
  return strips;
}

/** Stock label for lists / lookup — base units only (Model B). */
export function formatProductStockLabel(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): string {
  return String(productBaseQty(product));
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

/** Display on-hand as base units (packs×size + loose). */
export function formatLooseStockDisplay(
  strips: number,
  looseQty: number,
  pack: number,
  _unit = 'Pcs'
): string {
  const s = Math.max(0, Math.floor(strips));
  const lo = Math.max(0, Math.round(looseQty * 100) / 100);
  if (pack > 1) return String(s * pack + lo);
  return String(s);
}

/** Signed stock change — base units when pack size known; else Pack · Loose labels. */
export function formatStockDeltaLabel(
  packDelta: number,
  looseDelta: number,
  stripMode: boolean,
  unitsPerPack = 0
): string {
  const pack = Number(packDelta) || 0;
  const loose = Number(looseDelta) || 0;
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
  if (!stripMode) {
    if (!pack) return '0';
    return signed(pack);
  }
  const per = Number(unitsPerPack) || 0;
  if (per > 1) {
    const base = pack * per + loose;
    if (!base) return '0';
    return signed(base);
  }
  // No pack size (legacy rows): show pack + loose parts, or plain sum if only one side.
  if (pack && !loose) return signed(pack);
  if (!pack && loose) return signed(loose);
  const parts: string[] = [];
  if (pack) parts.push(`${signed(pack)} ${UNITS_COLUMN_LABEL}`);
  if (loose) parts.push(`${signed(loose)} ${LOOSE_COLUMN_LABEL}`);
  return parts.length ? parts.join(' · ') : '0';
}

/** Base-units stock display (alias kept for older call sites). */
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
  return formatProductStockLabel(product);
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

/** Sale line qty for receipts / history — always pieces when pack known. */
export function formatSaleQtyLabel(qty: number, saleUnit: SaleUnit, pack: number): string {
  const pieces = saleQtyToTablets(qty, saleUnit, pack > 1 ? pack : 0) || Math.round(qty * 100) / 100;
  const q = Math.round(pieces * 100) / 100;
  return Number.isInteger(q) ? String(q) : q.toFixed(2);
}

export type ReceiptLineQtyPrice = {
  quantity?: number;
  sellingPrice?: number;
  saleUnit?: SaleUnit;
  unitsPerPack?: number | null;
};

/**
 * Qty shown on receipts: pieces when pack-aware (strip → pieces), else raw qty.
 * Must stay paired with {@link receiptDisplayRate} so Qty × Rate matches line total.
 *
 * @param opts.qtyAlreadyBaseUnits — batch allocations already store tablet/base qty;
 *   do not multiply strip sale units by pack again.
 */
export function receiptDisplayQty(
  item: ReceiptLineQtyPrice,
  rawQty?: number,
  opts?: { qtyAlreadyBaseUnits?: boolean }
): number {
  const qty = rawQty != null ? Number(rawQty) || 0 : Number(item.quantity) || 0;
  const pack = Number(item.unitsPerPack) || 0;
  if (opts?.qtyAlreadyBaseUnits) {
    return Math.round(qty * 1000) / 1000;
  }
  if (item.saleUnit && pack > 1) {
    return Math.round(saleQtyToTablets(qty, item.saleUnit, pack) * 1000) / 1000;
  }
  return Math.round(qty * 1000) / 1000;
}

/**
 * Rate that matches {@link receiptDisplayQty}.
 * Strip lines store strip price but show piece qty → show per-piece rate.
 */
export function receiptDisplayRate(item: ReceiptLineQtyPrice): number {
  const price = Number(item.sellingPrice) || 0;
  const pack = Number(item.unitsPerPack) || 0;
  if (item.saleUnit === 'strip' && pack > 1) {
    return stripPriceToTabletPrice(price, pack);
  }
  return price;
}

export function formatReceiptQtyLabel(
  item: ReceiptLineQtyPrice,
  rawQty?: number,
  opts?: { qtyAlreadyBaseUnits?: boolean }
): string {
  const q = receiptDisplayQty(item, rawQty, opts);
  return Number.isInteger(q) ? String(q) : String(q);
}

/** Sum of receipt-display qty (pieces when pack-aware) for Total Qty. */
export function totalReceiptDisplayQty(items: ReceiptLineQtyPrice[]): number {
  const sum = items.reduce((s, it) => s + receiptDisplayQty(it), 0);
  return Math.round(sum * 1000) / 1000;
}

export function formatTotalReceiptQtyLabel(items: ReceiptLineQtyPrice[]): string {
  const rounded = totalReceiptDisplayQty(items);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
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
