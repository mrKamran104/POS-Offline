import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useShopLocale } from '@/hooks/useShopLocale';
import { Percent, History } from 'lucide-react';
import type { Product } from '@/types/pos';

type Props = {
  product: Product | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onViewHistory?: () => void;
  canViewCostPrice?: boolean;
  canViewProfit?: boolean;
};

export function ProductMarginDialog({
  product,
  open,
  onOpenChange,
  onViewHistory,
  canViewCostPrice,
  canViewProfit,
}: Props) {
  const { formatAmount } = useShopLocale();

  const cost = Number(product?.costPrice) || 0;
  const retail = Number(product?.sellingPrice) || 0;
  const marginAmt = retail - cost;
  const marginPct = retail > 0 ? Math.round((marginAmt / retail) * 1000) / 10 : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Percent className="h-4 w-4" />
            Product margin
          </DialogTitle>
          <DialogDescription>{product?.name || 'Item'} — cost vs retail</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <p className="text-[10px] uppercase text-muted-foreground">Trade / cost</p>
            <p className="font-semibold tabular-nums">
              {canViewCostPrice ? formatAmount(cost) : '—'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase text-muted-foreground">Retail / MRP</p>
            <p className="font-semibold tabular-nums">{formatAmount(retail)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase text-muted-foreground">Margin amount</p>
            <p className="font-semibold tabular-nums">
              {canViewProfit && canViewCostPrice ? formatAmount(marginAmt) : '—'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase text-muted-foreground">Margin %</p>
            <p className="font-bold tabular-nums text-primary">
              {canViewProfit && canViewCostPrice ? `${marginPct}%` : '—'}
            </p>
          </div>
        </div>
        {onViewHistory && (
          <Button type="button" variant="outline" size="sm" className="w-full h-8" onClick={onViewHistory}>
            <History className="h-3.5 w-3.5 mr-1" />
            View sale history
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
