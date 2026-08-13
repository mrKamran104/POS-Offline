import { cn } from '@/lib/utils';

type Props = {
  title?: string;
  className?: string;
};

/** Sticky title for report-studio left panels (filters / columns). */
export function ReportStudioAsideHeader({
  title = 'Report filters',
  className,
}: Props) {
  return (
    <div
      className={cn(
        'flex h-9 shrink-0 items-center border-b border-border/70 bg-card px-2',
        className
      )}
    >
      <div className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
        {title}
      </div>
    </div>
  );
}
