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

/** Proportional slice of batch allocations for a partial return qty. */
export function sliceBatchAllocationsForReturn(
  allocations: BatchAllocation[] | undefined,
  returnQty: number
): BatchAllocation[] {
  if (!allocations?.length || returnQty <= 0) return [];
  let remaining = returnQty;
  const out: BatchAllocation[] = [];
  for (const alloc of allocations) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, alloc.qty);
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
