import { useState, useRef } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Search, Eye, Printer, Undo2, Trash2, Edit } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { Invoice, InvoiceItem } from '@/types/pos';
import { format } from 'date-fns';

export default function Invoices() {
  const { invoices, products, updateInvoice, deleteInvoice, refreshData } = usePOS();
  const { isAdmin } = useAuth();
  const { toast } = useToast();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [returnDialog, setReturnDialog] = useState<{ invoice: Invoice; item: InvoiceItem } | null>(null);
  const [returnQuantity, setReturnQuantity] = useState(1);
  const invoiceRef = useRef<HTMLDivElement>(null);

  const filteredInvoices = invoices.filter(invoice => {
    const matchesSearch = 
      invoice.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      invoice.customerName.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'all' || invoice.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const handlePrint = (invoice: Invoice) => {
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
        <head>
          <title>Invoice ${invoice.invoiceNumber}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 40px; max-width: 800px; margin: 0 auto; }
            .header { text-align: center; margin-bottom: 30px; }
            .header h1 { margin: 0; font-size: 24px; }
            .info { display: flex; justify-content: space-between; margin-bottom: 20px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
            th, td { padding: 10px; text-align: left; border-bottom: 1px solid #ddd; }
            th { background-color: #f5f5f5; }
            .totals { text-align: right; }
            .totals p { margin: 5px 0; }
            .total-row { font-size: 18px; font-weight: bold; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>POS System</h1>
            <p>Invoice ${invoice.invoiceNumber}</p>
          </div>
          <div class="info">
            <div>
              <p><strong>Customer:</strong> ${invoice.customerName}</p>
              <p><strong>Status:</strong> ${invoice.status}</p>
            </div>
            <div>
              <p><strong>Date:</strong> ${format(new Date(invoice.createdAt), 'PPpp')}</p>
              <p><strong>Payment:</strong> ${invoice.paymentMethod}</p>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Qty</th>
                <th>Price</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              ${invoice.items.map(item => `
                <tr>
                  <td>${item.productName}</td>
                  <td>${item.quantity}</td>
                  <td>$${item.sellingPrice.toFixed(2)}</td>
                  <td>$${item.total.toFixed(2)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <div class="totals">
            <p>Subtotal: $${invoice.subtotal.toFixed(2)}</p>
            <p>Tax (10%): $${invoice.tax.toFixed(2)}</p>
            ${invoice.discount > 0 ? `<p>Discount: -$${invoice.discount.toFixed(2)}</p>` : ''}
            <p class="total-row">Total: $${invoice.total.toFixed(2)}</p>
          </div>
        </body>
        </html>
      `);
      printWindow.document.close();
      printWindow.print();
    }
  };

  const handleReturn = async () => {
    if (!returnDialog) return;
    
    const { invoice, item } = returnDialog;
    
    if (returnQuantity > item.quantity || returnQuantity < 1) {
      toast({ title: 'Invalid return quantity', variant: 'destructive' });
      return;
    }

    const updatedItems = invoice.items.map(i => {
      if (i.productId === item.productId) {
        const newQty = i.quantity - returnQuantity;
        return newQty > 0 
          ? { ...i, quantity: newQty, total: newQty * i.sellingPrice }
          : null;
      }
      return i;
    }).filter(Boolean) as InvoiceItem[];

    const subtotal = updatedItems.reduce((sum, i) => sum + i.total, 0);
    const tax = subtotal * 0.1;
    const total = subtotal + tax - invoice.discount;
    const totalCost = updatedItems.reduce((sum, i) => sum + (i.costPrice * i.quantity), 0);
    const profit = total - totalCost;

    // Restore stock for returned items
    const product = products.find(p => p.id === item.productId);
    if (product) {
      const { supabase } = await import('@/integrations/supabase/client');
      await supabase
        .from('products')
        .update({ stock: product.stock + returnQuantity })
        .eq('id', item.productId);
    }

    if (updatedItems.length === 0) {
      await deleteInvoice(invoice.id);
      toast({ title: 'Invoice deleted - all items returned' });
    } else {
      await updateInvoice(invoice.id, {
        items: updatedItems,
        subtotal,
        tax,
        total,
        profit,
        status: 'partial-return',
      });
      toast({ title: `${returnQuantity} item(s) returned successfully` });
    }

    await refreshData();
    setReturnDialog(null);
    setReturnQuantity(1);
    setViewingInvoice(null);
  };

  const handleDelete = async (id: string) => {
    const invoice = invoices.find(i => i.id === id);
    if (!invoice) return;

    // Restore stock for all items
    const { supabase } = await import('@/integrations/supabase/client');
    for (const item of invoice.items) {
      const product = products.find(p => p.id === item.productId);
      if (product) {
        await supabase
          .from('products')
          .update({ stock: product.stock + item.quantity })
          .eq('id', item.productId);
      }
    }

    await deleteInvoice(id);
    await refreshData();
    toast({ title: 'Invoice deleted and stock restored' });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid': return 'bg-green-500/10 text-green-500 border-green-500/20';
      case 'pending': return 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20';
      case 'partial-return': return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
      case 'refunded': return 'bg-red-500/10 text-red-500 border-red-500/20';
      default: return 'bg-muted text-muted-foreground';
    }
  };

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Invoices</h1>
        <p className="text-muted-foreground mt-1">Manage sales and returns</p>
      </div>

      <Card className="mb-6">
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
              <Input
                placeholder="Search by invoice number or customer..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="partial-return">Partial Return</SelectItem>
                <SelectItem value="refunded">Refunded</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Invoice List ({filteredInvoices.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {filteredInvoices.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              No invoices found. Create your first invoice from the POS page.
            </p>
          ) : (
            <div className="space-y-2">
              {filteredInvoices.map((invoice) => (
                <div
                  key={invoice.id}
                  className="flex items-center justify-between p-4 border border-border rounded-lg hover:bg-accent/50 transition-colors"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-3">
                      <div>
                        <p className="font-medium">{invoice.invoiceNumber}</p>
                        <p className="text-sm text-muted-foreground">{invoice.customerName}</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <Badge variant="outline" className={getStatusColor(invoice.status)}>
                      {invoice.status}
                    </Badge>
                    <div className="text-right min-w-[100px]">
                      <p className="font-medium">${invoice.total.toFixed(2)}</p>
                      <p className="text-xs text-muted-foreground">
                        {format(new Date(invoice.createdAt), 'MMM d, yyyy')}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setViewingInvoice(invoice)}>
                        <Eye className="w-4 h-4" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => handlePrint(invoice)}>
                        <Printer className="w-4 h-4" />
                      </Button>
                      {isAdmin && (
                        <Button size="sm" variant="ghost" onClick={() => handleDelete(invoice.id)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* View Invoice Dialog */}
      <Dialog open={!!viewingInvoice} onOpenChange={() => setViewingInvoice(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Invoice {viewingInvoice?.invoiceNumber}</DialogTitle>
          </DialogHeader>
          {viewingInvoice && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-muted-foreground">Customer</p>
                  <p className="font-medium">{viewingInvoice.customerName}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Date</p>
                  <p className="font-medium">{format(new Date(viewingInvoice.createdAt), 'PPpp')}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Payment Method</p>
                  <p className="font-medium capitalize">{viewingInvoice.paymentMethod}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Status</p>
                  <Badge variant="outline" className={getStatusColor(viewingInvoice.status)}>
                    {viewingInvoice.status}
                  </Badge>
                </div>
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {viewingInvoice.items.map((item) => (
                    <TableRow key={item.productId}>
                      <TableCell>{item.productName}</TableCell>
                      <TableCell className="text-right">{item.quantity}</TableCell>
                      <TableCell className="text-right">${item.sellingPrice.toFixed(2)}</TableCell>
                      <TableCell className="text-right">${item.total.toFixed(2)}</TableCell>
                      <TableCell className="text-right">
                        {isAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReturnDialog({ invoice: viewingInvoice, item });
                              setReturnQuantity(1);
                            }}
                          >
                            <Undo2 className="w-4 h-4 mr-1" />
                            Return
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="border-t border-border pt-4 space-y-1 text-sm">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>${viewingInvoice.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tax (10%)</span>
                  <span>${viewingInvoice.tax.toFixed(2)}</span>
                </div>
                {viewingInvoice.discount > 0 && (
                  <div className="flex justify-between text-destructive">
                    <span>Discount</span>
                    <span>-${viewingInvoice.discount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-lg pt-2 border-t border-border">
                  <span>Total</span>
                  <span>${viewingInvoice.total.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-accent">
                  <span>Profit</span>
                  <span>${viewingInvoice.profit.toFixed(2)}</span>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => handlePrint(viewingInvoice)}>
                  <Printer className="w-4 h-4 mr-2" />
                  Print
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Return Item Dialog */}
      <Dialog open={!!returnDialog} onOpenChange={() => setReturnDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Return Item</DialogTitle>
          </DialogHeader>
          {returnDialog && (
            <div className="space-y-4">
              <div>
                <p className="font-medium">{returnDialog.item.productName}</p>
                <p className="text-sm text-muted-foreground">
                  Current quantity: {returnDialog.item.quantity}
                </p>
              </div>
              <div className="space-y-2">
                <Label>Quantity to Return</Label>
                <Input
                  type="number"
                  min={1}
                  max={returnDialog.item.quantity}
                  value={returnQuantity}
                  onChange={(e) => setReturnQuantity(parseInt(e.target.value) || 1)}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setReturnDialog(null)}>
              Cancel
            </Button>
            <Button onClick={handleReturn}>
              <Undo2 className="w-4 h-4 mr-2" />
              Process Return
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
