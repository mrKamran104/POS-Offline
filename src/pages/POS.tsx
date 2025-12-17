import { useState, useMemo } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { printInvoice } from '@/components/InvoiceTemplate';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Minus, Plus, Trash2, ShoppingCart, Search, Package, Printer, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { InvoiceItem, Invoice } from '@/types/pos';

export default function POS() {
  const { products, customers, addInvoice } = usePOS();
  const { settings } = useInvoiceSettings();
  const { toast } = useToast();
  
  const [cart, setCart] = useState<InvoiceItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string>('');
  const [discount, setDiscount] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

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
      await addInvoice({
        customerId: selectedCustomer || undefined,
        customerName: customer?.name || 'Walk-in Customer',
        items: cart,
        subtotal,
        discount,
        total,
        profit,
        notes: '',
      });

      // Create invoice object for printing
      const invoiceForPrint: Invoice = {
        id: '',
        invoiceNumber: 'TEMP',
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

      toast({ title: 'Invoice created successfully' });
      printInvoice(invoiceForPrint, settings);
      clearCart();
    } catch (error) {
      toast({ title: 'Failed to create invoice', variant: 'destructive' });
    }
  };

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col lg:flex-row gap-4 p-4">
      {/* Products Section */}
      <div className="flex-1 flex flex-col min-h-0">
        <Card className="flex-1 flex flex-col">
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                <Input
                  placeholder="Search products..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-full sm:w-[180px]">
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
          <CardContent className="flex-1 p-4 pt-0 overflow-hidden">
            {filteredProducts.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                <Package className="w-12 h-12 mb-2 opacity-50" />
                <p>No products found</p>
              </div>
            ) : (
              <ScrollArea className="h-full pr-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                  {filteredProducts.map((product) => (
                    <button
                      key={product.id}
                      onClick={() => addToCart(product.id)}
                      disabled={product.stock < 1}
                      className={`
                        relative p-4 rounded-xl border-2 text-left transition-all duration-200
                        ${product.stock < 1 
                          ? 'border-border bg-muted/50 opacity-60 cursor-not-allowed' 
                          : 'border-border hover:border-primary hover:shadow-lg hover:scale-[1.02] bg-card cursor-pointer'
                        }
                      `}
                    >
                      <div className="mb-2">
                        <h3 className="font-semibold text-sm line-clamp-2">{product.name}</h3>
                        <p className="text-xs text-muted-foreground">{product.sku}</p>
                      </div>
                      <div className="flex items-end justify-between">
                        <span className="text-lg font-bold text-primary">${product.sellingPrice.toFixed(2)}</span>
                        <Badge 
                          variant={product.stock < 10 ? 'destructive' : 'secondary'}
                          className="text-xs"
                        >
                          {product.stock}
                        </Badge>
                      </div>
                      {product.stock < 1 && (
                        <div className="absolute inset-0 flex items-center justify-center bg-background/80 rounded-xl">
                          <Badge variant="destructive">Out of Stock</Badge>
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
      <Card className="w-full lg:w-[400px] flex flex-col">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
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
        <CardContent className="flex-1 flex flex-col p-4 pt-0 overflow-hidden">
          {/* Customer Selection */}
          <div className="mb-4">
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
          <ScrollArea className="flex-1 -mx-4 px-4">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <ShoppingCart className="w-12 h-12 mb-2 opacity-50" />
                <p className="text-sm">Cart is empty</p>
                <p className="text-xs">Click products to add them</p>
              </div>
            ) : (
              <div className="space-y-2">
                {cart.map((item) => (
                  <div 
                    key={item.productId} 
                    className="flex items-center gap-3 p-3 bg-accent/50 rounded-lg"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm truncate">{item.productName}</p>
                      <p className="text-xs text-muted-foreground">
                        ${item.sellingPrice.toFixed(2)} each
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-7 w-7"
                        onClick={() => updateQuantity(item.productId, -1)}
                      >
                        <Minus className="w-3 h-3" />
                      </Button>
                      <span className="w-8 text-center text-sm font-medium">{item.quantity}</span>
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-7 w-7"
                        onClick={() => updateQuantity(item.productId, 1)}
                      >
                        <Plus className="w-3 h-3" />
                      </Button>
                    </div>
                    <div className="text-right min-w-[60px]">
                      <p className="font-semibold text-sm">${item.total.toFixed(2)}</p>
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
            <div className="mt-4 pt-4 border-t space-y-4">
              <div>
                <Label className="text-xs text-muted-foreground">Discount ($)</Label>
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

              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-medium">${subtotal.toFixed(2)}</span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-destructive">
                    <span>Discount</span>
                    <span>-${discount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-lg font-bold pt-2 border-t">
                  <span>Total</span>
                  <span>${total.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Profit</span>
                  <span className="text-green-600">${profit.toFixed(2)}</span>
                </div>
              </div>

              <Button 
                className="w-full h-12 text-base" 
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
    </div>
  );
}
