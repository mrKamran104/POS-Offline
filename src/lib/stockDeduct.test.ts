import { describe, expect, it } from 'vitest';
import type { Product } from '@/types/pos';
import {
  deductTabletsFromProductCopy,
  isProductOutOfStock,
  productTabletsAvailable,
  resolvePackQty,
  restoreTabletsToProductCopy,
  stripPriceToTabletPrice,
} from '@/lib/looseStock';

function product(partial: Partial<Product> & Pick<Product, 'id' | 'name'>): Product {
  return {
    sku: 'SKU',
    unit: 'Strip',
    stock: 0,
    costPrice: 50,
    sellingPrice: 70,
    ...partial,
  } as Product;
}

describe('stock — resolvePackQty', () => {
  it('prefers unitsPerPack', () => {
    expect(resolvePackQty(product({ id: '1', name: 'P', unitsPerPack: 10, packSize: "14's" }))).toBe(
      10
    );
  });

  it('parses strip packSize like 10\'s', () => {
    expect(
      resolvePackQty(product({ id: '1', name: 'P', unit: 'Strip', packSize: "10's", unitsPerPack: 0 }))
    ).toBe(10);
  });

  it('ignores ml pack sizes', () => {
    expect(
      resolvePackQty(product({ id: '1', name: 'Syrup', unit: 'Bottle', packSize: '100ml', unitsPerPack: 0 }))
    ).toBeNull();
  });
});

describe('stock — tablet deduct / restore', () => {
  const start = product({
    id: 'p1',
    name: 'Panadol',
    unitsPerPack: 10,
    stock: 3,
    looseQty: 2,
  });

  it('counts tablets available', () => {
    expect(productTabletsAvailable(start, 10)).toBe(32);
  });

  it('deducts loose first then opens strips', () => {
    const after = deductTabletsFromProductCopy(start, 5, 10);
    // use 2 loose + open 1 strip → 8 left loose, 2 strips
    expect(after.stock).toBe(2);
    expect(after.looseQty).toBe(7);
  });

  it('restore packs loose back into strips', () => {
    const mid = product({ id: 'p1', name: 'Panadol', unitsPerPack: 10, stock: 1, looseQty: 8 });
    const after = restoreTabletsToProductCopy(mid, 4, 10);
    // 8+4=12 → 1 strip + 2 loose, plus existing 1 strip → 2 strips, 2 loose
    expect(after.stock).toBe(2);
    expect(after.looseQty).toBe(2);
  });

  it('round-trips deduct then restore', () => {
    const need = 15;
    const deducted = deductTabletsFromProductCopy(start, need, 10);
    const restored = restoreTabletsToProductCopy(deducted, need, 10);
    expect(productTabletsAvailable(restored, 10)).toBe(productTabletsAvailable(start, 10));
  });

  it('out of stock when no tablets left', () => {
    const empty = product({ id: 'p1', name: 'X', unitsPerPack: 10, stock: 0, looseQty: 0 });
    expect(isProductOutOfStock(empty)).toBe(true);
    expect(isProductOutOfStock(start)).toBe(false);
  });
});

describe('stock — strip price to tablet', () => {
  it('divides catalog strip price', () => {
    expect(stripPriceToTabletPrice(70, 10)).toBe(7);
    expect(stripPriceToTabletPrice(70, 0)).toBe(70);
  });
});
