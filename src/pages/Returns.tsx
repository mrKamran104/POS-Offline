import { useState, useMemo, useEffect } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { Invoice, InvoiceItem, ProductReturn, ReturnItem } from '@/types/pos';
import { useShopLocale } from '@/hooks/useShopLocale';
import {
  RotateCcw,
  Search,
  Plus,
  Minus,
  Trash2,
  CheckCircle,
  FileText,
  Package,
} from 'lucide-react';

interface ReturnCartItem extends ReturnItem {
  maxQuantity: number;
}

export default function Returns() {
  const { invoices, returns, addReturn, deleteReturn } = usePOS();
  const { can } = usePermissions();
  const canDeleteReturns = can('returns.delete');
  const { formatMoney, formatDate } = useShopLocale();
  const { toast } = useToast();

  const [searchInvoice, setSearchInvoice] = useState('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [returnedQty, setReturnedQty] = useState<Record<string, number>>({});
  const [returnCart, setReturnCart] = useState<ReturnCartItem[]>([]);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [lastReturnNumber, setLastReturnNumber] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ProductReturn | null>(null);

  const selectedInvoice = useMemo(
    () => invoices.find((i) => i.id === selectedInvoiceId),
    [invoices, selectedInvoiceId]
  );

  const filteredInvoices = useMemo(() => {
    const term = searchInvoice.toLowerCase();
    return invoices.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(term) ||
        inv.customerName.toLowerCase().includes(term)
    );
  }, [invoices, searchInvoice]);

  useEffect(() => {
    if (!selectedInvoiceId) {
      setReturnedQty({});
      setReturnCart([]);
      return;
    }

    api
      .getReturnedQuantities(selectedInvoiceId)
      .then((data) => setReturnedQty(data.returned || {}))
      .catch(() => setReturnedQty({}));
  }, [selectedInvoiceId, returns]);

  const getMaxReturnable = (item: InvoiceItem) => {
    const already = returnedQty[item.productId] || 0;
    return Math.max(0, item.quantity - already);
  };

  const addToReturnCart = (item: InvoiceItem) => {
    const maxQty = getMaxReturnable(item);
    if (maxQty < 1) {
      toast({ title: 'No quantity left to return for this item', variant: 'destructive' });
      return;
    }

    const existing = returnCart.find((c) => c.productId === item.productId);
    if (existing) {
      if (existing.quantity >= maxQty) {
        toast({ title: `Max returnable: ${maxQty}`, variant: 'destructive' });
        return;
      }
      setReturnCart(
        returnCart.map((c) =>
          c.productId === item.productId
            ? {
                ...c,
                quantity: c.quantity + 1,
                total: (c.quantity + 1) * c.sellingPrice,
              }
            : c
        )
      );
    } else {
      setReturnCart([
        ...returnCart,
        {
          productId: item.productId,
          productName: item.productName,
          quantity: 1,
          costPrice: item.costPrice,
          sellingPrice: item.sellingPrice,
          total: item.sellingPrice,
          maxQuantity: maxQty,
        },
      ]);
    }
  };

  const updateCartQty = (productId: string, delta: number) => {
    setReturnCart(
      returnCart
        .map((c) => {
          if (c.productId !== productId) return c;
          const newQty = Math.max(1, Math.min(c.maxQuantity, c.quantity + delta));
          return { ...c, quantity: newQty, total: newQty * c.sellingPrice };
        })
        .filter((c) => c.quantity > 0)
    );
  };

  const removeFromCart = (productId: string) => {
    setReturnCart(returnCart.filter((c) => c.productId !== productId));
  };

  const refundTotal = returnCart.reduce((sum, c) => sum + c.total, 0);
  const itemsCount = returnCart.reduce((sum, c) => sum + c.quantity, 0);

  const handleSubmitReturn = async () => {
    if (!selectedInvoice) {
      toast({ title: 'Select an invoice first', variant: 'destructive' });
      return;
    }
    if (returnCart.length === 0) {
      toast({ title: 'Add items to return', variant: 'destructive' });
      return;
    }

    setIsSubmitting(true);
    try {
      const { returnNumber } = await addReturn({
        invoiceId: selectedInvoice.id,
        items: returnCart.map((c) => ({
          productId: c.productId,
          productName: c.productName,
          quantity: c.quantity,
        })),
        notes: notes || undefined,
      });

      setLastReturnNumber(returnNumber);
      setShowSuccess(true);
      setReturnCart([]);
      setNotes('');
      toast({
        title: 'Return processed',
        description: `${returnNumber} — stock restored, sales updated`,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to process return';
      toast({ title: message, variant: 'destructive' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteReturn = async () => {
    if (!deleteTarget) return;
    try {
      await deleteReturn(deleteTarget.id);
      toast({ title: 'Return removed', description: 'Stock adjusted and metrics updated' });
      setDeleteTarget(null);
    } catch {
      toast({ title: 'Failed to delete return', variant: 'destructive' });
    }
  };

  const filteredReturns = useMemo(() => {
    const term = historySearch.toLowerCase();
    return returns.filter(
      (r) =>
        r.returnNumber.toLowerCase().includes(term) ||
        r.invoiceNumber.toLowerCase().includes(term) ||
        r.customerName.toLowerCase().includes(term)
    );
  }, [returns, historySearch]);

  const resetForm = () => {
    setSelectedInvoiceId('');
    setSearchInvoice('');
    setReturnCart([]);
    setNotes('');
  };

  return (
    <PageShell className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-2">
          <RotateCcw className="w-8 h-8 text-orange-600" />
          Product Returns
        </h1>
        <p className="text-muted-foreground mt-1">
          Return items against an invoice — stock, sales & profit update automatically
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* New Return */}
        <div className="xl:col-span-2 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">1. Select Invoice</CardTitle>
              <CardDescription>Choose the original sale to return products from</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search invoice # or customer..."
                  value={searchInvoice}
                  onChange={(e) => setSearchInvoice(e.target.value)}
                  className="pl-10"
                />
              </div>
              <Select value={selectedInvoiceId} onValueChange={setSelectedInvoiceId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select invoice" />
                </SelectTrigger>
                <SelectContent>
                  {filteredInvoices.slice(0, 50).map((inv) => (
                    <SelectItem key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.customerName} ({formatMoney(inv.total)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          {selectedInvoice && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">2. Items to Return</CardTitle>
                <CardDescription>
                  {selectedInvoice.invoiceNumber} • {selectedInvoice.customerName} •{' '}
                  {formatDate(selectedInvoice.createdAt, 'medium')}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {selectedInvoice.items.map((item) => {
                    const max = getMaxReturnable(item);
                    const inCart = returnCart.find((c) => c.productId === item.productId);
                    return (
                      <div
                        key={item.productId}
                        className="flex items-center justify-between p-3 rounded-lg border bg-card"
                      >
                        <div>
                          <p className="font-medium">{item.productName}</p>
                          <p className="text-sm text-muted-foreground">
                            Sold: {item.quantity} • Returned: {returnedQty[item.productId] || 0} •
                            Max return: {max}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {inCart && (
                            <Badge variant="secondary">{inCart.quantity} in cart</Badge>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={max < 1}
                            onClick={() => addToReturnCart(item)}
                          >
                            <Plus className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {returnCart.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">3. Return Cart</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {returnCart.map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between p-3 rounded-lg border"
                  >
                    <div>
                      <p className="font-medium">{item.productName}</p>
                      <p className="text-sm text-muted-foreground">
                        {formatMoney(item.sellingPrice)} each
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => updateCartQty(item.productId, -1)}
                      >
                        <Minus className="w-4 h-4" />
                      </Button>
                      <span className="w-8 text-center font-medium">{item.quantity}</span>
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => updateCartQty(item.productId, 1)}
                        disabled={item.quantity >= item.maxQuantity}
                      >
                        <Plus className="w-4 h-4" />
                      </Button>
                      <span className="font-semibold w-20 text-right">
                        {formatMoney(item.total)}
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => removeFromCart(item.productId)}
                      >
                        <Trash2 className="w-4 h-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}

                <div className="space-y-2">
                  <Label>Notes (optional)</Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Reason for return..."
                    rows={2}
                  />
                </div>

                <div className="flex justify-between items-center pt-2 border-t">
                  <div>
                    <p className="text-sm text-muted-foreground">
                      {itemsCount} item{itemsCount !== 1 ? 's' : ''}
                    </p>
                    <p className="text-2xl font-bold text-orange-600">
                      Refund: {formatMoney(refundTotal)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={resetForm}>
                      Clear
                    </Button>
                    <Button
                      onClick={handleSubmitReturn}
                      disabled={isSubmitting}
                      className="bg-orange-600 hover:bg-orange-700"
                    >
                      <RotateCcw className="w-4 h-4 mr-2" />
                      {isSubmitting ? 'Processing...' : 'Process Return'}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Summary sidebar */}
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">Return Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Items in cart</span>
              <span className="font-medium">{itemsCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Refund amount</span>
              <span className="font-bold text-orange-600">{formatMoney(refundTotal)}</span>
            </div>
            <p className="text-xs text-muted-foreground pt-2 border-t">
              On submit: product stock increases, dashboard sales & profit decrease automatically.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Return History */}
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <CardTitle>Return History</CardTitle>
              <CardDescription>{returns.length} total return(s)</CardDescription>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search returns..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                className="pl-10"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <ScrollArea className="w-full">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Return #</TableHead>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Items</TableHead>
                  <TableHead>Refund</TableHead>
                  <TableHead>Date</TableHead>
                  {canDeleteReturns && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredReturns.map((ret) => (
                  <TableRow key={ret.id}>
                    <TableCell className="font-medium text-orange-600">
                      {ret.returnNumber}
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1">
                        <FileText className="w-3 h-3" />
                        {ret.invoiceNumber}
                      </span>
                    </TableCell>
                    <TableCell>{ret.customerName}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1">
                        <Package className="w-3 h-3" />
                        {ret.items.reduce((s, i) => s + i.quantity, 0)}
                      </span>
                    </TableCell>
                    <TableCell className="font-semibold text-orange-600">
                      -{formatMoney(ret.total)}
                    </TableCell>
                    <TableCell>{formatDate(ret.createdAt, 'short')}</TableCell>
                    {canDeleteReturns && (
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleteTarget(ret)}
                        >
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
                {filteredReturns.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={canDeleteReturns ? 7 : 6}
                      className="text-center text-muted-foreground py-8"
                    >
                      No returns yet
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </ScrollArea>
        </CardContent>
      </Card>

      <Dialog open={showSuccess} onOpenChange={setShowSuccess}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-green-600">
              <CheckCircle className="w-6 h-6" />
              Return Successful
            </DialogTitle>
            <DialogDescription>
              {lastReturnNumber} processed. Stock restored and sales metrics updated.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => { setShowSuccess(false); resetForm(); }}>
              Process Another
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Return?</DialogTitle>
            <DialogDescription>
              This will reverse stock changes and add the refund back to sales totals.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDeleteReturn}>
              Delete Return
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
