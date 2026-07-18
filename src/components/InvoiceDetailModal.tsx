import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Invoice, InvoiceSettings } from '@/types/pos';
import { Printer, X, Package, Calendar, User, Receipt, FileText } from 'lucide-react';
import { printA4Invoice, printThermalReceipt } from '@/lib/print';
import { useShopLocale } from '@/hooks/useShopLocale';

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
  const { formatMoney, formatDate } = useShopLocale();

  if (!invoice) return null;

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
              <p className="font-medium">{formatDate(invoice.createdAt, 'long')}</p>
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
                      <td className="p-3 text-right">{formatMoney(item.sellingPrice)}</td>
                      <td className="p-3 text-right font-medium">{formatMoney(item.total)}</td>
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
                <span className="font-medium">{formatMoney(invoice.subtotal)}</span>
              </div>
              {invoice.discount > 0 && (
                <div className="flex justify-between py-2 border-b">
                  <span className="text-muted-foreground">Discount</span>
                  <Badge variant="destructive" className="font-medium">
                    -{formatMoney(invoice.discount)}
                  </Badge>
                </div>
              )}
              <div className="flex justify-between py-3 text-lg font-bold border-t-2">
                <span>Total</span>
                <span className="text-primary">{formatMoney(invoice.total)}</span>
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
            <Button onClick={() => printThermalReceipt(invoice, settings, logoUrl)}>
              <Printer className="w-4 h-4 mr-2" />
              Print receipt
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
