import type { BatchAllocation } from '@/types/pos';
import { formatBatchAllocationsSummary } from '@/lib/batchDisplay';
import { cn } from '@/lib/utils';

type Props = {
  allocations?: BatchAllocation[];
  formatDate?: (value: string, mode?: 'short' | 'long' | 'datetime') => string;
  className?: string;
  emptyLabel?: string;
};

/** Compact batch/expiry lines for invoice & return views. */
export function BatchDetailLines({
  allocations,
  formatDate,
  className,
  emptyLabel,
}: Props) {
  const lines = formatBatchAllocationsSummary(allocations, formatDate);
  if (!lines.length) {
    if (!emptyLabel) return null;
    return <p className={cn('text-[10px] text-muted-foreground', className)}>{emptyLabel}</p>;
  }
  return (
    <ul className={cn('space-y-0.5 text-[10px] text-muted-foreground font-mono', className)}>
      {lines.map((line, i) => (
        <li key={i} className="truncate" title={line}>
          {line}
        </li>
      ))}
    </ul>
  );
}
