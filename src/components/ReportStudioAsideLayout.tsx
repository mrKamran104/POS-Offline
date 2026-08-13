import { cn } from '@/lib/utils';

/** Shared label styling for report-studio filter fields (not bold). */
export const reportFilterLabelClass =
  'text-xs font-normal leading-tight text-muted-foreground';

/** Standard control height/text — matches main app forms (h-9, text-sm). */
export const reportFilterInputClass = 'h-9 text-sm';

/** Search inputs in report sidebars (icon on the left). */
export const reportFilterSearchInputClass = 'h-9 pl-8 text-sm';

/** Radix select menu — don't grow wider than the 300px sidebar. */
export const reportFilterSelectContentClass = 'max-h-72 max-w-[288px]';

/** Scrollable left panel body below ReportStudioAsideHeader. */
export function ReportStudioAsideScroll({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn('app-h-scroll min-h-0 flex-1', className)}>{children}</div>;
}

/** Filter block — symmetric padding under the header rule. */
export function ReportStudioFilterSection({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-3 border-b border-border/50 px-2 py-3', className)}>
      {children}
    </div>
  );
}

/** Label + control row — same spacing as Period (gap-1, normal-weight label). */
export function ReportFilterField({
  label,
  htmlFor,
  children,
  className,
  labelAction,
  divided,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
  labelAction?: React.ReactNode;
  /** Top rule + padding before column-filter blocks and similar. */
  divided?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-1.5',
        divided && 'border-t border-border/50 pt-2.5',
        className
      )}
    >
      {labelAction ? (
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={htmlFor} className={reportFilterLabelClass}>
            {label}
          </label>
          {labelAction}
        </div>
      ) : (
        <label htmlFor={htmlFor} className={reportFilterLabelClass}>
          {label}
        </label>
      )}
      {children}
    </div>
  );
}

/** Secondary list title below filters (e.g. Bills, By category) — matches panel header bar. */
export function ReportStudioAsideSubheader({
  title,
  action,
  className,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-card px-2',
        className
      )}
    >
      <span className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
        {title}
      </span>
      {action}
    </div>
  );
}
