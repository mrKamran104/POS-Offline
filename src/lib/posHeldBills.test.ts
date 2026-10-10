import { describe, expect, it } from 'vitest';
import { toInvoiceItems, type CartLine } from '@/lib/posHeldBills';

describe('toInvoiceItems', () => {
  it('prefers selectedBatchId and falls back to batchId', () => {
    const lines = [
      {
        productId: 'p1',
        productName: 'A',
        quantity: 1,
        costPrice: 10,
        sellingPrice: 20,
        total: 20,
        selectedBatchId: 'sel-1',
        batchId: 'old-1',
      },
      {
        productId: 'p2',
        productName: 'B',
        quantity: 2,
        costPrice: 5,
        sellingPrice: 15,
        total: 30,
        batchId: 'only-batch',
      },
    ] as CartLine[];

    const items = toInvoiceItems(lines);
    expect(items[0].batchId).toBe('sel-1');
    expect(items[1].batchId).toBe('only-batch');
  });
});
