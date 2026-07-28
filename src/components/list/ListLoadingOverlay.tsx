import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Centered spinner over a relative list/table container (keeps headers visible). */
export function ListLoadingOverlay({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'absolute inset-0 z-10 flex items-center justify-center bg-background/50',
        className
      )}
      aria-busy="true"
      aria-live="polite"
    >
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  );
}
