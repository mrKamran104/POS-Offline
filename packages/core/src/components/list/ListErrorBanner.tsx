import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Inline fetch-error banner with optional Retry. */
export function ListErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="shrink-0 flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" className="h-7" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
