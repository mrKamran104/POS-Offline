import { describe, expect, it } from 'vitest';
import {
  discountAmountToInput,
  discountDefaultFieldValue,
  discountLabel,
  discountPercentOfSubtotal,
  formatDiscountFieldNumber,
  normalizeDiscountMode,
  resolveDiscountAmount,
  resolveLineDiscount,
  sumLineDiscounts,
  lineNetAmount,
} from '@/lib/discount';

describe('discount — resolveDiscountAmount', () => {
  it('caps amount mode at subtotal', () => {
    expect(resolveDiscountAmount(100, 25, 'amount')).toBe(25);
    expect(resolveDiscountAmount(100, 150, 'amount')).toBe(100);
    expect(resolveDiscountAmount(100, -5, 'amount')).toBe(0);
  });

  it('percent mode computes and caps at 100%', () => {
    expect(resolveDiscountAmount(200, 10, 'percent')).toBe(20);
    expect(resolveDiscountAmount(200, 100, 'percent')).toBe(200);
    expect(resolveDiscountAmount(200, 150, 'percent')).toBe(200);
  });
});

describe('discount — field helpers', () => {
  it('normalizes mode', () => {
    expect(normalizeDiscountMode('percent')).toBe('percent');
    expect(normalizeDiscountMode('amount')).toBe('amount');
    expect(normalizeDiscountMode('weird')).toBe('amount');
  });

  it('formats field numbers without trailing zeros', () => {
    expect(formatDiscountFieldNumber(5)).toBe('5');
    expect(formatDiscountFieldNumber(5.5)).toBe('5.5');
    expect(formatDiscountFieldNumber(0)).toBe('');
  });

  it('round-trips percent amount to clean field input', () => {
    expect(discountAmountToInput(20, 200, 'percent')).toBe('10');
    expect(discountAmountToInput(25, 200, 'amount')).toBe('25');
  });

  it('labels and defaults', () => {
    expect(discountLabel('percent', 6)).toBe('Discount (6%)');
    expect(discountLabel('amount', 6)).toBe('Discount');
    expect(discountDefaultFieldValue(5, 'percent')).toBe('5');
    expect(discountDefaultFieldValue(0, 'amount')).toBe('');
  });

  it('percent of subtotal matches field conversion', () => {
    expect(discountPercentOfSubtotal(20, 200)).toBe(10);
    expect(discountPercentOfSubtotal(0, 200)).toBe(0);
  });
});

describe('discount — line discounts', () => {
  it('resolves percent on line gross', () => {
    expect(resolveLineDiscount(200, { discountPercent: 10 })).toEqual({
      discount: 20,
      discountPercent: 10,
    });
  });

  it('resolves amount on line gross', () => {
    expect(resolveLineDiscount(100, { discount: 15, mode: 'amount' })).toEqual({
      discount: 15,
    });
  });

  it('sums line discounts', () => {
    expect(sumLineDiscounts([{ discount: 10 }, { discount: 5.5 }, {}])).toBe(15.5);
  });

  it('line net = qty × rate − discount', () => {
    expect(
      lineNetAmount({ quantity: 2, sellingPrice: 50, total: 100, discountPercent: 10 })
    ).toBe(90);
    expect(lineNetAmount({ quantity: 1, sellingPrice: 80, total: 80, discount: 8 })).toBe(72);
  });
});
