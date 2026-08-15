import type { ReactNode } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatSaleQtyLabel } from '@/lib/looseStock';
import { lineGrossAmount, lineNetAmount, resolveLineDiscount } from '@/lib/discount';
import { cn } from '@/lib/utils';

export type BillDetailLine = {
  productId?: string;
  productName: string;
  lineId?: string;
  quantity: number;
  sellingPrice: number;
  total: number;
  discount?: number;
  discountPercent?: number;
  saleUnit?: 'strip' | 'loose';
  unitsPerPack?: number;
};

type Props = {
  items: BillDetailLine[];
  subtotal: number;
  discount: number;
  total: number;
  tax?: number;
  taxLabel?: string;
  received?: number;
  change?: number;
  remarks?: string;
  formatAmount: (n: number) => string;
  totalLabel?: string;
  totalClassName?: string;
  renderItemExtra?: (item: BillDetailLine, idx: number) => ReactNode;
};

function lineDiscPct(item: BillDetailLine): number {
  const lineGross = lineGrossAmount(item);
  const lineDisc = resolveLineDiscount(lineGross, {
    discountPercent: item.discountPercent,
    discount: item.discount,
  }).discount;
  if (Number(item.discountPercent) > 0) return Number(item.discountPercent);
  if (lineGross > 0 && lineDisc > 0.001) {
    return Math.round((lineDisc / lineGross) * 10000) / 100;
  }
  return 0;
}

export function BillDetailLines({
  items,
  subtotal,
  discount,
  total,
  tax = 0,
  taxLabel = 'VAT',
  received,
  change,
  remarks,
  formatAmount,
  totalLabel = 'Grand Total',
  totalClassName,
  renderItemExtra,
}: Props) {
  const taxAmt = Math.max(0, Number(tax) || 0);

  return (
    <>
      <div className="app-h-scroll min-h-0 flex-1">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="h-8 w-8 text-xs">#</TableHead>
              <TableHead className="h-8 text-xs">Item</TableHead>
              <TableHead className="h-8 w-14 text-center text-xs">Qty</TableHead>
              <TableHead className="h-8 w-[5.5rem] text-right text-xs">Rate</TableHead>
              <TableHead className="h-8 w-[5.5rem] text-right text-xs">Disc%</TableHead>
              <TableHead className="h-8 w-[5.5rem] text-right text-xs">DiscAmnt</TableHead>
              <TableHead className="h-8 w-[5.5rem] text-right text-xs">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item, idx) => {
              const lineGross = lineGrossAmount(item);
              const resolved = resolveLineDiscount(lineGross, {
                discountPercent: item.discountPercent,
                discount: item.discount,
              });
              const lineDisc = resolved.discount;
              const discPct = lineDiscPct(item);
              const lineTotal = lineNetAmount(item);
              return (
                <TableRow key={`${item.lineId || item.productId || 'line'}-${idx}`} className="text-sm">
                  <TableCell className="py-1 text-xs text-muted-foreground">{idx + 1}</TableCell>
                  <TableCell className="py-1 font-medium">
                    <p>{item.productName}</p>
                    {renderItemExtra?.(item, idx)}
                  </TableCell>
                  <TableCell className="py-1 text-center tabular-nums">
                    {item.saleUnit && item.unitsPerPack
                      ? formatSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack)
                      : item.quantity}
                  </TableCell>
                  <TableCell className="py-1 text-right tabular-nums whitespace-nowrap">
                    {formatAmount(item.sellingPrice)}
                  </TableCell>
                  <TableCell className="py-1 text-right tabular-nums text-xs whitespace-nowrap">
                    {discPct > 0 ? `${discPct.toFixed(2)}%` : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-1 text-right tabular-nums text-xs whitespace-nowrap">
                    {lineDisc > 0 ? formatAmount(lineDisc) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-1 text-right font-semibold tabular-nums whitespace-nowrap">
                    {formatAmount(lineTotal)}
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
            <span className="text-muted-foreground">Discount:</span>
            <span className="tabular-nums font-medium text-destructive">
              −{formatAmount(discount)}
            </span>
          </div>
        )}
        {taxAmt > 0 && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">{taxLabel}:</span>
            <span className="tabular-nums font-medium">{formatAmount(taxAmt)}</span>
          </div>
        )}
        <div className="flex justify-between gap-3 border-t pt-1.5">
          <span className="font-semibold">{totalLabel}:</span>
          <span className={cn('tabular-nums font-bold text-primary', totalClassName)}>
            {formatAmount(total)}
          </span>
        </div>
        {(received != null && received > 0) || (change != null && change > 0.001) ? (
          <div className="flex justify-between gap-3 text-muted-foreground">
            <span>
              {received != null && received > 0 ? `Received: ${formatAmount(received)}` : null}
              {received != null && received > 0 && change != null && change > 0.001 ? ' · ' : null}
              {change != null && change > 0.001 ? `Change: ${formatAmount(change)}` : null}
            </span>
          </div>
        ) : null}
        {remarks?.trim() ? (
          <div className="text-muted-foreground">
            <span className="font-medium text-foreground">Remarks:</span>{' '}
            {remarks.trim()}
          </div>
        ) : null}
      </div>
    </>
  );
}
