import { cn } from '@/lib/utils';

interface PageShellProps {
  children: React.ReactNode;
  className?: string;
  /** Fill main column with internal scroll — POS / dense masters */
  fillViewport?: boolean;
}

/** App page wrapper inside Layout main column. */
export function PageShell({ children, className, fillViewport }: PageShellProps) {
  return (
    <div
      className={cn(
        'p-4',
        fillViewport
          ? 'flex h-full min-h-0 flex-1 flex-col overflow-hidden'
          : 'min-h-0 flex-1 overflow-y-auto',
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
