import { cn } from '@/lib/utils';

type Props = {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
  /** Soft alert line under subtitle (e.g. day closed) */
  notice?: React.ReactNode;
};

/**
 * Shop-style page title strip — dense header with optional actions.
 * Keeps Payilo teal primary accents.
 */
export function PageTitleBar({ title, subtitle, actions, className, notice }: Props) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 border-b border-primary/15 pb-2 sm:flex-row sm:items-center sm:justify-between',
        className
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="hidden sm:block h-5 w-1 rounded-full bg-primary shrink-0" />
          <h1 className="text-lg md:text-xl font-bold leading-tight text-foreground truncate">
            {title}
          </h1>
        </div>
        {subtitle && (
          <p className="text-[11px] text-muted-foreground mt-0.5 sm:pl-3">{subtitle}</p>
        )}
        {notice && <div className="mt-1 sm:pl-3">{notice}</div>}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">{actions}</div>
      )}
    </div>
  );
}
