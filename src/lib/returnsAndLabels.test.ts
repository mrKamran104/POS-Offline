import { describe, expect, it } from 'vitest';
import type { BatchAllocation } from '@/types/pos';
import { sliceBatchAllocationsForReturn, stripBatchNoteToken } from '@/lib/batchDisplay';
import { buildThermalLabelsHtml } from '@/lib/print/tableReport';

describe('returns — sliceBatchAllocationsForReturn', () => {
  const allocs: BatchAllocation[] = [
    { batchId: 'b1', batchNo: 'A', expiryDate: '2026-08-01', qty: 10 },
    { batchId: 'b2', batchNo: 'B', expiryDate: '2026-09-01', qty: 10 },
  ];

  it('takes from first batch for partial return', () => {
    expect(sliceBatchAllocationsForReturn(allocs, 4)).toEqual([
      { batchId: 'b1', batchNo: 'A', expiryDate: '2026-08-01', qty: 4 },
    ]);
  });

  it('skips already-returned qty across batches', () => {
    expect(sliceBatchAllocationsForReturn(allocs, 5, 8)).toEqual([
      { batchId: 'b1', batchNo: 'A', expiryDate: '2026-08-01', qty: 2 },
      { batchId: 'b2', batchNo: 'B', expiryDate: '2026-09-01', qty: 3 },
    ]);
  });

  it('converts strip return qty to tablets when pack set', () => {
    // return 1 strip of pack 10, after 0 prior → 10 tablets from first batch
    expect(
      sliceBatchAllocationsForReturn(allocs, 1, 0, { saleUnit: 'strip', unitsPerPack: 10 })
    ).toEqual([{ batchId: 'b1', batchNo: 'A', expiryDate: '2026-08-01', qty: 10 }]);
  });

  it('returns empty for zero qty', () => {
    expect(sliceBatchAllocationsForReturn(allocs, 0)).toEqual([]);
  });
});

describe('returns — stripBatchNoteToken', () => {
  it('removes stock-adjust batch token', () => {
    expect(stripBatchNoteToken('Opened carton [batch:B12]')).toBe('Opened carton');
    expect(stripBatchNoteToken(undefined)).toBe('');
  });
});

describe('shelf labels — compact format', () => {
  it('joins salt · pack and batch · exp on one line each', () => {
    const html = buildThermalLabelsHtml(
      [
        {
          name: 'Panadol',
          sku: 'CODE-001',
          priceLabel: 'MRP Rs 70.00',
          genericName: 'Paracetamol',
          packSize: "10's",
          batchNo: 'Pana',
          expiryLabel: 'Aug 26',
        },
      ],
      'ALI PHARMACY'
    );
    expect(html).toContain("Paracetamol · 10's");
    expect(html).toContain('Batch Pana · Exp Aug 26');
    expect(html).not.toContain('class="generic"');
    expect(html).not.toContain('class="pack"');
  });
});
