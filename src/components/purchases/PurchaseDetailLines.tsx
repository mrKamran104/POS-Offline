import type { PurchaseItem } from '@/types/pos';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { ShopDateStyle } from '@/lib/shopLocale';
import { cn } from '@/lib/utils';
import { formatLooseStockDisplay } from '@/lib/looseStock';

export function purchaseLineQtyLabel(
  item: Pick<PurchaseItem, 'quantity' | 'receivedQty' | 'looseQty' | 'unitsPerPack'>
): string {
  const packs = Number(item.receivedQty ?? item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  const pack = Number(item.unitsPerPack) || 0;
  if (pack > 1) return formatLooseStockDisplay(packs, loose, pack, 'Pcs');
  if (loose > 0) return String(packs + loose);
  return String(packs);
}

/** Preview / detail tax cell — `37.50 (5%)` or empty. */
export function purchaseLineTaxLabel(
  item: Pick<PurchaseItem, 'tax' | 'taxRatePercent' | 'taxInclusive'>,
  formatAmount: (n: number) => string
): string {
  const tax = Number(item.tax) || 0;
  const pct = Number(item.taxRatePercent) || 0;
  if (tax > 0 && pct > 0) {
    return `${formatAmount(tax)} (${pct}%${item.taxInclusive ? ' incl.' : ''})`;
  }
  if (tax > 0) return formatAmount(tax);
  if (pct > 0) return `${pct}%`;
  return '';
}

type Props = {
  items: PurchaseItem[];
  subtotal: number;
  discount: number;
  tax?: number;
  total: number;
  paid?: number;
  balance?: number;
  notes?: string;
  discountLabelText?: string;
  formatAmount: (n: number) => string;
  formatDate: (date: Date | string, style?: ShopDateStyle) => string;
  showBatchExpiry?: boolean;
  totalLabel?: string;
  totalClassName?: string;
};

function itemMeta(
  item: PurchaseItem,
  formatDate: Props['formatDate'],
  showBatchExpiry: boolean
): string | null {
  const bits: string[] = [];
  if (item.sku?.trim()) bits.push(item.sku.trim());
  if (item.batchNo?.trim()) bits.push(`Batch ${item.batchNo.trim()}`);
  if (showBatchExpiry && item.expiryDate) {
    bits.push(`Exp ${formatDate(item.expiryDate, 'short')}`);
  }
  return bits.length ? bits.join(' · ') : null;
}

export function PurchaseDetailLines({
  items,
  subtotal,
  discount,
  tax = 0,
  total,
  paid,
  balance,
  notes,
  discountLabelText = 'Discount',
  formatAmount,
  formatDate,
  showBatchExpiry = false,
  totalLabel = 'Grand Total',
  totalClassName,
}: Props) {
  const taxAmt = Math.max(0, Number(tax) || 0);
  const paidAmt = Math.max(0, Number(paid) || 0);
  const balanceAmt = Math.max(0, Number(balance) || 0);

  return (
    <>
      <div className="app-h-scroll min-h-0 flex-1">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="h-8 w-8 text-xs">#</TableHead>
              <TableHead className="h-8 text-xs">Item</TableHead>
              <TableHead className="h-8 w-[5.5rem] text-center text-xs">Qty</TableHead>
              <TableHead className="h-8 w-[5.25rem] text-right text-xs">Trade</TableHead>
              <TableHead className="h-8 w-[6.5rem] text-right text-xs">Tax</TableHead>
              <TableHead className="h-8 w-[5.25rem] text-right text-xs">Amt</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item, idx) => {
              const extra = itemMeta(item, formatDate, showBatchExpiry);
              const taxLabel = purchaseLineTaxLabel(item, formatAmount);
              return (
                <TableRow key={`${item.productId}-${idx}`} className="text-sm">
                  <TableCell className="py-1.5 text-xs text-muted-foreground">{idx + 1}</TableCell>
                  <TableCell className="py-1.5 font-medium">
                    <p>{item.productName}</p>
                    {extra ? (
                      <p className="text-[10px] font-normal text-muted-foreground">{extra}</p>
                    ) : null}
                  </TableCell>
                  <TableCell className="py-1.5 text-center tabular-nums text-xs whitespace-nowrap">
                    {purchaseLineQtyLabel(item)}
                  </TableCell>
                  <TableCell className="py-1.5 text-right tabular-nums whitespace-nowrap">
                    {formatAmount(item.tradePrice)}
                  </TableCell>
                  <TableCell className="py-1.5 text-right tabular-nums text-xs whitespace-nowrap">
                    {taxLabel || <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className="py-1.5 text-right font-semibold tabular-nums whitespace-nowrap">
                    {formatAmount(item.total)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="shrink-0 space-y-1 border-t bg-muted/40 px-3 py-2.5 text-sm">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Sub Total:</span>
          <span className="tabular-nums font-medium">{formatAmount(subtotal)}</span>
        </div>
        {discount > 0.001 && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">{discountLabelText}:</span>
            <span className="tabular-nums font-medium text-destructive">
              −{formatAmount(discount)}
            </span>
          </div>
        )}
        {taxAmt > 0 && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">GST / tax:</span>
            <span className="tabular-nums font-medium">{formatAmount(taxAmt)}</span>
          </div>
        )}
        <div className="flex justify-between gap-3 border-t pt-1.5">
          <span className="font-semibold">{totalLabel}:</span>
          <span className={cn('tabular-nums font-bold text-primary', totalClassName)}>
            {formatAmount(total)}
          </span>
        </div>
        {paid != null && (
          <div className="flex justify-between gap-3 text-muted-foreground">
            <span>Paid:</span>
            <span className="tabular-nums">{formatAmount(paidAmt)}</span>
          </div>
        )}
        {balance != null && (
          <div className="flex justify-between gap-3">
            <span className={cn(balanceAmt > 0.001 ? 'text-destructive' : 'text-muted-foreground')}>
              Balance:
            </span>
            <span
              className={cn(
                'tabular-nums font-medium',
                balanceAmt > 0.001 ? 'text-destructive' : 'text-muted-foreground'
              )}
            >
              {formatAmount(balanceAmt)}
            </span>
          </div>
        )}
        {notes?.trim() ? (
          <div className="text-muted-foreground">
            <span className="font-medium text-foreground">Notes:</span> {notes.trim()}
          </div>
        ) : null}
      </div>
    </>
  );
}
