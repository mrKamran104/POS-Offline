import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { countInventoryAlerts } from '@/lib/expiry';
import { cn } from '@/lib/utils';
import type { Product } from '@/types/pos';

type Props = {
  products: Product[];
  lowStockThreshold: number;
  expiryWarnDays: number;
  /** When false, hide expiry/expiring counts (general retail without batch tracking). */
  trackExpiry?: boolean;
  /** Shop calendar YYYY-MM-DD for expiry buckets. */
  shopTodayKey?: string;
  className?: string;
};

/** Compact title-bar control — no full-width strip. */
export function InventoryAlertMenu({
  products,
  lowStockThreshold,
  expiryWarnDays,
  trackExpiry = true,
  shopTodayKey,
  className,
}: Props) {
  const navigate = useNavigate();
  const counts = useMemo(
    () =>
      countInventoryAlerts(products, {
        lowStockThreshold,
        expiryWarnDays,
        trackExpiry,
        today: shopTodayKey,
      }),
    [products, lowStockThreshold, expiryWarnDays, trackExpiry, shopTodayKey]
  );

  const total = counts.low + counts.expired + counts.expiring;
  if (total === 0) return null;

  const go = (filter: string) => {
    if (filter === 'expiring') {
      navigate(`/stock-report?filter=expiring&expiryDays=${expiryWarnDays}`);
      return;
    }
    navigate(`/stock-report?filter=${encodeURIComponent(filter)}`);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={cn(
            'h-8 gap-1 border-amber-500/40 bg-amber-500/10 px-2 text-amber-900 hover:bg-amber-500/15 dark:text-amber-200',
            className
          )}
          title="Stock alerts"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <Badge
            variant="secondary"
            className="h-4 min-w-4 justify-center px-1 text-[10px] font-bold tabular-nums"
          >
            {total}
          </Badge>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-1.5">
        <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          Stock alerts
        </p>
        {counts.low > 0 && (
          <Button
            type="button"
            variant="ghost"
            className="h-8 w-full justify-between px-2 text-xs font-medium"
            onClick={() => go('low')}
          >
            Low stock
            <span className="tabular-nums text-muted-foreground">{counts.low}</span>
          </Button>
        )}
        {counts.expired > 0 && (
          <Button
            type="button"
            variant="ghost"
            className="h-8 w-full justify-between px-2 text-xs font-medium text-destructive"
            onClick={() => go('expired')}
          >
            Expired
            <span className="tabular-nums">{counts.expired}</span>
          </Button>
        )}
        {counts.expiring > 0 && (
          <Button
            type="button"
            variant="ghost"
            className="h-8 w-full justify-between px-2 text-xs font-medium"
            onClick={() => go('expiring')}
          >
            Expiring soon
            <span className="tabular-nums text-muted-foreground">{counts.expiring}</span>
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
