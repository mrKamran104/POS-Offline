import { describe, expect, it } from 'vitest';
import {
  defaultProductUnit,
  GENERAL_PRODUCT_UNITS,
  PHARMACY_PRODUCT_UNITS,
  productUnitOptions,
} from '@/lib/productUnits';
import { isPackSaleUnit, resolvePackQty } from '@/lib/looseStock';

describe('productUnitOptions', () => {
  it('pharmacy prefers Pack and drops Tablet / Loose duplicates', () => {
    expect([...PHARMACY_PRODUCT_UNITS]).toEqual(['Pack', 'Bottle', 'Box', 'Pcs', 'Kg', 'Liter']);
    expect(productUnitOptions('pharmacy')).not.toContain('Tablet');
    expect(productUnitOptions('pharmacy')).not.toContain('Loose');
    expect(productUnitOptions('pharmacy')).not.toContain('Strip');
  });

  it('general includes Pack for multi-piece bags', () => {
    expect([...GENERAL_PRODUCT_UNITS]).toContain('Pack');
    expect(productUnitOptions('general')).not.toContain('Strip');
  });

  it('keeps legacy saved unit for edit', () => {
    expect(productUnitOptions('pharmacy', 'Strip')).toContain('Strip');
    expect(productUnitOptions('pharmacy', 'Tablet')).toContain('Tablet');
    expect(productUnitOptions('general', 'Carton')).toContain('Carton');
  });

  it('defaults unit by shop type', () => {
    expect(defaultProductUnit('pharmacy')).toBe('Pack');
    expect(defaultProductUnit('general')).toBe('Pcs');
  });
});

describe('isPackSaleUnit', () => {
  it('treats Pack and legacy Strip/Tablet/Loose as pack-mode', () => {
    expect(isPackSaleUnit('Pack')).toBe(true);
    expect(isPackSaleUnit('Strip')).toBe(true);
    expect(isPackSaleUnit('Tablet')).toBe(true);
    expect(isPackSaleUnit('Pcs')).toBe(false);
  });

  it('resolves pieces from packSize for Pack unit', () => {
    expect(resolvePackQty({ unit: 'Pack', packSize: "10's", unitsPerPack: 0 })).toBe(10);
  });
});
