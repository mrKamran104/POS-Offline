import { Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { usePOS } from '@/contexts/POSContext';
import { cn } from '@/lib/utils';

/** Compact offline-feel sync indicator (saving / saved / error). */
export function SyncStatusBadge({ className }: { className?: string }) {
  const { syncStatus, syncMessage } = usePOS();

  if (syncStatus === 'idle') return null;

  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium',
        syncStatus === 'saving' && 'border-primary/30 bg-primary/10 text-primary',
        syncStatus === 'saved' && 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
        syncStatus === 'error' && 'border-destructive/40 bg-destructive/10 text-destructive',
        className
      )}
      role="status"
      aria-live="polite"
    >
      {syncStatus === 'saving' && <Loader2 className="h-3 w-3 animate-spin shrink-0" />}
      {syncStatus === 'saved' && <CheckCircle2 className="h-3 w-3 shrink-0" />}
      {syncStatus === 'error' && <AlertCircle className="h-3 w-3 shrink-0" />}
      <span className="truncate max-w-[200px]">{syncMessage || syncStatus}</span>
    </div>
  );
}
