import { cn } from '@/lib/utils';

interface PageShellProps {
  children: React.ReactNode;
  className?: string;
  /** Full viewport height with internal scroll — same as POS page */
  fillViewport?: boolean;
}

/** App page wrapper — full main width, p-4 padding (matches POS). */
export function PageShell({ children, className, fillViewport }: PageShellProps) {
  return (
    <div
      className={cn(
        'p-4',
        fillViewport &&
          'flex h-[calc(100vh-4rem)] min-h-0 flex-col overflow-hidden md:h-[calc(100vh)]',
        className
      )}
    >
      {children}
    </div>
  );
}

export function PageScroll({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('min-h-0 flex-1 overflow-y-auto', className)}>{children}</div>;
}
