import { Check, Coffee, Pill, Smartphone, Store } from 'lucide-react';
import { SHOP_TYPE_OPTIONS, normalizeShopType, type ShopType } from '@/lib/shopType';
import { cn } from '@/lib/utils';

const SHOP_TYPE_ICONS: Record<ShopType, typeof Store> = {
  general: Store,
  pharmacy: Pill,
  mobile: Smartphone,
  cafe: Coffee,
};

/**
 * @deprecated Prefer EditionReadonly — shop type is build-locked.
 * Kept for any leftover callers / docs.
 */
export function ShopTypeSelect({
  id,
  value,
  onValueChange,
  className,
  options = SHOP_TYPE_OPTIONS.filter((o) => o.buildable),
}: {
  id?: string;
  value: ShopType;
  onValueChange: (value: ShopType) => void;
  className?: string;
  options?: typeof SHOP_TYPE_OPTIONS;
  /** @deprecated Cards layout — ignored */
  triggerClassName?: string;
}) {
  const type = normalizeShopType(value);

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label="Shop type"
      className={cn('grid grid-cols-1 gap-2 sm:grid-cols-2', className)}
    >
      {options.map((option) => {
        const selected = type === option.value;
        const Icon = SHOP_TYPE_ICONS[option.value];

        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onValueChange(option.value)}
            className={cn(
              'group relative flex min-w-0 items-start gap-2.5 rounded-md border px-3 py-2.5 text-left transition-colors',
              selected
                ? 'border-primary/30 bg-primary/[0.05]'
                : 'border-border bg-background hover:border-primary/15 hover:bg-primary/[0.03]'
            )}
          >
            <span
              className={cn(
                'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors',
                selected
                  ? 'border-primary/25 bg-primary/[0.08] text-primary'
                  : 'border-border/80 bg-muted/40 text-muted-foreground group-hover:border-primary/15'
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 pt-0.5">
              <span className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-foreground">{option.label}</span>
                {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden /> : null}
              </span>
              <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">
                {option.description}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
