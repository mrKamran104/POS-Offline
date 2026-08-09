import type { Product, ProductBatch } from '@/types/pos';
import {
  resolvePackQty,
  isLooseCapableProduct,
  productTabletsAvailable,
  batchTabletsAvailable,
  stripPriceToTabletPrice,
  lineTotal,
  saleQtyToTablets,
  type SaleUnit,
} from '@/lib/looseStock';
import {
  normalizePosQty,
  maxQtyForSaleUnit,
  qtyStep,
  tabletsFromStripQty,
  stripQtyFromTablets,
} from '@/lib/packQty';

export function getPack(product: Product | undefined): number | null {
  return resolvePackQty(product);
}

/** Default POS / quote sale mode — loose (piece) for multi-piece packs. */
export function defaultSaleUnit(product: Product): SaleUnit {
  const pack = resolvePackQty(product);
  return pack && pack > 1 ? 'loose' : 'strip';
}

/** Tablet (or plain unit) stock available for a line — full on-hand, not cart-adjusted. */
export function stockCapForLine(
  product: Product,
  batch: ProductBatch | undefined,
  pack: number | null
): number {
  // Callers must pass a batch row — never a batch id string (truthy strings zero out stock).
  const batchRow =
    batch && typeof batch === 'object' && ('quantity' in batch || 'looseQty' in batch)
      ? batch
      : undefined;
  if (pack && pack > 1) {
    return batchRow
      ? batchTabletsAvailable(batchRow, pack)
      : productTabletsAvailable(product, pack);
  }
  return batchRow ? Number(batchRow.quantity) || 0 : Number(product.stock) || 0;
}

export function unitPriceForSale(
  stripPrice: number,
  saleUnit: SaleUnit,
  pack: number | null
): number {
  if (pack && pack > 1 && saleUnit === 'loose') {
    return stripPriceToTabletPrice(stripPrice, pack);
  }
  return stripPrice;
}

export function initialAddQty(
  requestedQty: number,
  saleUnit: SaleUnit,
  pack: number | null,
  stockCapTablets: number
): number {
  if (pack && pack > 1) {
    const raw =
      saleUnit === 'loose' ? Math.max(1, requestedQty || 1) : Math.max(1, Math.floor(requestedQty || 1));
    return normalizePosQty(raw, stockCapTablets, saleUnit, pack);
  }
  return Math.max(1, Math.floor(requestedQty || 1));
}

export function minLineQty(saleUnit: SaleUnit, pack: number | null): number {
  if (pack && pack > 1) return saleUnit === 'loose' ? 1 : 1;
  return 1;
}

/** True when line qty (in sale unit) exceeds tablet/plain stock cap. */
export function exceedsStockCap(
  qty: number,
  saleUnit: SaleUnit,
  pack: number | null,
  stockCapTablets: number
): boolean {
  if (pack && pack > 1) {
    return saleQtyToTablets(qty, saleUnit, pack) > stockCapTablets + 1e-9;
  }
  return qty > stockCapTablets;
}

export function convertSaleUnit(
  line: {
    quantity: number;
    sellingPrice: number;
    costPrice?: number;
    saleUnit?: SaleUnit;
    rateLocked?: boolean;
  },
  product: Product,
  stripCatalogPrice: number,
  target: SaleUnit,
  pack: number,
  /** Optional tablet stock cap — clamps after unit conversion (strip ↔ tab). */
  stockCapTablets?: number
) {
  const from = line.saleUnit || 'loose';
  const stripCost = Number(product.costPrice) || 0;
  const tabCost = pack > 1 ? stripCost / pack : stripCost;
  if (from === target) {
    let quantity = line.quantity;
    if (stockCapTablets != null) {
      quantity = normalizePosQty(quantity, stockCapTablets, target, pack);
    }
    return {
      saleUnit: target,
      unitsPerPack: pack,
      quantity,
      sellingPrice: line.sellingPrice,
      costPrice: target === 'loose' ? tabCost : stripCost,
      total: lineTotal(quantity, line.sellingPrice),
      rateLocked: line.rateLocked,
    };
  }

  let quantity = line.quantity;
  let sellingPrice = line.sellingPrice;

  if (from === 'loose' && target === 'strip') {
    quantity = stripQtyFromTablets(quantity, pack);
    sellingPrice = line.rateLocked ? line.sellingPrice * pack : stripCatalogPrice;
  } else {
    quantity = tabletsFromStripQty(quantity, pack);
    sellingPrice = line.rateLocked
      ? line.sellingPrice / pack
      : stripPriceToTabletPrice(stripCatalogPrice, pack);
  }

  if (stockCapTablets != null) {
    quantity = normalizePosQty(quantity, stockCapTablets, target, pack);
  }

  return {
    saleUnit: target,
    unitsPerPack: pack,
    quantity,
    sellingPrice,
    costPrice: target === 'loose' ? tabCost : stripCost,
    total: lineTotal(quantity, sellingPrice),
  };
}

export {
  qtyStep,
  normalizePosQty,
  maxQtyForSaleUnit,
  tabletsFromStripQty,
  stripQtyFromTablets,
  saleQtyToTablets,
};
