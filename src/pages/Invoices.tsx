import { useState, useMemo } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { printThermalReceipt, printA4Invoice } from '@/lib/print';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, Eye, Printer, Trash2, FileText, TriangleAlert as AlertTriangle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { Invoice } from '@/types/pos';
export default function Invoices() {
  const { invoices, products, deleteInvoice, refreshData } = usePOS();
  const { can, canViewProfit } = usePermissions();
  const { settings, logoUrl } = usePrintAssets();
  const { formatMoney, formatDate } = useShopLocale();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredInvoices = useMemo(() => {
    return invoices.filter(invoice =>
      invoice.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      invoice.customerName.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [invoices, searchTerm]);

  const handlePrintReceipt = (invoice: Invoice) => {
    printThermalReceipt(invoice, settings, logoUrl);
  };

  const handlePrintA4 = (invoice: Invoice) => {
    printA4Invoice(invoice, settings, logoUrl);
  };

  const handleDelete = async () => {
    if (!deleteDialog) return;

    setDeleting(true);

    try {
      await deleteInvoice(deleteDialog.id);
      await refreshData();
      toast({ title: 'Invoice deleted and stock restored' });
      setDeleteDialog(null);
      setViewingInvoice(null);
    } catch (error) {
      toast({ title: 'Failed to delete invoice', variant: 'destructive' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <PageShell>
      <div className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold text-foreground">Invoices</h1>
        <p className="text-muted-foreground mt-1">View and manage all invoices</p>
      </div>

      {/* Search */}
      <Card className="mb-6">
        <CardContent className="pt-6">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
            <Input
              placeholder="Search by invoice number or customer..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
          </div>
        </CardContent>
      </Card>

      {/* Invoice List */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5" />
            Invoice List
            <Badge variant="secondary" className="ml-2">{filteredInvoices.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {filteredInvoices.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <FileText className="w-12 h-12 mb-2 opacity-50" />
              <p>No invoices found</p>
              <p className="text-sm">Create invoices from the POS page</p>
            </div>
          ) : (
            <ScrollArea className="h-[calc(100vh-380px)]">
              <div className="space-y-2">
                {filteredInvoices.map((invoice) => (
                  <div
                    key={invoice.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-4 border rounded-lg hover:bg-accent/50 transition-colors gap-4"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-semibold">{invoice.invoiceNumber}</span>
                        <span className="text-muted-foreground">•</span>
                        <span className="text-muted-foreground truncate">{invoice.customerName}</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <span>{formatDate(invoice.createdAt, 'datetime')}</span>
                        <span>•</span>
                        <span>{invoice.items.length} item(s)</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="font-bold text-lg">{formatMoney(invoice.total)}</p>
                        {invoice.discount > 0 && (
                          <p className="text-xs text-muted-foreground">
                            Discount: {formatMoney(invoice.discount)}
                          </p>
                        )}
                      </div>
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setViewingInvoice(invoice)}>
                          <Eye className="w-4 h-4" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => handlePrintReceipt(invoice)} title="Thermal receipt">
                          <Printer className="w-4 h-4" />
                        </Button>
                        {can('invoices.delete') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDeleteDialog(invoice)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          )}
        </CardContent>
      </Card>

      {/* View Invoice Dialog */}
      <Dialog open={!!viewingInvoice} onOpenChange={() => setViewingInvoice(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Invoice {viewingInvoice?.invoiceNumber}</DialogTitle>
          </DialogHeader>
          {viewingInvoice && (
            <ScrollArea className="flex-1 pr-4">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-muted-foreground">Customer</p>
                    <p className="font-medium">{viewingInvoice.customerName}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Date</p>
                    <p className="font-medium">{formatDate(viewingInvoice.createdAt, 'long')}</p>
                  </div>
                </div>

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {viewingInvoice.items.map((item) => (
                      <TableRow key={item.productId}>
                        <TableCell>{item.productName}</TableCell>
                        <TableCell className="text-right">{item.quantity}</TableCell>
                        <TableCell className="text-right">{formatMoney(item.sellingPrice)}</TableCell>
                        <TableCell className="text-right">{formatMoney(item.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <div className="border-t pt-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span>{formatMoney(viewingInvoice.subtotal)}</span>
                  </div>
                  {viewingInvoice.discount > 0 && (
                    <div className="flex justify-between text-destructive">
                      <span>Discount</span>
                      <span>-{formatMoney(viewingInvoice.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-lg pt-2 border-t">
                    <span>Total</span>
                    <span>{formatMoney(viewingInvoice.total)}</span>
                  </div>
                  {canViewProfit && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Profit</span>
                      <span className="text-green-600">{formatMoney(viewingInvoice.profit)}</span>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-4">
                  <Button variant="outline" onClick={() => handlePrintReceipt(viewingInvoice)}>
                    <Printer className="w-4 h-4 mr-2" />
                    Receipt
                  </Button>
                  <Button variant="secondary" onClick={() => handlePrintA4(viewingInvoice)}>
                    A4
                  </Button>
                  {can('invoices.delete') && (
                    <Button
                      variant="destructive"
                      onClick={() => {
                        setDeleteDialog(viewingInvoice);
                      }}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      Delete Invoice
                    </Button>
                  )}
                </div>
              </div>
            </ScrollArea>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteDialog} onOpenChange={() => setDeleteDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-5 h-5" />
              Delete Invoice
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete invoice <strong>{deleteDialog?.invoiceNumber}</strong>?
              This action cannot be undone. Stock will be restored for all items in this invoice.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialog(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? 'Deleting...' : 'Delete Invoice'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
