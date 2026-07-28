import type { BatchAllocation } from '@/types/pos';

export function formatBatchExpiry(expiryDate?: string | null, formatDate?: (v: string, mode?: string) => string): string {
  if (!expiryDate) return '—';
  const key = String(expiryDate).slice(0, 10);
  return formatDate ? formatDate(key, 'date') : key;
}

export function formatBatchAllocation(
  alloc: BatchAllocation,
  formatDate?: (v: string, mode?: string) => string
): string {
  const batch = alloc.batchNo?.trim() || '—';
  const exp = formatBatchExpiry(alloc.expiryDate, formatDate);
  const unit =
    alloc.saleUnit === 'loose' ? 'tab' : alloc.saleUnit === 'strip' ? 'str' : '';
  return `${batch} · ${exp} · ×${alloc.qty}${unit ? ` ${unit}` : ''}`;
}

export function formatBatchAllocationsSummary(
  allocations: BatchAllocation[] | undefined,
  formatDate?: (v: string, mode?: string) => string
): string[] {
  if (!allocations?.length) return [];
  return allocations.map((a) => formatBatchAllocation(a, formatDate));
}

/** Proportional slice of batch allocations for a partial return qty.
 * Pass `alreadyReturnedQty` so subsequent partial returns skip prior slices.
 * When pack>1, quantities are sale units and allocations are tablet units.
 */
export function sliceBatchAllocationsForReturn(
  allocations: BatchAllocation[] | undefined,
  returnQty: number,
  alreadyReturnedQty = 0,
  opts?: { saleUnit?: 'strip' | 'loose'; unitsPerPack?: number }
): BatchAllocation[] {
  if (!allocations?.length || returnQty <= 0) return [];
  const pack = Number(opts?.unitsPerPack) || 0;
  const saleUnit = opts?.saleUnit || (pack > 1 ? 'loose' : 'strip');
  const toUnits = (saleQty: number) => {
    const q = Math.max(0, Number(saleQty) || 0);
    if (pack > 1) {
      if (saleUnit === 'loose') return q;
      return q * pack;
    }
    return q;
  };
  let skip = toUnits(alreadyReturnedQty);
  let remaining = toUnits(returnQty);
  const out: BatchAllocation[] = [];
  for (const alloc of allocations) {
    if (remaining <= 0) break;
    let avail = alloc.qty;
    if (avail <= 0) continue;
    if (skip > 0) {
      const skipped = Math.min(skip, avail);
      skip -= skipped;
      avail -= skipped;
    }
    if (avail <= 0) continue;
    const take = Math.min(remaining, avail);
    if (take <= 0) continue;
    out.push({ ...alloc, qty: take });
    remaining -= take;
  }
  return out;
}

export const STOCK_ADJUST_BATCH_NOTE = /\[batch:([^\]]+)\]/;

export function stripBatchNoteToken(notes?: string): string {
  if (!notes) return '';
  return notes.replace(STOCK_ADJUST_BATCH_NOTE, '').replace(/\s+$/, '').trim();
}
