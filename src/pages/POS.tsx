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
import { Minus, Plus, Trash2, ShoppingCart, Search, Package, Printer, X, CheckCircle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { InvoiceItem, Invoice } from '@/types/pos';

export default function POS() {
  const { products, customers, addInvoice } = usePOS();
  const { settings } = usePrintAssets();
  const { formatMoney, currency } = useShopLocale();
  const { toast } = useToast();
  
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
      printThermalReceipt(invoiceForPrint, settings);
      clearCart();
    } catch (error) {
      toast({ title: 'Failed to create invoice', variant: 'destructive' });
    }
  };

  const handlePrintAgain = () => {
    if (lastInvoice) {
      printThermalReceipt(lastInvoice, settings);
    }
  };

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col lg:flex-row gap-4 p-4">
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
                          variant={product.stock < 10 ? 'destructive' : 'secondary'}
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
      <Card className="w-full lg:w-[380px] xl:w-[420px] flex flex-col order-1 lg:order-2 max-h-[50vh] lg:max-h-none">
        <CardHeader className="pb-2 px-3 sm:px-6">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
              <ShoppingCart className="w-5 h-5" />
              Cart
              {cart.length > 0 && (
                <Badge variant="secondary" className="ml-1">{cart.length}</Badge>
              )}
            </CardTitle>
            {cart.length > 0 && (
              <Button variant="ghost" size="sm" onClick={clearCart}>
                <X className="w-4 h-4 mr-1" />
                Clear
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col p-3 sm:p-4 pt-0 overflow-hidden">
          {/* Customer Selection */}
          <div className="mb-3 sm:mb-4">
            <Label className="text-xs text-muted-foreground">Customer</Label>
            <Select value={selectedCustomer} onValueChange={setSelectedCustomer}>
              <SelectTrigger className="mt-1">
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

          {/* Cart Items */}
          <ScrollArea className="flex-1 -mx-3 sm:-mx-4 px-3 sm:px-4">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 sm:py-12 text-muted-foreground">
                <ShoppingCart className="w-10 sm:w-12 h-10 sm:h-12 mb-2 opacity-50" />
                <p className="text-sm">Cart is empty</p>
                <p className="text-xs">Tap products to add them</p>
              </div>
            ) : (
              <div className="space-y-2">
                {cart.map((item) => (
                  <div 
                    key={item.productId} 
                    className="flex items-center gap-2 sm:gap-3 p-2 sm:p-3 bg-accent/50 rounded-lg"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-xs sm:text-sm truncate">{item.productName}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatMoney(item.sellingPrice)} each
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-7 w-7 sm:h-8 sm:w-8"
                        onClick={() => updateQuantity(item.productId, -1)}
                      >
                        <Minus className="w-3 h-3" />
                      </Button>
                      <span className="w-6 sm:w-8 text-center text-xs sm:text-sm font-medium">{item.quantity}</span>
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-7 w-7 sm:h-8 sm:w-8"
                        onClick={() => updateQuantity(item.productId, 1)}
                      >
                        <Plus className="w-3 h-3" />
                      </Button>
                    </div>
                    <div className="text-right min-w-[50px] sm:min-w-[60px]">
                      <p className="font-semibold text-xs sm:text-sm">{formatMoney(item.total)}</p>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={() => removeFromCart(item.productId)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>

          {/* Discount & Totals */}
          {cart.length > 0 && (
            <div className="mt-3 sm:mt-4 pt-3 sm:pt-4 border-t space-y-3 sm:space-y-4">
              <div>
                <Label className="text-xs text-muted-foreground">Discount ({currency})</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={discount || ''}
                  onChange={(e) => setDiscount(parseFloat(e.target.value) || 0)}
                  className="mt-1"
                  placeholder="0.00"
                />
              </div>

              <div className="space-y-1 sm:space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-medium">{formatMoney(subtotal)}</span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-destructive">
                    <span>Discount</span>
                    <span>-{formatMoney(discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base sm:text-lg font-bold pt-2 border-t">
                  <span>Total</span>
                  <span>{formatMoney(total)}</span>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Profit</span>
                  <span className="text-green-600">{formatMoney(profit)}</span>
                </div>
              </div>

              <Button 
                className="w-full h-10 sm:h-12 text-sm sm:text-base" 
                size="lg" 
                onClick={handleCheckout}
              >
                <Printer className="w-4 sm:w-5 h-4 sm:h-5 mr-2" />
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
    </div>
  );
}
