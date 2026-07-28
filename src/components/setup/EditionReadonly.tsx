import { shopTypeLabel, type ShopType } from '@/lib/shopType';
import { cn } from '@/lib/utils';
import { Pill, Store } from 'lucide-react';

const EDITION_ICONS: Record<ShopType, typeof Store> = {
  general: Store,
  pharmacy: Pill,
};

/** Compact read-only label — shop type is set once at setup, not editable here. */
export function EditionReadonly({
  shopType,
  id,
  className,
}: {
  shopType: ShopType;
  id?: string;
  className?: string;
}) {
  const Icon = EDITION_ICONS[shopType] ?? Store;

  return (
    <div
      id={id}
      className={cn(
        'flex items-center gap-2 rounded-md border border-border/80 bg-muted/30 px-2.5 py-1.5 text-sm',
        className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="text-muted-foreground">Shop type</span>
      <span className="font-semibold text-foreground">{shopTypeLabel(shopType)}</span>
    </div>
  );
}
