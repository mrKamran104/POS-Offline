import type { LucideIcon } from 'lucide-react';
import { Smartphone, Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';

export const MOBILE_CATEGORY_PRESETS = ['Phones', 'Panels', 'Covers', 'Chargers', 'Accessories'] as const;

/** Compact Phone / Accessory segmented control. */
export function ItemTypeToggle({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (phone: boolean) => void;
}) {
  return (
    <div
      className="inline-flex h-8 overflow-hidden rounded-md border border-input bg-background"
      role="group"
      aria-label="Item type"
    >
      <TypeSeg
        active={value}
        icon={Smartphone}
        label="Phone"
        onClick={() => onChange(true)}
      />
      <TypeSeg
        active={!value}
        icon={Wrench}
        label="Accessory"
        onClick={() => onChange(false)}
        border
      />
    </div>
  );
}

function TypeSeg({
  active,
  icon: Icon,
  label,
  onClick,
  border,
}: {
  active: boolean;
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  border?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-full items-center gap-1 px-2.5 text-xs font-semibold transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        border && 'border-l border-input',
        active
          ? 'bg-primary text-primary-foreground'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {label}
    </button>
  );
}

export function FilterChip({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-md px-2.5 py-1 text-xs font-medium transition-colors shrink-0',
        active
          ? 'bg-foreground text-background'
          : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
    >
      {label}
    </button>
  );
}

export function ProductTypeBadge({ phone }: { phone: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded px-1.5 py-0 text-[9px] font-semibold leading-4',
        phone
          ? 'bg-primary/10 text-primary'
          : 'bg-sky-500/10 text-sky-800 dark:text-sky-300'
      )}
    >
      {phone ? <Smartphone className="h-2.5 w-2.5" /> : <Wrench className="h-2.5 w-2.5" />}
      {phone ? 'Phone' : 'Part'}
    </span>
  );
}
