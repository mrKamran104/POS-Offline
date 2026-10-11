import { WifiOff, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useServerConnection } from '@/hooks/useServerConnection';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

/** Top strip when the API / main PC is unreachable (multi-PC tills + local backend). */
export function ServerConnectionBanner({ className }: { className?: string }) {
  const { user } = useAuth();
  const { online, checking, retry } = useServerConnection(Boolean(user));

  if (!user || online) return null;

  return (
    <div
      role="alert"
      className={cn(
        'flex shrink-0 items-center justify-between gap-2 border-b border-amber-600/40',
        'bg-amber-50 px-3 py-1.5 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100',
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <p className="min-w-0 leading-snug">
          <span className="font-semibold">Server not reachable.</span>{' '}
          <span className="text-amber-900/90 dark:text-amber-100/90">
            If this is an extra till, turn on the main PC and check the LAN address in Settings.
            Sales will work again when the connection returns.
          </span>
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 shrink-0 border-amber-700/40 bg-background/80 text-xs"
        disabled={checking}
        onClick={() => retry()}
      >
        <RefreshCw className={cn('mr-1 h-3 w-3', checking && 'animate-spin')} />
        Retry
      </Button>
    </div>
  );
}
