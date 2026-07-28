import { getBuiltEdition, shopTypeLabel } from '@/lib/shopType';
import { cn } from '@/lib/utils';
import { Coffee, Pill, Smartphone, Store } from 'lucide-react';
import type { ShopType } from '@/lib/shopType';

const EDITION_ICONS: Record<ShopType, typeof Store> = {
  general: Store,
  pharmacy: Pill,
  mobile: Smartphone,
  cafe: Coffee,
};

/** Compact read-only label — edition is build-locked, never editable here. */
export function EditionReadonly({
  id,
  className,
}: {
  id?: string;
  className?: string;
}) {
  const edition = getBuiltEdition();
  const Icon = EDITION_ICONS[edition];

  return (
    <div
      id={id}
      className={cn(
        'flex items-center gap-2 rounded-md border border-border/80 bg-muted/30 px-2.5 py-1.5 text-sm',
        className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="text-muted-foreground">Installed edition</span>
      <span className="font-semibold text-foreground">{shopTypeLabel(edition)}</span>
    </div>
  );
}
