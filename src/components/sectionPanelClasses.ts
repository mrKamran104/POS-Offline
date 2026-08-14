import { cn } from '@/lib/utils';

/** Semantic left-accent tones for entry / action panels (Purchases Stock In / Returns pattern). */
export type SectionTone = 'inbound' | 'return' | 'money' | 'adjust' | 'expense' | 'edit' | 'neutral';

export const SECTION_TONE: Record<SectionTone, { panel: string; header: string; icon: string }> = {
  inbound: {
    panel: 'border-l-[3px] border-l-primary',
    header: 'bg-primary/5',
    icon: 'text-primary',
  },
  return: {
    panel: 'border-l-[3px] border-l-amber-600',
    header: 'bg-amber-500/5',
    icon: 'text-amber-700 dark:text-amber-500',
  },
  money: {
    panel: 'border-l-[3px] border-l-emerald-600',
    header: 'bg-emerald-500/5',
    icon: 'text-emerald-700 dark:text-emerald-500',
  },
  adjust: {
    panel: 'border-l-[3px] border-l-sky-600',
    header: 'bg-sky-500/5',
    icon: 'text-sky-700 dark:text-sky-500',
  },
  expense: {
    panel: 'border-l-[3px] border-l-rose-600',
    header: 'bg-rose-500/5',
    icon: 'text-rose-700 dark:text-rose-500',
  },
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

export function sectionPanelClass(tone: SectionTone = 'neutral') {
  return cn('rounded-md border bg-card', SECTION_TONE[tone].panel);
}

export function sectionHeaderClass(tone: SectionTone = 'neutral') {
  return cn(
    'border-b px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground',
    SECTION_TONE[tone].header
  );
}

export function sectionIconClass(tone: SectionTone = 'neutral') {
  return SECTION_TONE[tone].icon;
}
