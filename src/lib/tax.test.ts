import { describe, expect, it } from 'vitest';
import {
  computeBillTax,
  isTaxInvoice,
  lineExclusiveTax,
  proportionalLineDiscount,
  proportionalLineTax,
  proportionalReturnTax,
  prorateBillDiscount,
} from '@/lib/tax';

describe('tax — lineExclusiveTax', () => {
  it('uses rate on line amount', () => {
    expect(lineExclusiveTax(400, 1)).toBe(4);
    expect(lineExclusiveTax(100, 18)).toBe(18);
  });

  it('prefers explicit amount when rate omitted', () => {
    expect(lineExclusiveTax(400, 0, 5.5)).toBe(5.5);
  });
});

describe('tax — proportionalLineTax', () => {
  it('shares purchase line tax by returned amount', () => {
    expect(proportionalLineTax({ total: 400, tax: 4 }, 200)).toBe(2);
  });
});

describe('tax — computeBillTax', () => {
  it('returns taxable = subtotal − discount when tax off', () => {
    expect(computeBillTax({ subtotal: 140, discount: 20, taxEnabled: false })).toEqual({
      taxable: 120,
      tax: 0,
      taxRatePercent: 0,
      total: 120,
    });
  });

  it('applies exclusive tax on net', () => {
    const r = computeBillTax({
      subtotal: 1000,
      discount: 100,
      taxEnabled: true,
      taxRatePercent: 17,
    });
    expect(r.taxable).toBe(900);
    expect(r.tax).toBe(153);
    expect(r.total).toBe(1053);
    expect(r.taxRatePercent).toBe(17);
  });

  it('never goes negative on over-discount', () => {
    const r = computeBillTax({ subtotal: 50, discount: 80, taxEnabled: true, taxRatePercent: 10 });
    expect(r.taxable).toBe(0);
    expect(r.tax).toBe(0);
    expect(r.total).toBe(0);
  });
});

describe('tax — returns', () => {
  it('proportionalReturnTax shares invoice tax by item gross', () => {
    expect(
      proportionalReturnTax({ subtotal: 1000, tax: 170 }, 250)
    ).toBe(42.5);
    expect(proportionalReturnTax({ subtotal: 1000, tax: 0 }, 250)).toBe(0);
  });

  it('prorateBillDiscount shares discount and respects prior share', () => {
    expect(prorateBillDiscount(1000, 100, 250)).toBe(25);
    // Prior already took 80 of 100 → only 20 left
    expect(prorateBillDiscount(1000, 100, 250, 80)).toBe(20);
    expect(prorateBillDiscount(1000, 0, 250)).toBe(0);
  });

  it('proportionalLineDiscount shares sold line discount by return qty', () => {
    expect(proportionalLineDiscount({ quantity: 10, discount: 20 }, 5)).toBe(10);
    expect(proportionalLineDiscount({ quantity: 4, discount: 10 }, 1)).toBe(2.5);
    expect(proportionalLineDiscount({ quantity: 4, discount: 0 }, 2)).toBe(0);
  });
});

describe('tax — isTaxInvoice', () => {
  it('detects tax invoices', () => {
    expect(isTaxInvoice(17, false)).toBe(true);
    expect(isTaxInvoice(0, true)).toBe(true);
    expect(isTaxInvoice(0, false)).toBe(false);
  });
});
