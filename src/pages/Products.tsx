import { useMemo, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { PageShell } from '@/components/PageShell';
import { useShopLocale } from '@/hooks/useShopLocale';
import { ProductFormSheet, type ProductFormValues } from '@/components/products/ProductFormSheet';
import { Product } from '@/types/pos';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Plus,
  Search,
  Package,
  AlertTriangle,
  Boxes,
  Tags,
  DollarSign,
  MoreHorizontal,
  Pencil,
  Trash2,
  Copy,
  ArrowUpDown,
  Minus,
  Plus as PlusIcon,
  PackageOpen,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type StockFilter = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';
type SortKey = 'name' | 'stock' | 'sellingPrice' | 'category';
type SortDir = 'asc' | 'desc';

function getMargin(product: Product) {
  if (product.sellingPrice <= 0) return 0;
  return ((product.sellingPrice - product.costPrice) / product.sellingPrice) * 100;
}

function getStockStatus(product: Product, isLowStock: (stock: number) => boolean) {
  if (product.stock === 0) return 'out_of_stock' as const;
  if (isLowStock(product.stock)) return 'low_stock' as const;
  return 'in_stock' as const;
}

function getExpiryStatus(expiryDate?: string | null) {
  if (!expiryDate) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(expiryDate);
  if (Number.isNaN(expiry.getTime())) return null;
  expiry.setHours(0, 0, 0, 0);
  const days = Math.ceil((expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (days < 0) return { label: 'Expired', tone: 'destructive' as const, days };
  if (days <= 30) return { label: days === 0 ? 'Expires today' : `Expires in ${days}d`, tone: 'warning' as const, days };
  return { label: null, tone: 'ok' as const, days };
}

function formatExpiry(expiryDate?: string | null) {
  if (!expiryDate) return '—';
  const d = new Date(expiryDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function Products() {
  const { products, addProduct, updateProduct, deleteProduct } = usePOS();
  const { can, canViewCostPrice } = usePermissions();
  const { formatMoney, currency, isLowStock, lowStockThreshold } = useShopLocale();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [initialValues, setInitialValues] = useState<ProductFormValues | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);

  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category).filter(Boolean))].sort(),
    [products]
  );

  const stats = useMemo(() => {
    const lowStockCount = products.filter((p) => isLowStock(p.stock)).length;
    const outOfStockCount = products.filter((p) => p.stock === 0).length;
    const inventoryRetail = products.reduce((sum, p) => sum + p.sellingPrice * p.stock, 0);
    const inventoryCost = products.reduce((sum, p) => sum + p.costPrice * p.stock, 0);
    return {
      total: products.length,
      categories: categories.length,
      lowStockCount,
      outOfStockCount,
      inventoryRetail,
      inventoryCost,
    };
  }, [products, categories.length, isLowStock]);

  const filteredProducts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return products
      .filter((product) => {
        const matchesSearch =
          !term ||
          product.name.toLowerCase().includes(term) ||
          product.sku.toLowerCase().includes(term) ||
          product.category?.toLowerCase().includes(term);
        const matchesCategory = categoryFilter === 'all' || product.category === categoryFilter;
        const status = getStockStatus(product, isLowStock);
        const matchesStock =
          stockFilter === 'all' ||
          (stockFilter === 'in_stock' && status === 'in_stock') ||
          (stockFilter === 'low_stock' && status === 'low_stock') ||
          (stockFilter === 'out_of_stock' && status === 'out_of_stock');
        return matchesSearch && matchesCategory && matchesStock;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
        else if (sortKey === 'stock') cmp = a.stock - b.stock;
        else if (sortKey === 'sellingPrice') cmp = a.sellingPrice - b.sellingPrice;
        else if (sortKey === 'category') cmp = (a.category || '').localeCompare(b.category || '');
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [products, searchTerm, categoryFilter, stockFilter, sortKey, sortDir, isLowStock]);

  const openCreate = () => {
    setEditingProduct(null);
    setInitialValues(null);
    setSheetOpen(true);
  };

  const openEdit = (product: Product) => {
    setEditingProduct(product);
    setInitialValues(null);
    setSheetOpen(true);
  };

  const openDuplicate = (product: Product) => {
    setEditingProduct(null);
    setInitialValues({
      name: `${product.name} (Copy)`,
      sku: `${product.sku}-COPY`,
      costPrice: product.costPrice.toString(),
      sellingPrice: product.sellingPrice.toString(),
      stock: product.stock.toString(),
      category: product.category,
      description: product.description || '',
      expiryDate: product.expiryDate ? product.expiryDate.slice(0, 10) : '',
    });
    setSheetOpen(true);
  };

  const handleFormSubmit = async (values: ProductFormValues) => {
    const productData = {
      name: values.name.trim(),
      sku: values.sku.trim(),
      costPrice: canViewCostPrice
        ? parseFloat(values.costPrice)
        : (editingProduct?.costPrice ?? 0),
      sellingPrice: parseFloat(values.sellingPrice),
      stock: parseInt(values.stock, 10),
      category: values.category.trim(),
      description: values.description.trim(),
      expiryDate: values.expiryDate.trim() || null,
    };

    try {
      if (editingProduct?.id) {
        await updateProduct(editingProduct.id, productData);
        toast({ title: 'Item updated', description: `${productData.name} saved successfully.` });
      } else {
        await addProduct(productData);
        toast({ title: 'Item added', description: `${productData.name} is now in your item master.` });
      }
    } catch (error: unknown) {
      toast({
        title: 'Could not save item',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
      throw error;
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteProduct(deleteTarget.id);
      toast({ title: 'Item deleted', description: `${deleteTarget.name} removed from item master.` });
    } catch (error: unknown) {
      toast({
        title: 'Could not delete item',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setDeleteTarget(null);
    }
  };

  const adjustStock = async (product: Product, delta: number) => {
    const nextStock = Math.max(0, product.stock + delta);
    if (nextStock === product.stock) return;
    setAdjustingId(product.id);
    try {
      await updateProduct(product.id, { stock: nextStock });
    } catch (error: unknown) {
      toast({
        title: 'Stock update failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setAdjustingId(null);
    }
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const existingSkus = products
    .filter((p) => !editingProduct?.id || p.id !== editingProduct.id)
    .map((p) => p.sku);

  return (
    <PageShell className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Item Master</h1>
          <p className="text-muted-foreground mt-1">
            Manage items, trade/retail pricing, stock on hand, and expiry
          </p>
        </div>
        {can('products.create') && (
          <Button onClick={openCreate} size="lg" className="w-full sm:w-auto">
            <Plus className="w-4 h-4 mr-2" />
            Add Item
          </Button>
        )}
      </div>

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Items</CardTitle>
            <Package className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
            <p className="text-xs text-muted-foreground mt-1">{stats.categories} categories</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {canViewCostPrice ? 'Stock Value (Trade)' : 'Stock Value (Retail)'}
            </CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatMoney(canViewCostPrice ? stats.inventoryCost : stats.inventoryRetail)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Based on qty on hand</p>
          </CardContent>
        </Card>
        <Card className={cn(stats.lowStockCount > 0 && 'border-amber-500/40')}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Low Stock</CardTitle>
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.lowStockCount}</div>
            <p className="text-xs text-muted-foreground mt-1">Below {lowStockThreshold} units</p>
          </CardContent>
        </Card>
        <Card className={cn(stats.outOfStockCount > 0 && 'border-destructive/40')}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Out of Stock</CardTitle>
            <PackageOpen className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.outOfStockCount}</div>
            <p className="text-xs text-muted-foreground mt-1">Needs replenishment</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search item name, item code, or category..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-full lg:w-[180px]">
                <Tags className="h-4 w-4 mr-2 text-muted-foreground" />
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={stockFilter} onValueChange={(v) => setStockFilter(v as StockFilter)}>
              <SelectTrigger className="w-full lg:w-[180px]">
                <Boxes className="h-4 w-4 mr-2 text-muted-foreground" />
                <SelectValue placeholder="Stock" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Stock</SelectItem>
                <SelectItem value="in_stock">In Stock</SelectItem>
                <SelectItem value="low_stock">Low Stock</SelectItem>
                <SelectItem value="out_of_stock">Out of Stock</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Product table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Package className="h-5 w-5" />
            Item List
          </CardTitle>
          <CardDescription>
            {filteredProducts.length} of {products.length} items shown
          </CardDescription>
        </CardHeader>
        <CardContent>
          {filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="rounded-full bg-muted p-4 mb-4">
                <Package className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="font-semibold text-lg">
                {products.length === 0 ? 'No items yet' : 'No matching items'}
              </h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                {products.length === 0
                  ? 'Add your first item with trade price, retail price, and stock on hand.'
                  : 'Try changing search or filter criteria.'}
              </p>
              {products.length === 0 && can('products.create') && (
                <Button onClick={openCreate} className="mt-4">
                  <Plus className="h-4 w-4 mr-2" />
                  Add First Item
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <Button variant="ghost" size="sm" className="-ml-3 h-8" onClick={() => toggleSort('name')}>
                          Item Name
                          <ArrowUpDown className="ml-2 h-3.5 w-3.5" />
                        </Button>
                      </TableHead>
                      <TableHead>Item Code</TableHead>
                      <TableHead>
                        <Button variant="ghost" size="sm" className="-ml-3 h-8" onClick={() => toggleSort('category')}>
                          Category
                          <ArrowUpDown className="ml-2 h-3.5 w-3.5" />
                        </Button>
                      </TableHead>
                      <TableHead className="text-right">
                        <Button variant="ghost" size="sm" className="-mr-3 h-8" onClick={() => toggleSort('stock')}>
                          Qty
                          <ArrowUpDown className="ml-2 h-3.5 w-3.5" />
                        </Button>
                      </TableHead>
                      {canViewCostPrice && <TableHead className="text-right">Trade</TableHead>}
                      <TableHead className="text-right">
                        <Button variant="ghost" size="sm" className="-mr-3 h-8" onClick={() => toggleSort('sellingPrice')}>
                          Retail
                          <ArrowUpDown className="ml-2 h-3.5 w-3.5" />
                        </Button>
                      </TableHead>
                      <TableHead>Expiry</TableHead>
                      {canViewCostPrice && <TableHead className="text-right">GP %</TableHead>}
                      {(can('products.edit') || can('products.delete')) && (
                        <TableHead className="w-[60px]" />
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredProducts.map((product) => {
                      const status = getStockStatus(product, isLowStock);
                      const margin = getMargin(product);
                      const expiry = getExpiryStatus(product.expiryDate);
                      return (
                        <TableRow key={product.id}>
                          <TableCell>
                            <div className="space-y-1">
                              <p className="font-medium leading-none">{product.name}</p>
                              {product.description && (
                                <p className="text-xs text-muted-foreground line-clamp-1">{product.description}</p>
                              )}
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {status === 'out_of_stock' && (
                                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                                    Out of Stock
                                  </Badge>
                                )}
                                {status === 'low_stock' && (
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/50 text-amber-600">
                                    Low Stock
                                  </Badge>
                                )}
                                {expiry?.tone === 'destructive' && (
                                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                                    Expired
                                  </Badge>
                                )}
                                {expiry?.tone === 'warning' && (
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/50 text-amber-600">
                                    {expiry.label}
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{product.sku}</code>
                          </TableCell>
                          <TableCell>
                            {product.category ? (
                              <Badge variant="secondary">{product.category}</Badge>
                            ) : (
                              <span className="text-muted-foreground text-sm">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {can('products.edit') ? (
                              <div className="inline-flex items-center gap-1 rounded-lg border bg-background p-0.5">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  disabled={adjustingId === product.id || product.stock === 0}
                                  onClick={() => adjustStock(product, -1)}
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </Button>
                                <span
                                  className={cn(
                                    'min-w-[2rem] text-center text-sm font-semibold tabular-nums',
                                    status !== 'in_stock' && 'text-destructive'
                                  )}
                                >
                                  {product.stock}
                                </span>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  disabled={adjustingId === product.id}
                                  onClick={() => adjustStock(product, 1)}
                                >
                                  <PlusIcon className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            ) : (
                              <span className={cn('font-medium tabular-nums', status !== 'in_stock' && 'text-destructive')}>
                                {product.stock}
                              </span>
                            )}
                          </TableCell>
                          {canViewCostPrice && (
                            <TableCell className="text-right text-muted-foreground tabular-nums">
                              {formatMoney(product.costPrice)}
                            </TableCell>
                          )}
                          <TableCell className="text-right font-medium tabular-nums">
                            {formatMoney(product.sellingPrice)}
                          </TableCell>
                          <TableCell>
                            <span
                              className={cn(
                                'text-sm tabular-nums',
                                expiry?.tone === 'destructive' && 'text-destructive font-medium',
                                expiry?.tone === 'warning' && 'text-amber-600 font-medium'
                              )}
                            >
                              {formatExpiry(product.expiryDate)}
                            </span>
                          </TableCell>
                          {canViewCostPrice && (
                            <TableCell className="text-right">
                              <span className={cn('font-medium tabular-nums', margin >= 20 ? 'text-accent' : '')}>
                                {margin.toFixed(1)}%
                              </span>
                            </TableCell>
                          )}
                          {(can('products.edit') || can('products.delete')) && (
                            <TableCell>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-8 w-8">
                                    <MoreHorizontal className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {can('products.edit') && (
                                    <DropdownMenuItem onClick={() => openEdit(product)}>
                                      <Pencil className="h-4 w-4 mr-2" />
                                      Edit
                                    </DropdownMenuItem>
                                  )}
                                  {can('products.create') && (
                                    <DropdownMenuItem onClick={() => openDuplicate(product)}>
                                      <Copy className="h-4 w-4 mr-2" />
                                      Duplicate
                                    </DropdownMenuItem>
                                  )}
                                  {can('products.delete') && (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        className="text-destructive focus:text-destructive"
                                        onClick={() => setDeleteTarget(product)}
                                      >
                                        <Trash2 className="h-4 w-4 mr-2" />
                                        Delete
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden space-y-3">
                {filteredProducts.map((product) => {
                  const status = getStockStatus(product, isLowStock);
                  const margin = getMargin(product);
                  const expiry = getExpiryStatus(product.expiryDate);
                  return (
                    <div
                      key={product.id}
                      className={cn(
                        'rounded-xl border p-4 space-y-3',
                        status !== 'in_stock' && 'border-destructive/30 bg-destructive/5'
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{product.name}</p>
                          <p className="text-xs text-muted-foreground font-mono mt-0.5">{product.sku}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold">{formatMoney(product.sellingPrice)}</p>
                          <p className="text-[11px] text-muted-foreground">Retail</p>
                          {canViewCostPrice && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Trade {formatMoney(product.costPrice)} · GP {margin.toFixed(1)}%
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {product.category && <Badge variant="secondary">{product.category}</Badge>}
                        {status === 'out_of_stock' && <Badge variant="destructive">Out of Stock</Badge>}
                        {status === 'low_stock' && (
                          <Badge variant="outline" className="border-amber-500/50 text-amber-600">
                            Low Stock
                          </Badge>
                        )}
                        {expiry?.tone === 'destructive' && <Badge variant="destructive">Expired</Badge>}
                        {expiry?.tone === 'warning' && (
                          <Badge variant="outline" className="border-amber-500/50 text-amber-600">
                            {expiry.label}
                          </Badge>
                        )}
                        {product.expiryDate && (
                          <span className="text-xs text-muted-foreground">Exp: {formatExpiry(product.expiryDate)}</span>
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-muted-foreground">Qty</span>
                          {can('products.edit') ? (
                            <div className="inline-flex items-center gap-1 rounded-lg border p-0.5">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                disabled={adjustingId === product.id || product.stock === 0}
                                onClick={() => adjustStock(product, -1)}
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </Button>
                              <span className="min-w-[2rem] text-center font-semibold tabular-nums">{product.stock}</span>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                disabled={adjustingId === product.id}
                                onClick={() => adjustStock(product, 1)}
                              >
                                <PlusIcon className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <span className="font-semibold">{product.stock}</span>
                          )}
                        </div>
                        {(can('products.edit') || can('products.delete')) && (
                          <div className="flex gap-1">
                            {can('products.edit') && (
                              <Button size="sm" variant="outline" onClick={() => openEdit(product)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {can('products.delete') && (
                              <Button size="sm" variant="outline" onClick={() => setDeleteTarget(product)}>
                                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <ProductFormSheet
        open={sheetOpen}
        onOpenChange={(open) => {
          setSheetOpen(open);
          if (!open) {
            setEditingProduct(null);
            setInitialValues(null);
          }
        }}
        editingProduct={editingProduct}
        initialValues={initialValues}
        categories={categories}
        existingSkus={existingSkus}
        currency={currency}
        formatMoney={formatMoney}
        canViewCostPrice={canViewCostPrice}
        onSubmit={handleFormSubmit}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete item?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{deleteTarget?.name}</span> will be permanently removed
              from your item master. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
