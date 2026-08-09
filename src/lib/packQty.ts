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
  if (saleUnit === 'strip') return `${qty} pack · ${tabletsFromStripQty(qty, packQty)} loose`;
  const tabs = Math.round(qty * 100) / 100;
  const strEq = stripQtyFromTablets(tabs, packQty);
  if (strEq > 0 && strEq < 1) return `${tabs} loose · ≈${strEq} pack`;
  if (strEq >= 1) return `${tabs} loose · ${strEq} pack`;
  return `${tabs} loose`;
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
