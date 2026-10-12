import { describe, it, expect } from 'vitest';
import {
  toBaseQty,
  fromBaseQty,
  productTabletsAvailable,
  asStockPcs,
  roundStockPcs,
} from '../looseStock.js';

describe('stock base units (Pcs)', () => {
  it('asStockPcs rounds fractional pcs for Int stock column', () => {
    expect(asStockPcs(262.5)).toBe(263);
    expect(asStockPcs(262.4)).toBe(262);
    expect(asStockPcs(-1)).toBe(0);
  });

  it('roundStockPcs keeps signed deltas for reverse adjusts', () => {
    expect(roundStockPcs(-10)).toBe(-10);
    expect(roundStockPcs(-10.4)).toBe(-10);
    expect(roundStockPcs(2.5)).toBe(3);
  });

  it('converts 1 box-equivalent 10 strips + 3 loose at pack 10 to 103 pcs', () => {
    expect(toBaseQty(10, 3, 10)).toBe(103);
    expect(fromBaseQty(103, 10)).toEqual({ strips: 10, loose: 3 });
  });

  it('treats pack=1 as plain pcs', () => {
    expect(toBaseQty(12, 0, 1)).toBe(12);
    expect(fromBaseQty(12, 1)).toEqual({ strips: 12, loose: 0 });
  });

  it('reads on-hand from stock as pcs', () => {
    expect(productTabletsAvailable({ stock: 103, loose_qty: 0 }, 10)).toBe(103);
  });

  it('round-trips packs plus leftover loose', () => {
    const pcs = toBaseQty(2, 3, 10);
    expect(pcs).toBe(23);
    expect(fromBaseQty(pcs, 10)).toEqual({ strips: 2, loose: 3 });
  });
});
