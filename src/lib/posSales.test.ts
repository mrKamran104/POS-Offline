import { describe, expect, it } from 'vitest';
import type { Product, ProductBatch } from '@/types/pos';
import { cartUnitsReserved, saleQtyToTablets } from '@/lib/looseStock';
import {
  convertSaleUnit,
  exceedsStockCap,
  initialAddQty,
  maxQtyForSaleUnit,
  minLineQty,
  normalizePosQty,
  stockCapForLine,
  unitPriceForSale,
} from '@/lib/posLooseCart';

/** Mirrors POS `updateQuantity` clamp — pure, testable sales qty change. */
function applyPosQtyChange(opts: {
  nextQty: number;
  saleUnit: 'strip' | 'loose';
  pack: number | null;
  stockCapTablets: number;
  reservedOthersTablets: number;
}): number {
  const { nextQty, saleUnit, pack, stockCapTablets, reservedOthersTablets } = opts;
  const available = Math.max(0, stockCapTablets - reservedOthersTablets);
  const minQ = minLineQty(saleUnit, pack);
  const rawQty =
    pack && pack > 1
      ? normalizePosQty(nextQty, available, saleUnit, pack)
      : Math.max(0, Math.min(available, Math.floor(nextQty)));
  return Math.max(minQ, rawQty);
}

function product(partial: Partial<Product> & Pick<Product, 'id' | 'name'>): Product {
  return {
    sku: 'SKU-1',
    unit: 'Strip',
    stock: 0,
    costPrice: 50,
    sellingPrice: 70,
    ...partial,
  } as Product;
}

function batch(partial: Partial<ProductBatch> & Pick<ProductBatch, 'id'>): ProductBatch {
  return {
    productId: 'p1',
    batchNo: 'B1',
    quantity: 0,
    ...partial,
  } as ProductBatch;
}

describe('POS sales — stockCapForLine', () => {
  const panadol = product({
    id: 'p1',
    name: 'Panadol',
    unit: 'Strip',
    unitsPerPack: 10,
    stock: 5,
    looseQty: 3,
  });

  it('uses product strip+loose tablets when no batch', () => {
    // 5 strips * 10 + 3 loose = 53
    expect(stockCapForLine(panadol, undefined, 10)).toBe(53);
  });

  it('uses batch row tablets when batch object is passed', () => {
    const b = batch({ id: 'b1', quantity: 2, looseQty: 4 });
    expect(stockCapForLine(panadol, b, 10)).toBe(24);
  });

  it('ignores a batch id string (must not zero-out stock for qty +/-)', () => {
    // Regression: POS used to pass selectedBatchId string → stock cap 0 → +/- stuck
    const mistakenId = 'b1' as unknown as ProductBatch;
    expect(stockCapForLine(panadol, mistakenId, 10)).toBe(53);
  });

  it('plain products use integer stock', () => {
    const pcs = product({
      id: 'p2',
      name: 'Soap',
      unit: 'Pcs',
      stock: 12,
      unitsPerPack: 0,
    });
    expect(stockCapForLine(pcs, undefined, null)).toBe(12);
  });
});

describe('POS sales — quantity +/- (applyPosQtyChange)', () => {
  it('increments strip qty within stock', () => {
    // 30 tablets = 3 strips max
    expect(
      applyPosQtyChange({
        nextQty: 2,
        saleUnit: 'strip',
        pack: 10,
        stockCapTablets: 30,
        reservedOthersTablets: 0,
      })
    ).toBe(2);
  });

  it('clamps strip qty to available stock', () => {
    expect(
      applyPosQtyChange({
        nextQty: 9,
        saleUnit: 'strip',
        pack: 10,
        stockCapTablets: 30,
        reservedOthersTablets: 0,
      })
    ).toBe(3);
  });

  it('increments loose/tab qty', () => {
    expect(
      applyPosQtyChange({
        nextQty: 5,
        saleUnit: 'loose',
        pack: 10,
        stockCapTablets: 53,
        reservedOthersTablets: 0,
      })
    ).toBe(5);
  });

  it('accounts for tablets reserved by other cart lines', () => {
    // 53 available, 20 reserved elsewhere → 33 tabs / 3.3 strips max
    expect(
      applyPosQtyChange({
        nextQty: 4,
        saleUnit: 'strip',
        pack: 10,
        stockCapTablets: 53,
        reservedOthersTablets: 20,
      })
    ).toBe(3.3);
  });

  it('does not drop below minimum line qty on minus', () => {
    expect(
      applyPosQtyChange({
        nextQty: 0,
        saleUnit: 'strip',
        pack: 10,
        stockCapTablets: 30,
        reservedOthersTablets: 0,
      })
    ).toBe(1);
  });

  it('works for plain pcs products', () => {
    expect(
      applyPosQtyChange({
        nextQty: 4,
        saleUnit: 'strip',
        pack: null,
        stockCapTablets: 10,
        reservedOthersTablets: 0,
      })
    ).toBe(4);
  });
});

describe('POS sales — normalizePosQty / maxQtyForSaleUnit', () => {
  it('converts tablet stock to max strips', () => {
    expect(maxQtyForSaleUnit(25, 'strip', 10)).toBe(2.5);
    expect(normalizePosQty(3, 25, 'strip', 10)).toBe(2.5);
  });

  it('loose qty is capped in tablets', () => {
    expect(maxQtyForSaleUnit(25, 'loose', 10)).toBe(25);
    expect(normalizePosQty(40, 25, 'loose', 10)).toBe(25);
  });
});

describe('POS sales — pricing & add qty', () => {
  it('strip price stays catalog; loose divides by pack', () => {
    expect(unitPriceForSale(70, 'strip', 10)).toBe(70);
    expect(unitPriceForSale(70, 'loose', 10)).toBe(7);
  });

  it('initial add qty clamps to stock', () => {
    expect(initialAddQty(1, 'strip', 10, 8)).toBe(0.8);
    expect(initialAddQty(5, 'loose', 10, 3)).toBe(3);
    expect(initialAddQty(2, 'strip', null, 100)).toBe(2);
  });

  it('exceedsStockCap detects oversell', () => {
    expect(exceedsStockCap(4, 'strip', 10, 30)).toBe(true); // 40 tabs > 30
    expect(exceedsStockCap(3, 'strip', 10, 30)).toBe(false);
    expect(exceedsStockCap(31, 'loose', 10, 30)).toBe(true);
  });
});

describe('POS sales — convertSaleUnit (Strip ↔ Tab)', () => {
  const p = product({
    id: 'p1',
    name: 'Panadol',
    unitsPerPack: 10,
    costPrice: 50,
    sellingPrice: 70,
  });

  it('strip → loose expands qty and divides price', () => {
    const next = convertSaleUnit(
      { quantity: 2, sellingPrice: 70, saleUnit: 'strip' },
      p,
      70,
      'loose',
      10
    );
    expect(next.saleUnit).toBe('loose');
    expect(next.quantity).toBe(20);
    expect(next.sellingPrice).toBe(7);
    expect(next.total).toBe(140);
  });

  it('loose → strip collapses qty and restores strip price', () => {
    const next = convertSaleUnit(
      { quantity: 20, sellingPrice: 7, saleUnit: 'loose' },
      p,
      70,
      'strip',
      10
    );
    expect(next.saleUnit).toBe('strip');
    expect(next.quantity).toBe(2);
    expect(next.sellingPrice).toBe(70);
    expect(next.total).toBe(140);
  });

  it('clamps after conversion when stock is tight', () => {
    const next = convertSaleUnit(
      { quantity: 5, sellingPrice: 70, saleUnit: 'strip' },
      p,
      70,
      'loose',
      10,
      12 // only 12 tablets
    );
    expect(next.quantity).toBe(12);
  });
});

describe('POS sales — cart reservation', () => {
  it('reserves tablets for strip lines', () => {
    const reserved = cartUnitsReserved(
      [
        {
          productId: 'p1',
          quantity: 2,
          saleUnit: 'strip',
          unitsPerPack: 10,
        },
      ],
      product({ id: 'p1', name: 'Panadol', unitsPerPack: 10 })
    );
    expect(reserved).toBe(20);
  });

  it('saleQtyToTablets matches strip math', () => {
    expect(saleQtyToTablets(2, 'strip', 10)).toBe(20);
    expect(saleQtyToTablets(7, 'loose', 10)).toBe(7);
  });
});
