import { describe, expect, it } from 'vitest';
import {
  applyReceiveToPoItems,
  purchaseOrderStatusFromItems,
  remainingPoQty,
} from '../../backend/purchaseOrderHelpers.js';

describe('purchaseOrderHelpers', () => {
  it('computes remaining and status', () => {
    const items = [
      { productId: 'a', quantity: 10, receivedQty: 0 },
      { productId: 'b', quantity: 5, receivedQty: 2 },
    ];
    expect(remainingPoQty(items[0])).toBe(10);
    expect(remainingPoQty(items[1])).toBe(3);
    expect(purchaseOrderStatusFromItems(items)).toBe('partial');
    expect(purchaseOrderStatusFromItems([{ quantity: 4, receivedQty: 4 }])).toBe('closed');
    expect(purchaseOrderStatusFromItems([], 'cancelled')).toBe('cancelled');
  });

  it('applies receive across matching lines and rejects over-receive', () => {
    const po = [
      { productId: 'a', productName: 'A', quantity: 10, receivedQty: 3 },
    ];
    const next = applyReceiveToPoItems(po, [{ productId: 'a', receivedQty: 4 }]);
    expect(next[0].receivedQty).toBe(7);
    expect(() =>
      applyReceiveToPoItems(next, [{ productId: 'a', productName: 'A', receivedQty: 5 }])
    ).toThrow(/exceeds remaining/);
  });
});
