import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SECTION_TONE, type SectionTone } from '@/components/sectionPanelClasses';

export type { SectionTone } from '@/components/sectionPanelClasses';

type SectionPanelProps = {
  tone?: SectionTone;
  title: React.ReactNode;
  icon?: LucideIcon;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  withHeader?: boolean;
};

export function SectionPanel({
  tone = 'neutral',
  title,
  icon: Icon,
  headerRight,
  children,
  className,
  bodyClassName,
  withHeader = true,
}: SectionPanelProps) {
  const t = SECTION_TONE[tone];
  return (
    <div className={cn('shrink-0 rounded-md border bg-card', t.panel, className)}>
      {withHeader && (
        <div
          className={cn(
            'border-b px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-2',
            t.header
          )}
        >
          {Icon && <Icon className={cn('h-3.5 w-3.5 shrink-0', t.icon)} aria-hidden />}
          <span className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">{title}</span>
          {headerRight}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}
