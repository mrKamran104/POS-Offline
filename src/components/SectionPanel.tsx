import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Semantic left-accent tones for entry / action panels (Purchases Stock In / Returns pattern). */
export type SectionTone = 'inbound' | 'return' | 'money' | 'adjust' | 'expense' | 'edit' | 'neutral';

const TONE: Record<
  SectionTone,
  { panel: string; header: string; icon: string }
> = {
  /** Stock in, new sale/quote, new master records */
  inbound: {
    panel: 'border-l-[3px] border-l-primary',
    header: 'bg-primary/5',
    icon: 'text-primary',
  },
  /** Sale / purchase returns */
  return: {
    panel: 'border-l-[3px] border-l-amber-600',
    header: 'bg-amber-500/5',
    icon: 'text-amber-700 dark:text-amber-500',
  },
  /** Credit collect, supplier pay, cash drawer */
  money: {
    panel: 'border-l-[3px] border-l-emerald-600',
    header: 'bg-emerald-500/5',
    icon: 'text-emerald-700 dark:text-emerald-500',
  },
  /** Stock adjustment */
  adjust: {
    panel: 'border-l-[3px] border-l-sky-600',
    header: 'bg-sky-500/5',
    icon: 'text-sky-700 dark:text-sky-500',
  },
  /** Expenses / cash out */
  expense: {
    panel: 'border-l-[3px] border-l-rose-600',
    header: 'bg-rose-500/5',
    icon: 'text-rose-700 dark:text-rose-500',
  },
  /** Editing an existing master record */
  edit: {
    panel: 'border-l-[3px] border-l-violet-600',
    header: 'bg-violet-500/5',
    icon: 'text-violet-700 dark:text-violet-400',
  },
  neutral: {
    panel: '',
    header: 'bg-muted/50',
    icon: 'text-muted-foreground',
  },
};

type SectionPanelProps = {
  tone?: SectionTone;
  title: React.ReactNode;
  icon?: LucideIcon;
  /** Extra nodes in the header row (badges, buttons) */
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Default true — show titled header strip */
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
  const t = TONE[tone];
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

/** Class helpers when a full SectionPanel wrapper isn’t practical. */
export function sectionPanelClass(tone: SectionTone = 'neutral') {
  return cn('rounded-md border bg-card', TONE[tone].panel);
}

export function sectionHeaderClass(tone: SectionTone = 'neutral') {
  return cn(
    'border-b px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground',
    TONE[tone].header
  );
}

export function sectionIconClass(tone: SectionTone = 'neutral') {
  return TONE[tone].icon;
}
