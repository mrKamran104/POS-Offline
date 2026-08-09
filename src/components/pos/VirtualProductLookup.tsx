import { useEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { Product } from '@/types/pos';
import { isExpiredProduct, isMissingExpiry } from '@/lib/expiry';
import { formatPosStockLabel, isPosOutOfStock, posExpiryChip } from '@/lib/posPharmacy';
import { resolvePackQty, stripPriceToTabletPrice } from '@/lib/looseStock';
import { cn } from '@/lib/utils';

type Props = {
  products: Product[];
  priceMode: 'retail' | 'wholesale';
  highlightProductId: string | null;
  /** Keyboard ↑↓ selection index into `products` (−1 = none). */
  keyboardActiveIndex?: number;
  formatMoney: (n: number) => string;
  getUnitPrice: (product: Product, mode: 'retail' | 'wholesale') => number;
  onPick: (productId: string) => void;
  emptyLabel?: string;
  /** When true, expired in-stock items are not selectable. */
  enforceExpiry?: boolean;
  /** When true, a manager PIN can override the expiry block — let the click through
   * to `onPick` so it can open that override flow (same as typing the code + Enter). */
  managerPinConfigured?: boolean;
  /** Shop calendar YYYY-MM-DD — expiry checks use shop TZ, not browser local. */
  shopTodayKey?: string;
  /** Pharmacy edition: generic-first name, Medicine/MRP labels. */
  pharmacyMode?: boolean;
  /** Show expiry column (batch & expiry setting) — independent of pharmacy branding. */
  showExpiry?: boolean;
  expiryWarnDays?: number;
  formatDate?: (value: string, mode?: 'short' | 'long' | 'datetime') => string;
};

const ROW_H_TALL = 54;

/** Virtualized item master rows for POS (smooth with thousands of matches). */
export function VirtualProductLookup({
  products,
  priceMode,
  highlightProductId,
  keyboardActiveIndex = -1,
  formatMoney,
  getUnitPrice,
  onPick,
  emptyLabel = 'No items found',
  enforceExpiry = false,
  managerPinConfigured = false,
  shopTodayKey,
  pharmacyMode = false,
  showExpiry = false,
  expiryWarnDays = 30,
  formatDate,
}: Props) {
  const parentRef = useRef<HTMLDivElement>(null);
  /** Keep row height consistent so name-only vs name+meta rows stay aligned. */
  const rowH = ROW_H_TALL;

  const virtualizer = useVirtualizer({
    count: products.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowH,
    overscan: 12,
  });

  useEffect(() => {
    if (keyboardActiveIndex < 0 || keyboardActiveIndex >= products.length) return;
    virtualizer.scrollToIndex(keyboardActiveIndex, { align: 'auto' });
  }, [keyboardActiveIndex, products.length, virtualizer]);

  if (products.length === 0) {
    return (
      <div className="min-h-0 flex-1 flex items-center justify-center text-sm text-muted-foreground px-3">
        {emptyLabel}
      </div>
    );
  }

  const gridCols = showExpiry
    ? 'grid-cols-[64px_minmax(0,1fr)_52px_6.75rem_64px]'
    : 'grid-cols-[88px_1fr_56px_72px]';

  return (
    <div ref={parentRef} className="min-h-0 flex-1 overflow-auto">
      <div
        className={cn(
          'sticky top-0 z-20 grid gap-1 border-b bg-muted px-2 py-1.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground shadow-sm',
          gridCols
        )}
      >
        <span>Code</span>
        <span>{pharmacyMode ? 'Medicine' : 'Name'}</span>
        <span className="text-right">Stock</span>
        {showExpiry && <span className="text-right">Exp</span>}
        <span className="text-right">
          {priceMode === 'wholesale' ? 'W.Sale' : pharmacyMode ? 'MRP' : 'Retail'}
        </span>
      </div>
      <div className="relative w-full" style={{ height: `${virtualizer.getTotalSize()}px` }}>
        {virtualizer.getVirtualItems().map((row) => {
          const product = products[row.index];
          const out = isPosOutOfStock(product);
          const expired = enforceExpiry && isExpiredProduct(product.expiryDate, shopTodayKey);
          const missingExpiry = enforceExpiry && isMissingExpiry(product.expiryDate);
          // A manager PIN can override the expiry block (same as typing the code +
          // Enter) — only hard-disable the row for genuine out-of-stock.
          const blocked = out || ((expired || missingExpiry) && !managerPinConfigured);
          const price = getUnitPrice(product, priceMode);
          const pack = resolvePackQty(product);
          const stockLabel = out
            ? '0'
            : expired
              ? 'Exp'
              : missingExpiry
                ? 'NoExp'
                : formatPosStockLabel(product);
          const expiryChip =
            showExpiry && formatDate
              ? posExpiryChip(product.expiryDate, formatDate, expiryWarnDays)
              : null;
          const kbActive = row.index === keyboardActiveIndex;

          return (
            <button
              key={product.id}
              type="button"
              onClick={() => {
                if (!blocked) onPick(product.id);
              }}
              disabled={blocked}
              className={cn(
                'absolute left-0 top-0 w-full grid gap-1 items-center px-2 text-left text-sm border-b border-border/50',
                gridCols,
                blocked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-accent/60',
                expired && !out && 'bg-destructive/5',
                missingExpiry && !out && !expired && 'bg-amber-500/5',
                expiryChip?.status === 'soon' && !blocked && 'bg-amber-500/[0.04]',
                highlightProductId === product.id && 'bg-primary/15',
                kbActive && !blocked && 'bg-primary/20 ring-1 ring-inset ring-primary/40'
              )}
              style={{
                height: `${row.size}px`,
                transform: `translateY(${row.start}px)`,
              }}
            >
              <span className="font-mono text-[10px] truncate leading-tight">{product.sku}</span>
              <span className="min-w-0 py-0.5">
                {pharmacyMode && product.genericName ? (
                  <>
                    <span className="block font-semibold leading-tight truncate text-xs text-primary">
                      {product.genericName}
                    </span>
                    <span className="block text-[10px] text-foreground/90 truncate leading-tight">
                      {product.name}
                    </span>
                  </>
                ) : (
                  <span className="block font-medium leading-tight truncate text-xs">{product.name}</span>
                )}
                {pharmacyMode ? (
                  <span className="block text-[10px] text-muted-foreground truncate leading-tight">
                    {[product.company, product.packSize, product.location].filter(Boolean).join(' · ') ||
                      product.genericName ||
                      '—'}
                  </span>
                ) : (
                  <span className="block text-[10px] text-muted-foreground truncate leading-tight min-h-[14px]">
                    {[product.company || product.genericName, product.location, product.packSize]
                      .filter(Boolean)
                      .join(' · ') || '\u00A0'}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  'text-right tabular-nums text-[10px] font-semibold leading-tight',
                  out && 'text-destructive',
                  (expired || missingExpiry) && !out && 'text-destructive'
                )}
              >
                {stockLabel}
              </span>
              {showExpiry && (
                <span
                  className={cn(
                    'text-right tabular-nums text-[10px] leading-tight whitespace-nowrap',
                    expiryChip?.className
                  )}
                  title={expiryChip?.label}
                >
                  <span className="block">{expiryChip?.dateLabel ?? '—'}</span>
                  {expiryChip?.daysLabel ? (
                    <span className="block">{expiryChip.daysLabel}</span>
                  ) : null}
                </span>
              )}
              <span className="text-right leading-tight">
                <span className="block font-semibold tabular-nums text-xs">{formatMoney(price)}</span>
                {pack && pack > 1 && (
                  <span className="block text-[9px] text-muted-foreground tabular-nums">
                    {formatMoney(stripPriceToTabletPrice(price, pack))}/pc
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
