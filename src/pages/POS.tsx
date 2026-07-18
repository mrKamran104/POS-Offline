import { useState, useMemo } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { printThermalReceipt } from '@/lib/print';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { usePermissions } from '@/hooks/usePermissions';
import { Minus, Plus, Trash2, ShoppingCart, Search, Package, Printer, X, CheckCircle, Receipt, Tag } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { InvoiceItem, Invoice } from '@/types/pos';

export default function POS() {
  const { products, customers, addInvoice } = usePOS();
  const { settings, logoUrl } = usePrintAssets();
  const { formatMoney, currency, isLowStock } = useShopLocale();
  const { toast } = useToast();
  const { can, canViewProfit } = usePermissions();
  const canApplyDiscount = can('discount.apply');
  
  const [cart, setCart] = useState<InvoiceItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string>('');
  const [discount, setDiscount] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [lastInvoiceNumber, setLastInvoiceNumber] = useState('');
  const [lastInvoice, setLastInvoice] = useState<Invoice | null>(null);

  const categories = useMemo(() => {
    const cats = new Set(products.map(p => p.category).filter(Boolean));
    return ['all', ...Array.from(cats)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter(product => {
      const matchesSearch = product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                           product.sku.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory = selectedCategory === 'all' || product.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [products, searchTerm, selectedCategory]);

  const addToCart = (productId: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;

    if (product.stock < 1) {
      toast({ title: 'Out of stock', variant: 'destructive' });
      return;
    }

    const existingItem = cart.find(item => item.productId === productId);
    if (existingItem) {
      if (existingItem.quantity >= product.stock) {
        toast({ title: 'Insufficient stock', variant: 'destructive' });
        return;
      }
      setCart(cart.map(item =>
        item.productId === productId
          ? { ...item, quantity: item.quantity + 1, total: (item.quantity + 1) * item.sellingPrice }
          : item
      ));
    } else {
      setCart([...cart, {
        productId: product.id,
        productName: product.name,
        quantity: 1,
        costPrice: product.costPrice,
        sellingPrice: product.sellingPrice,
        total: product.sellingPrice,
      }]);
    }
  };

  const updateQuantity = (productId: string, delta: number) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;

    setCart(cart.map(item => {
      if (item.productId === productId) {
        const newQuantity = Math.max(1, Math.min(product.stock, item.quantity + delta));
        return { ...item, quantity: newQuantity, total: newQuantity * item.sellingPrice };
      }
      return item;
    }).filter(item => item.quantity > 0));
  };

  const removeFromCart = (productId: string) => {
    setCart(cart.filter(item => item.productId !== productId));
  };

  const clearCart = () => {
    setCart([]);
    setSelectedCustomer('');
    setDiscount(0);
  };

  const subtotal = cart.reduce((sum, item) => sum + item.total, 0);
  const total = subtotal - discount;
  const totalCost = cart.reduce((sum, item) => sum + (item.costPrice * item.quantity), 0);
  const profit = total - totalCost;

  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast({ title: 'Cart is empty', variant: 'destructive' });
      return;
    }

    const customer = customers.find(c => c.id === selectedCustomer);
    
    try {
      const { invoiceNumber, id } = await addInvoice({
        customerId: selectedCustomer || undefined,
        customerName: customer?.name || 'Walk-in Customer',
        items: cart,
        subtotal,
        discount,
        total,
        profit,
        notes: '',
      });

      // Create invoice object for printing with real invoice number
      const invoiceForPrint: Invoice = {
        id,
        invoiceNumber,
        customerId: selectedCustomer || undefined,
        customerName: customer?.name || 'Walk-in Customer',
        items: cart,
        subtotal,
        discount,
        total,
        profit,
        createdAt: new Date().toISOString(),
        notes: '',
      };

      setLastInvoiceNumber(invoiceNumber);
      setLastInvoice(invoiceForPrint);
      setShowSuccessDialog(true);
      
      toast({ title: `Invoice ${invoiceNumber} created successfully` });
      printThermalReceipt(invoiceForPrint, settings, logoUrl);
      clearCart();
    } catch (error) {
      toast({ title: 'Failed to create invoice', variant: 'destructive' });
    }
  };

  const handlePrintAgain = () => {
    if (lastInvoice) {
      printThermalReceipt(lastInvoice, settings, logoUrl);
    }
  };

  return (
    <PageShell fillViewport className="flex flex-col lg:flex-row gap-4">
      {/* Products Section */}
      <div className="flex-1 flex flex-col min-h-0 order-2 lg:order-1">
        <Card className="flex-1 flex flex-col">
          <CardHeader className="pb-4 px-3 sm:px-6">
            <div className="flex flex-col gap-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                <Input
                  placeholder="Search products..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map(cat => (
                    <SelectItem key={cat} value={cat}>
                      {cat === 'all' ? 'All Categories' : cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="flex-1 p-3 sm:p-4 pt-0 overflow-hidden">
            {filteredProducts.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                <Package className="w-12 h-12 mb-2 opacity-50" />
                <p>No products found</p>
              </div>
            ) : (
              <ScrollArea className="h-full pr-2 sm:pr-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2 sm:gap-3">
                  {filteredProducts.map((product) => (
                    <button
                      key={product.id}
                      onClick={() => addToCart(product.id)}
                      disabled={product.stock < 1}
                      className={`
                        relative p-3 sm:p-4 rounded-xl border-2 text-left transition-all duration-200 touch-manipulation
                        ${product.stock < 1 
                          ? 'border-border bg-muted/50 opacity-60 cursor-not-allowed' 
                          : 'border-border hover:border-primary hover:shadow-lg active:scale-[0.98] bg-card cursor-pointer'
                        }
                      `}
                    >
                      <div className="mb-2">
                        <h3 className="font-semibold text-xs sm:text-sm line-clamp-2">{product.name}</h3>
                        <p className="text-xs text-muted-foreground hidden sm:block">{product.sku}</p>
                      </div>
                      <div className="flex items-end justify-between">
                        <span className="text-sm sm:text-lg font-bold text-primary">{formatMoney(product.sellingPrice)}</span>
                        <Badge 
                          variant={isLowStock(product.stock) ? 'destructive' : 'secondary'}
                          className="text-xs"
                        >
                          {product.stock}
                        </Badge>
                      </div>
                      {product.stock < 1 && (
                        <div className="absolute inset-0 flex items-center justify-center bg-background/80 rounded-xl">
                          <Badge variant="destructive" className="text-xs">Out of Stock</Badge>
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </ScrollArea>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Cart Section */}
      <Card className="w-full lg:w-[400px] xl:w-[440px] flex flex-col order-1 lg:order-2 max-h-[50vh] lg:max-h-none border-0 shadow-xl overflow-hidden">
        <div className="bg-gradient-to-br from-primary to-primary/80 px-4 py-4 text-primary-foreground">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-white/15 backdrop-blur-sm">
                <ShoppingCart className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-semibold text-base leading-tight">Current Sale</h2>
                <p className="text-xs text-primary-foreground/80">
                  {cart.length === 0 ? 'No items yet' : `${cart.length} item${cart.length !== 1 ? 's' : ''} in cart`}
                </p>
              </div>
            </div>
            {cart.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                className="h-8 bg-white/15 text-primary-foreground border-0 hover:bg-white/25"
                onClick={clearCart}
              >
                <X className="w-3.5 h-3.5 mr-1" />
                Clear
              </Button>
            )}
          </div>
        </div>

        <CardContent className="flex-1 flex flex-col p-4 pt-4 overflow-hidden bg-card">
          <div className="mb-4 rounded-xl border bg-muted/30 p-3">
            <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Customer</Label>
            <Select value={selectedCustomer} onValueChange={setSelectedCustomer}>
              <SelectTrigger className="mt-2 border-0 bg-background shadow-sm">
                <SelectValue placeholder="Walk-in Customer" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="walk-in">Walk-in Customer</SelectItem>
                {customers.map((customer) => (
                  <SelectItem key={customer.id} value={customer.id}>
                    {customer.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <ScrollArea className="flex-1 -mx-1 px-1">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-muted-foreground rounded-xl border border-dashed bg-muted/20">
                <div className="p-4 rounded-full bg-muted/50 mb-3">
                  <Receipt className="w-8 h-8 opacity-40" />
                </div>
                <p className="text-sm font-medium">Cart is empty</p>
                <p className="text-xs mt-1">Select products to start a sale</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {cart.map((item) => (
                  <div
                    key={item.productId}
                    className="group rounded-xl border bg-background p-3 shadow-sm hover:shadow-md transition-shadow"
                  >
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-sm leading-snug truncate">{item.productName}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {formatMoney(item.sellingPrice)} × {item.quantity}
                        </p>
                      </div>
                      <p className="font-semibold text-sm shrink-0">{formatMoney(item.total)}</p>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 rounded-md"
                          onClick={() => updateQuantity(item.productId, -1)}
                        >
                          <Minus className="w-3 h-3" />
                        </Button>
                        <span className="w-8 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 rounded-md"
                          onClick={() => updateQuantity(item.productId, 1)}
                        >
                          <Plus className="w-3 h-3" />
                        </Button>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        onClick={() => removeFromCart(item.productId)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>

          {cart.length > 0 && (
            <div className="mt-4 pt-4 border-t space-y-4">
              {canApplyDiscount && (
                <div className="rounded-xl border bg-muted/20 p-3">
                  <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" />
                    Discount ({currency})
                  </Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discount || ''}
                    onChange={(e) => setDiscount(parseFloat(e.target.value) || 0)}
                    className="mt-2 bg-background"
                    placeholder="0.00"
                  />
                </div>
              )}

              <div className="rounded-xl bg-muted/40 p-4 space-y-2.5">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-medium tabular-nums">{formatMoney(subtotal)}</span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-sm text-destructive">
                    <span>Discount</span>
                    <span className="tabular-nums">-{formatMoney(discount)}</span>
                  </div>
                )}
                {canViewProfit && (
                  <div className="flex justify-between text-xs text-muted-foreground pb-1">
                    <span>Profit</span>
                    <span className="text-emerald-600 font-medium tabular-nums">{formatMoney(profit)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-3 border-t border-border/60">
                  <span className="font-semibold">Total</span>
                  <span className="text-xl font-bold text-primary tabular-nums">{formatMoney(total)}</span>
                </div>
              </div>

              <Button
                className="w-full h-12 text-base font-semibold shadow-md"
                size="lg"
                onClick={handleCheckout}
              >
                <Printer className="w-5 h-5 mr-2" />
                Complete Sale & Print
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Success Dialog */}
      <Dialog open={showSuccessDialog} onOpenChange={setShowSuccessDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-green-600">
              <CheckCircle className="w-6 h-6" />
              Invoice Created
            </DialogTitle>
          </DialogHeader>
          <div className="py-4 text-center">
            <p className="text-muted-foreground mb-2">Invoice Number</p>
            <p className="text-3xl font-bold text-primary">{lastInvoiceNumber}</p>
            {lastInvoice && (
              <div className="mt-4 p-4 bg-accent/50 rounded-lg text-sm">
                <div className="flex justify-between mb-1">
                  <span className="text-muted-foreground">Customer</span>
                  <span className="font-medium">{lastInvoice.customerName}</span>
                </div>
                <div className="flex justify-between mb-1">
                  <span className="text-muted-foreground">Items</span>
                  <span className="font-medium">{lastInvoice.items.length}</span>
                </div>
                <div className="flex justify-between text-base font-bold pt-2 border-t">
                  <span>Total</span>
                  <span>{formatMoney(lastInvoice.total)}</span>
                </div>
              </div>
            )}
          </div>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={handlePrintAgain} className="w-full sm:w-auto">
              <Printer className="w-4 h-4 mr-2" />
              Print Again
            </Button>
            <Button onClick={() => setShowSuccessDialog(false)} className="w-full sm:w-auto">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
