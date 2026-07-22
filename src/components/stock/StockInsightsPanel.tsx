import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronDown, Package, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import type { PurchaseSuggestion, StockInsights } from '@/lib/stockInsights';
import { stockAlertTotal } from '@/lib/stockInsights';
import { formatLooseStockDisplay } from '@/lib/looseStock';
import { cn } from '@/lib/utils';

function stockLabel(stock: number, looseQty?: number, unitsPerPack?: number) {
  const loose = Number(looseQty) || 0;
  const pack = Number(unitsPerPack) || 0;
  if (loose > 0 && pack > 1) return formatLooseStockDisplay(stock, loose, pack, 'Tab');
  if (loose > 0) return `${stock} + ${loose}t`;
  return String(stock);
}

type Props = {
  data: StockInsights | null;
  loading?: boolean;
  className?: string;
  /** Stock Report overview or Purchases: restock suggestions with add action */
  mode?: 'overview' | 'purchase';
  /** panel = full card; inline = compact chips; compact = Purchases toolbar row */
  layout?: 'panel' | 'inline' | 'compact';
  activeFilter?: string;
  onFilterSelect?: (filter: string) => void;
  onAddSuggestion?: (item: PurchaseSuggestion) => void;
};

type AlertChipProps = {
  label: string;
  shortLabel?: string;
  count: number;
  filter: string;
  tone: 'danger' | 'warn' | 'muted';
  href: string;
  active?: boolean;
  onFilterSelect?: (filter: string) => void;
};

function AlertChip({
  label,
  shortLabel,
  count,
  filter,
  tone,
  href,
  active,
  onFilterSelect,
}: AlertChipProps) {
  if (count <= 0) return null;

  const className = cn(
    'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors',
    tone === 'danger' && 'border-destructive/25 bg-destructive/5 hover:bg-destructive/10',
    tone === 'warn' && 'border-amber-500/25 bg-amber-500/5 hover:bg-amber-500/10',
    tone === 'muted' && 'border-border bg-muted/30 hover:bg-muted/50',
    active && 'ring-1 ring-primary border-primary/40'
  );

  const content = (
    <>
      <span className="text-muted-foreground">{shortLabel ?? label}</span>
      <span
        className={cn(
          'font-bold tabular-nums',
          tone === 'danger' && 'text-destructive',
          tone === 'warn' && 'text-amber-800 dark:text-amber-300'
        )}
      >
        {count}
      </span>
    </>
  );

  if (onFilterSelect) {
    return (
      <button type="button" className={className} title={label} onClick={() => onFilterSelect(filter)}>
        {content}
      </button>
    );
  }

  return (
    <Link to={href} className={className} title={label}>
      {content}
    </Link>
  );
}

function CountCard({
  label,
  count,
  tone,
  href,
}: {
  label: string;
  count: number;
  tone: 'danger' | 'warn' | 'muted';
  href: string;
}) {
  if (count <= 0) return null;
  return (
    <Link
      to={href}
      className={cn(
        'rounded-md border px-3 py-2 transition-colors hover:bg-muted/40',
        tone === 'danger' && 'border-destructive/30 bg-destructive/5',
        tone === 'warn' && 'border-amber-500/30 bg-amber-500/5',
        tone === 'muted' && 'border-border bg-card'
      )}
    >
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          'text-xl font-bold tabular-nums',
          tone === 'danger' && 'text-destructive',
          tone === 'warn' && 'text-amber-800 dark:text-amber-300'
        )}
      >
        {count}
      </p>
    </Link>
  );
}

function OverviewAlertChips({
  data,
  activeFilter,
  onFilterSelect,
  className,
}: {
  data: StockInsights;
  activeFilter?: string;
  onFilterSelect?: (filter: string) => void;
  className?: string;
}) {
  const chip = (props: Omit<AlertChipProps, 'active' | 'onFilterSelect'>) => (
    <AlertChip {...props} active={activeFilter === props.filter} onFilterSelect={onFilterSelect} />
  );

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mr-0.5">
        Alerts
      </span>
      {chip({
        label: 'Out of stock',
        shortLabel: 'Out',
        count: data.counts.out,
        filter: 'out',
        tone: 'muted',
        href: '/stock-report?filter=out',
      })}
      {chip({
        label: 'Low stock',
        shortLabel: 'Low',
        count: data.counts.low,
        filter: 'low',
        tone: 'warn',
        href: '/stock-report?filter=low',
      })}
      {data.trackExpiry && (
        <>
          {chip({
            label: 'Expired on shelf',
            shortLabel: 'Expired',
            count: data.counts.expired,
            filter: 'expired',
            tone: 'danger',
            href: '/stock-report?filter=expired',
          })}
          {chip({
            label: `Expiring (${data.expiryWarnDays} days)`,
            shortLabel: `Exp ${data.expiryWarnDays}d`,
            count: data.counts.expiring,
            filter: 'expiring',
            tone: 'warn',
            href: '/stock-report?filter=expiring',
          })}
          {chip({
            label: 'Missing expiry',
            shortLabel: 'No exp',
            count: data.counts.missingExpiry,
            filter: 'missingExpiry',
            tone: 'danger',
            href: '/stock-report?filter=missingExpiry',
          })}
        </>
      )}
    </div>
  );
}

function PurchaseSuggestionChip({
  item,
  onAdd,
}: {
  item: PurchaseSuggestion;
  onAdd?: (item: PurchaseSuggestion) => void;
}) {
  return (
    <div className="inline-flex h-7 max-w-[min(100%,14rem)] shrink-0 items-center gap-1 rounded-md border bg-background pl-2 pr-0.5 text-[11px]">
      <span className="min-w-0 truncate font-medium" title={item.name}>
        {item.name}
      </span>
      <span className="shrink-0 tabular-nums text-muted-foreground" title={`Stock ${stockLabel(item.stock, item.looseQty, item.unitsPerPack)} · reorder ${item.reorderLevel}`}>
        +{item.suggestQty}
      </span>
      {onAdd && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-6 w-6 shrink-0"
          onClick={() => onAdd(item)}
          title={`Add ${item.name} (+${item.suggestQty})`}
        >
          <ShoppingCart className="h-3 w-3" />
        </Button>
      )}
    </div>
  );
}

function PurchaseSuggestionsCompact({
  suggestions,
  onAddSuggestion,
  className,
}: {
  suggestions: PurchaseSuggestion[];
  onAddSuggestion?: (item: PurchaseSuggestion) => void;
  className?: string;
}) {
  return (
    <Collapsible defaultOpen={false} className={cn('rounded-md border bg-muted/15', className)}>
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-muted/30 [&[data-state=open]>svg.chevron]:rotate-180">
        <ShoppingCart className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="text-[11px] font-semibold text-foreground">Suggested to buy</span>
        <Badge variant="secondary" className="h-5 px-1.5 text-[10px] tabular-nums">
          {suggestions.length}
        </Badge>
        <ChevronDown className="chevron ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-wrap gap-1 border-t px-2 py-1.5 max-h-24 overflow-auto">
          {suggestions.map((s) => (
            <PurchaseSuggestionChip key={s.productId} item={s} onAdd={onAddSuggestion} />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function StockInsightsPanel({
  data,
  loading,
  className,
  mode = 'overview',
  layout = 'panel',
  activeFilter,
  onFilterSelect,
  onAddSuggestion,
}: Props) {
  if (loading) {
    if (layout === 'inline' || layout === 'compact') {
      return (
        <p className={cn('text-[11px] text-muted-foreground', className)}>
          {layout === 'compact' ? 'Loading suggestions…' : 'Loading alerts…'}
        </p>
      );
    }
    return (
      <div className={cn('rounded-md border bg-card px-3 py-2 text-xs text-muted-foreground', className)}>
        Loading stock alerts…
      </div>
    );
  }

  if (!data) return null;

  const total = stockAlertTotal(data.counts, data.trackExpiry);
  const suggestions = data.purchaseSuggestions;

  if (mode === 'overview' && total === 0 && suggestions.length === 0) {
    return null;
  }

  if (mode === 'purchase' && suggestions.length === 0) {
    return null;
  }

  if (mode === 'overview' && layout === 'inline') {
    if (total === 0) return null;
    return (
      <OverviewAlertChips
        data={data}
        activeFilter={activeFilter}
        onFilterSelect={onFilterSelect}
        className={className}
      />
    );
  }

  if (mode === 'purchase' && layout === 'compact') {
    return (
      <PurchaseSuggestionsCompact
        suggestions={suggestions}
        onAddSuggestion={onAddSuggestion}
        className={className}
      />
    );
  }

  return (
    <div className={cn('rounded-md border bg-card', className)}>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {mode === 'purchase' ? 'Suggested to buy' : 'Stock alerts'}
          </p>
          {mode === 'overview' && (
            <p className="text-[10px] text-muted-foreground truncate">Current shelf status</p>
          )}
        </div>
        {mode === 'overview' && total > 0 && (
          <Badge variant="secondary" className="tabular-nums">
            {total}
          </Badge>
        )}
      </div>

      {mode === 'overview' && total > 0 && (
        <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-3 lg:grid-cols-6">
          <CountCard label="Out of stock" count={data.counts.out} tone="muted" href="/stock-report?filter=out" />
          <CountCard label="Low stock" count={data.counts.low} tone="warn" href="/stock-report?filter=low" />
          {data.trackExpiry && (
            <>
              <CountCard
                label="Expired on shelf"
                count={data.counts.expired}
                tone="danger"
                href="/stock-report?filter=expired"
              />
              <CountCard
                label={`Expiring (${data.expiryWarnDays}d)`}
                count={data.counts.expiring}
                tone="warn"
                href="/stock-report?filter=expiring"
              />
              <CountCard
                label="Missing expiry"
                count={data.counts.missingExpiry}
                tone="danger"
                href="/stock-report?filter=missingExpiry"
              />
            </>
          )}
        </div>
      )}

      {mode === 'overview' && data.trackExpiry && (data.expiredRows.length > 0 || data.expiringRows.length > 0) && (
        <div className="grid gap-2 border-t p-2 md:grid-cols-2">
          {data.expiredRows.length > 0 && (
            <div className="min-w-0">
              <p className="mb-1 text-[10px] font-bold uppercase text-destructive">Expired on shelf</p>
              <ul className="space-y-0.5 text-xs">
                {data.expiredRows.slice(0, 5).map((r) => (
                  <li key={`${r.productId}-${r.batchNo}-${r.expiryDate}`} className="truncate">
                    {r.name}
                    {r.batchNo ? ` · ${r.batchNo}` : ''} · {r.expiryDate} · qty{' '}
                    {(Number(r.looseQty) || 0) > 0
                      ? formatLooseStockDisplay(
                          r.stock,
                          Number(r.looseQty) || 0,
                          Number(r.unitsPerPack) > 1 ? Number(r.unitsPerPack) : 2,
                          'Tab'
                        )
                      : r.stock}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.expiringRows.length > 0 && (
            <div className="min-w-0">
              <p className="mb-1 text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">
                Expiring soon (FEFO)
              </p>
              <ul className="space-y-0.5 text-xs">
                {data.expiringRows.slice(0, 5).map((r) => (
                  <li key={`${r.productId}-${r.batchNo}-${r.expiryDate}`} className="truncate">
                    {r.name}
                    {r.batchNo ? ` · ${r.batchNo}` : ''} · {r.expiryDate}
                    {r.daysUntilExpiry != null ? ` (${r.daysUntilExpiry}d)` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {mode === 'overview' && suggestions.length > 0 && (
        <div className="border-t px-3 py-2 flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            <Package className="inline h-3.5 w-3.5 mr-1 -mt-0.5" />
            {suggestions.length} item(s) need restock
          </p>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" asChild>
            <Link to="/purchases">Open Purchases</Link>
          </Button>
        </div>
      )}

      {mode === 'purchase' && suggestions.length > 0 && (
        <div className="max-h-44 overflow-auto p-1.5">
          {suggestions.map((s) => (
            <div
              key={s.productId}
              className="flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted/50"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium truncate">{s.name}</p>
                <p className="text-[10px] text-muted-foreground truncate">
                  Stock {stockLabel(s.stock, s.looseQty, s.unitsPerPack)} · reorder {s.reorderLevel}
                  {s.hasExpiringBatch ? ' · has expiring batch' : ''}
                </p>
              </div>
              <Badge variant="outline" className="shrink-0 text-[10px]">
                +{s.suggestQty}
              </Badge>
              {onAddSuggestion && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 shrink-0"
                  onClick={() => onAddSuggestion(s)}
                  title="Add to purchase"
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
