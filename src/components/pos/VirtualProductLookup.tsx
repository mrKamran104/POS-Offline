import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { Product } from '@/types/pos';
import { cn } from '@/lib/utils';

type Props = {
  products: Product[];
  priceMode: 'retail' | 'wholesale';
  highlightProductId: string | null;
  formatMoney: (n: number) => string;
  getUnitPrice: (product: Product, mode: 'retail' | 'wholesale') => number;
  onPick: (productId: string) => void;
  emptyLabel?: string;
};

const ROW_H = 40;

/** Virtualized item master rows for POS (smooth with thousands of matches). */
export function VirtualProductLookup({
  products,
  priceMode,
  highlightProductId,
  formatMoney,
  getUnitPrice,
  onPick,
  emptyLabel = 'No items found',
}: Props) {
  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: products.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_H,
    overscan: 12,
  });

  if (products.length === 0) {
    return (
      <div className="min-h-0 flex-1 flex items-center justify-center text-sm text-muted-foreground px-3">
        {emptyLabel}
      </div>
    );
  }

  return (
    <div ref={parentRef} className="min-h-0 flex-1 overflow-auto">
      <div className="sticky top-0 z-20 grid grid-cols-[88px_1fr_56px_72px] gap-1 border-b bg-muted px-2 py-1.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground shadow-sm">
        <span>Code</span>
        <span>Name</span>
        <span className="text-right">Stock</span>
        <span className="text-right">{priceMode === 'wholesale' ? 'W.Sale' : 'Retail'}</span>
      </div>
      <div
        className="relative w-full"
        style={{ height: `${virtualizer.getTotalSize()}px` }}
      >
        {virtualizer.getVirtualItems().map((row) => {
          const product = products[row.index];
          const out = product.stock < 1;
          const price = getUnitPrice(product, priceMode);
          return (
            <button
              key={product.id}
              type="button"
              onClick={() => {
                if (!out) onPick(product.id);
              }}
              disabled={out}
              className={cn(
                'absolute left-0 top-0 w-full grid grid-cols-[88px_1fr_56px_72px] gap-1 items-center px-2 text-left text-sm border-b border-border/50',
                out ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-accent/60',
                highlightProductId === product.id && 'bg-primary/15'
              )}
              style={{
                height: `${row.size}px`,
                transform: `translateY(${row.start}px)`,
              }}
            >
              <span className="font-mono text-xs truncate">{product.sku}</span>
              <span className="min-w-0">
                <span className="block font-medium leading-tight truncate text-xs">{product.name}</span>
                {product.company ? (
                  <span className="block text-[10px] text-muted-foreground truncate">
                    {product.company}
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  'text-right tabular-nums text-xs font-semibold',
                  out && 'text-destructive'
                )}
              >
                {product.stock}
              </span>
              <span className="text-right font-semibold tabular-nums text-xs">
                {formatMoney(price)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
