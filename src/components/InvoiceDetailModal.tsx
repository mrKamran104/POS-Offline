import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Invoice, InvoiceSettings } from '@/types/pos';
import { Printer, X, Package, Calendar, User, Receipt, FileText, UserRound } from 'lucide-react';
import { printA4Invoice, printThermalReceipt } from '@/lib/print';
import { formatPaymentSplitLabel } from '@/lib/paymentSplit';
import { useShopLocale } from '@/hooks/useShopLocale';
import { discountLabel, discountPercentOfSubtotal } from '@/lib/discount';
import { useToast } from '@/hooks/use-toast';
import { BatchDetailLines } from '@/components/stock/BatchDetailLines';

interface InvoiceDetailModalProps {
  invoice: Invoice | null;
  settings: InvoiceSettings;
  logoUrl?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function InvoiceDetailModal({
  invoice,
  settings,
  logoUrl,
  open,
  onOpenChange,
}: InvoiceDetailModalProps) {
  const { formatMoney, formatDate, showBatchExpiry, discountMode } = useShopLocale();
  const { toast } = useToast();

  if (!invoice) return null;

  const runPrint = async (kind: 'a4' | 'thermal') => {
    const ok =
      kind === 'a4'
        ? printA4Invoice(invoice, settings, logoUrl)
        : await printThermalReceipt(invoice, settings, logoUrl);
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="w-4 h-4" />
            Invoice Details
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-md border border-border/70 bg-muted/30 px-3 py-2.5">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Receipt className="w-3.5 h-3.5" />
                Invoice Number
              </div>
              <p className="font-semibold text-sm">{invoice.invoiceNumber}</p>
            </div>
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <User className="w-3.5 h-3.5" />
                Customer
              </div>
              <p className="font-semibold text-sm">{invoice.customerName}</p>
            </div>
            {invoice.salesman?.trim() && (
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <UserRound className="w-3.5 h-3.5" />
                  Salesman
                </div>
                <p className="font-semibold text-sm">{invoice.salesman.trim()}</p>
              </div>
            )}
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                Payment
              </div>
              <p className="text-sm font-medium">{formatPaymentSplitLabel(invoice, formatMoney)}</p>
            </div>
            <div className="space-y-0.5 sm:col-span-2">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Calendar className="w-3.5 h-3.5" />
                Date & Time
              </div>
              <p className="text-sm font-medium">{formatDate(invoice.createdAt, 'long')}</p>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-1.5 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5" />
              Items ({invoice.items.length})
            </h3>
            <div className="rounded-md border overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Item
                    </th>
                    <th className="text-center px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Qty
                    </th>
                    <th className="text-right px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Price
                    </th>
                    <th className="text-right px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map((item, index) => (
                    <tr key={index} className="border-t border-border/80">
                      <td className="px-3 py-1.5">
                        <div>{item.productName}</div>
                        {showBatchExpiry && item.batchAllocations?.length ? (
                          <BatchDetailLines
                            allocations={item.batchAllocations}
                            formatDate={formatDate}
                            className="mt-0.5"
                          />
                        ) : null}
                      </td>
                      <td className="px-3 py-1.5 text-center tabular-nums">{item.quantity}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatMoney(item.sellingPrice)}</td>
                      <td className="px-3 py-1.5 text-right font-medium tabular-nums">
                        {formatMoney(item.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end">
            <div className="w-56 space-y-1 text-sm">
              <div className="flex justify-between py-1 border-b border-border/70">
                <span className="text-muted-foreground text-xs">Subtotal</span>
                <span className="font-medium tabular-nums">{formatMoney(invoice.subtotal)}</span>
              </div>
              {invoice.discount > 0 && (
                <div className="flex justify-between py-1 border-b border-border/70">
                  <span className="text-muted-foreground text-xs">
                    {discountLabel(
                      discountMode,
                      discountPercentOfSubtotal(invoice.discount, invoice.subtotal)
                    )}
                  </span>
                  <Badge variant="destructive" className="font-medium">
                    -{formatMoney(invoice.discount)}
                  </Badge>
                </div>
              )}
              {(Number(invoice.tax) || 0) > 0 && (
                <div className="flex justify-between py-1 border-b border-border/70">
                  <span className="text-muted-foreground text-xs">Tax / VAT</span>
                  <span className="font-medium tabular-nums">{formatMoney(invoice.tax || 0)}</span>
                </div>
              )}
              <div className="flex justify-between py-2 text-base font-bold border-t">
                <span>Total</span>
                <span className="text-primary tabular-nums">{formatMoney(invoice.total)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border/70">
            <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              <X className="w-3.5 h-3.5" />
              Close
            </Button>
            <Button size="sm" variant="secondary" onClick={() => runPrint('a4')}>
              <FileText className="w-3.5 h-3.5" />
              Print A4
            </Button>
            <Button size="sm" onClick={() => runPrint('thermal')}>
              <Printer className="w-3.5 h-3.5" />
              Print receipt
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
