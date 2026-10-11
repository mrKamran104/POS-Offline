import { describe, expect, it } from 'vitest';
import {
  formatReceiptQtyLabel,
  formatTotalReceiptQtyLabel,
  receiptDisplayQty,
  receiptDisplayRate,
} from './looseStock';

describe('receipt display qty/rate pairing', () => {
  it('strip line: piece qty + piece rate so Qty×Rate = line gross', () => {
    const item = {
      quantity: 2,
      sellingPrice: 40,
      saleUnit: 'strip' as const,
      unitsPerPack: 10,
    };
    expect(receiptDisplayQty(item)).toBe(20);
    expect(receiptDisplayRate(item)).toBe(4);
    expect(formatReceiptQtyLabel(item)).toBe('20');
    expect(receiptDisplayQty(item) * receiptDisplayRate(item)).toBe(80);
  });

  it('loose line: qty and tablet rate unchanged', () => {
    const item = {
      quantity: 5,
      sellingPrice: 28,
      saleUnit: 'loose' as const,
      unitsPerPack: 10,
    };
    expect(receiptDisplayQty(item)).toBe(5);
    expect(receiptDisplayRate(item)).toBe(28);
  });

  it('Total Qty sums displayed piece qtys', () => {
    const items = [
      { quantity: 2, saleUnit: 'strip' as const, unitsPerPack: 10 },
      { quantity: 5, saleUnit: 'loose' as const, unitsPerPack: 10 },
      { quantity: 1 },
    ];
    expect(formatTotalReceiptQtyLabel(items)).toBe('26');
  });

  it('batch alloc qty already in base units is not multiplied again', () => {
    const item = {
      quantity: 2,
      sellingPrice: 40,
      saleUnit: 'strip' as const,
      unitsPerPack: 10,
    };
    expect(receiptDisplayQty(item, 20, { qtyAlreadyBaseUnits: true })).toBe(20);
    expect(formatReceiptQtyLabel(item, 20, { qtyAlreadyBaseUnits: true })).toBe('20');
  });
});
