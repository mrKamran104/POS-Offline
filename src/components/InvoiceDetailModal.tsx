import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Invoice, InvoiceSettings } from '@/types/pos';
import { format } from 'date-fns';
import { Printer, X, Package, Calendar, User, Receipt, FileText } from 'lucide-react';
import { printA4Invoice, printThermalReceipt } from '@/lib/print';
import { mergePrintTemplate } from '@/lib/print/types';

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
  if (!invoice) return null;

  const sym = mergePrintTemplate(settings.templateConfig).currencySymbol;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="w-5 h-5" />
            Invoice Details
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-accent/30 rounded-lg">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Receipt className="w-4 h-4" />
                Invoice Number
              </div>
              <p className="font-semibold text-lg">{invoice.invoiceNumber}</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <User className="w-4 h-4" />
                Customer
              </div>
              <p className="font-semibold">{invoice.customerName}</p>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Calendar className="w-4 h-4" />
                Date & Time
              </div>
              <p className="font-medium">
                {format(new Date(invoice.createdAt), 'PPP')} at {format(new Date(invoice.createdAt), 'p')}
              </p>
            </div>
          </div>

          <div>
            <h3 className="font-semibold mb-3 flex items-center gap-2">
              <Package className="w-4 h-4" />
              Items ({invoice.items.length})
            </h3>
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left p-3 text-sm font-medium">Item</th>
                    <th className="text-center p-3 text-sm font-medium">Qty</th>
                    <th className="text-right p-3 text-sm font-medium">Price</th>
                    <th className="text-right p-3 text-sm font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map((item, index) => (
                    <tr key={index} className="border-t">
                      <td className="p-3">{item.productName}</td>
                      <td className="p-3 text-center">{item.quantity}</td>
                      <td className="p-3 text-right">{sym} {item.sellingPrice.toFixed(2)}</td>
                      <td className="p-3 text-right font-medium">{sym} {item.total.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end">
            <div className="w-64 space-y-2">
              <div className="flex justify-between py-2 border-b">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-medium">{sym} {invoice.subtotal.toFixed(2)}</span>
              </div>
              {invoice.discount > 0 && (
                <div className="flex justify-between py-2 border-b">
                  <span className="text-muted-foreground">Discount</span>
                  <Badge variant="destructive" className="font-medium">
                    -{sym} {invoice.discount.toFixed(2)}
                  </Badge>
                </div>
              )}
              <div className="flex justify-between py-3 text-lg font-bold border-t-2">
                <span>Total</span>
                <span className="text-primary">{sym} {invoice.total.toFixed(2)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-3 pt-4 border-t">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              <X className="w-4 h-4 mr-2" />
              Close
            </Button>
            <Button variant="secondary" onClick={() => printA4Invoice(invoice, settings, logoUrl)}>
              <FileText className="w-4 h-4 mr-2" />
              Print A4
            </Button>
            <Button onClick={() => printThermalReceipt(invoice, settings)}>
              <Printer className="w-4 h-4 mr-2" />
              Print receipt
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
