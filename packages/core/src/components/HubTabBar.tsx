import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type HubTabItem = {
  id: string;
  label: string;
  icon?: LucideIcon;
  /** Short hint shown when this tab is active */
  hint?: string;
};

type Props = {
  tabs: HubTabItem[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
};

/**
 * Segmented hub tabs for merged pages (Item Master, Purchases, …).
 * Full-width on sm+, clear active pill, optional hint under the strip.
 */
export function HubTabBar({ tabs, value, onChange, className }: Props) {
  if (tabs.length < 2) return null;
  const active = tabs.find((t) => t.id === value) ?? tabs[0];

  return (
    <div className={cn('shrink-0 space-y-1.5', className)}>
      <div
        role="tablist"
        aria-label="Section"
        className="flex w-full rounded-md border bg-muted/60 p-0.5 gap-0.5"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = tab.id === value;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChange(tab.id)}
              className={cn(
                'flex flex-1 items-center justify-center gap-1.5 rounded-sm px-3 py-2 text-xs font-semibold transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                selected
                  ? 'bg-background text-foreground shadow-sm border border-border/80'
                  : 'text-muted-foreground hover:text-foreground hover:bg-background/50 border border-transparent'
              )}
            >
              {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />}
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>
      {active?.hint && (
        <p className="px-0.5 text-[11px] text-muted-foreground leading-snug">{active.hint}</p>
      )}
    </div>
  );
}
