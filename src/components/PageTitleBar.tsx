import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

type Props = {
  title: string;
  /** Lucide icon shown after the primary accent bar */
  icon?: LucideIcon;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
  /** Inline after title (e.g. unsaved warning, day closed) */
  notice?: React.ReactNode;
};

/**
 * Shared page title: primary bar → icon → heading (same size on every page).
 * PageShell keeps this outside the scroll region so it never moves.
 */
export function PageTitleBar({ title, icon: Icon, subtitle, actions, className, notice }: Props) {
  return (
    <div
      className={cn(
        'shrink-0 bg-background min-w-0',
        'flex flex-col gap-2 border-b border-primary/15 pb-2 sm:flex-row sm:items-start sm:justify-between md:items-center',
        className
      )}
    >
      <div className="min-w-0 flex items-center gap-2">
        <span className="h-5 w-1 rounded-full bg-primary shrink-0" aria-hidden />
        {Icon && <Icon className="h-5 w-5 text-primary shrink-0" aria-hidden />}
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
            <h1 className="text-base sm:text-lg font-bold leading-tight text-foreground truncate">{title}</h1>
            {notice ? <div className="min-w-0 text-[11px] leading-snug font-normal">{notice}</div> : null}
          </div>
          {subtitle && (
            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{subtitle}</p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:justify-end">
          {actions}
        </div>
      )}
    </div>
  );
}

PageTitleBar.displayName = 'PageTitleBar';
