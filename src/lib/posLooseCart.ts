import type { Product, ProductBatch } from '@/types/pos';
import {
  resolvePackQty,
  isLooseCapableProduct,
  productTabletsAvailable,
  batchTabletsAvailable,
  stripPriceToTabletPrice,
  lineTotal,
  type SaleUnit,
} from '@/lib/looseStock';
import { normalizePosQty, qtyStep, tabletsFromStripQty, stripQtyFromTablets } from '@/lib/packQty';

export function getPack(product: Product | undefined): number | null {
  return resolvePackQty(product);
}

export function defaultSaleUnit(product: Product): SaleUnit {
  return isLooseCapableProduct(product) ? 'loose' : 'strip';
}

export function stockCapForLine(
  product: Product,
  batch: ProductBatch | undefined,
  pack: number | null
): number {
  if (pack && pack > 1) {
    return batch ? batchTabletsAvailable(batch, pack) : productTabletsAvailable(product, pack);
  }
  return batch ? Number(batch.quantity) || 0 : Number(product.stock) || 0;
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
  stockCap: number
): number {
  if (pack && pack > 1) {
    const raw =
      saleUnit === 'loose' ? Math.max(1, requestedQty || 1) : Math.max(1, Math.floor(requestedQty || 1));
    return normalizePosQty(raw, stockCap, saleUnit, pack);
  }
  return Math.max(1, Math.floor(requestedQty || 1));
}

export function minLineQty(saleUnit: SaleUnit, pack: number | null): number {
  if (pack && pack > 1) return saleUnit === 'loose' ? 1 : 1;
  return 1;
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
  pack: number
) {
  const from = line.saleUnit || 'loose';
  const stripCost = Number(product.costPrice) || 0;
  const tabCost = pack > 1 ? stripCost / pack : stripCost;
  if (from === target) {
    return {
      saleUnit: target,
      unitsPerPack: pack,
      quantity: line.quantity,
      sellingPrice: line.sellingPrice,
      costPrice: target === 'loose' ? tabCost : stripCost,
      total: lineTotal(line.quantity, line.sellingPrice),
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

  return {
    saleUnit: target,
    unitsPerPack: pack,
    quantity,
    sellingPrice,
    costPrice: target === 'loose' ? tabCost : stripCost,
    total: lineTotal(quantity, sellingPrice),
  };
}

export { qtyStep, normalizePosQty, tabletsFromStripQty, stripQtyFromTablets };
