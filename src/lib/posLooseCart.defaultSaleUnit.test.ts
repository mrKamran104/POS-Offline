import { describe, expect, it } from 'vitest';
import { defaultSaleUnit } from '@/lib/posLooseCart';
import type { Product } from '@/types/pos';

function product(partial: Partial<Product>): Product {
  return {
    id: '1',
    name: 'P',
    sku: 'P',
    stock: 10,
    costPrice: 1,
    sellingPrice: 10,
    unit: 'Pcs',
    ...partial,
  } as Product;
}

describe('defaultSaleUnit', () => {
  it('defaults pack items to loose', () => {
    expect(
      defaultSaleUnit(product({ unit: 'Pack', unitsPerPack: 10, sellingPrice: 100 }))
    ).toBe('loose');
    expect(
      defaultSaleUnit(product({ unit: 'Strip', packSize: "10's", unitsPerPack: 0 }))
    ).toBe('loose');
  });

  it('keeps plain pcs on strip/pack mode without piece math', () => {
    expect(defaultSaleUnit(product({ unit: 'Pcs' }))).toBe('strip');
  });
});
