import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { ProductBatch } from '@/types/pos';
import { cn } from '@/lib/utils';
import { isExpiredProduct } from '@/lib/expiry';
import { formatLooseStockDisplay, resolvePackQty } from '@/lib/looseStock';
import type { Product } from '@/types/pos';

type Props = {
  open: boolean;
  productName: string;
  /** Used to format strip + loose qty when pack size is known. */
  product?: Pick<Product, 'unit' | 'packSize' | 'unitsPerPack'> | null;
  batches: ProductBatch[];
  formatDate: (value: string, mode?: 'short' | 'long' | 'datetime' | 'date') => string;
  /** Shop calendar YYYY-MM-DD for expiry vs browser TZ. */
  shopTodayKey?: string;
  managerPinConfigured?: boolean;
  onPick: (batch: ProductBatch) => void;
  onCancel: () => void;
};

export function BatchPickDialog({
  open,
  productName,
  product,
  batches,
  formatDate,
  shopTodayKey,
  managerPinConfigured,
  onPick,
  onCancel,
}: Props) {
  const pack = product ? resolvePackQty(product) : null;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Select batch</DialogTitle>
          <DialogDescription>
            {productName} — pick batch for this sale line
            {managerPinConfigured ? (
              <span className="block mt-1 text-[11px]">
                Expired or non-FEFO batches require manager override (PIN at checkout / Override).
              </span>
            ) : (
              <span className="block mt-1 text-[11px] text-destructive">
                Expired batches cannot be sold. Non-FEFO picks need a manager PIN.
              </span>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-64 overflow-auto space-y-1.5">
          {batches.map((batch) => {
            const expired = isExpiredProduct(batch.expiryDate, shopTodayKey);
            const qtyLabel =
              pack && pack > 1
                ? formatLooseStockDisplay(
                    Number(batch.quantity) || 0,
                    Number(batch.looseQty) || 0,
                    pack,
                    'Pcs'
                  )
                : `Qty ${batch.quantity}`;
            return (
              <div
                key={batch.id}
                className={cn(
                  'flex items-center gap-2 rounded-md border px-3 py-2',
                  expired && 'border-destructive/40 bg-destructive/5'
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-xs truncate">{batch.batchNo || '—'}</p>
                  <p className={cn('text-[11px] tabular-nums', expired && 'text-destructive')}>
                    Exp{' '}
                    {batch.expiryDate
                      ? formatDate(String(batch.expiryDate).slice(0, 10), 'date')
                      : 'missing'}
                    {expired ? ' · Expired' : ''}
                  </p>
                </div>
                <Badge variant="secondary" className="shrink-0 tabular-nums">
                  {qtyLabel}
                </Badge>
                {expired ? (
                  managerPinConfigured ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="shrink-0 h-7 text-[11px] border-destructive/40"
                      onClick={() => onPick(batch)}
                    >
                      Override
                    </Button>
                  ) : (
                    <Badge variant="destructive" className="shrink-0 text-[10px]">
                      Blocked
                    </Badge>
                  )
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 h-7 text-[11px]"
                    onClick={() => onPick(batch)}
                  >
                    Select
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
