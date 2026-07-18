import { useEffect, useMemo, useState } from 'react';
import { Product } from '@/types/pos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Barcode,
  CalendarClock,
  DollarSign,
  Loader2,
  Package,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type ProductFormValues = {
  name: string;
  sku: string;
  costPrice: string;
  sellingPrice: string;
  stock: string;
  category: string;
  description: string;
  expiryDate: string;
};

const EMPTY_FORM: ProductFormValues = {
  name: '',
  sku: '',
  costPrice: '',
  sellingPrice: '',
  stock: '',
  category: '',
  description: '',
  expiryDate: '',
};

const STOCK_PRESETS = [0, 5, 10, 25, 50, 100];

function generateSku(name: string, existingSkus: Set<string>) {
  const prefix = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase())
    .join('')
    .padEnd(3, 'X')
    .slice(0, 6);

  let candidate = `${prefix || 'PRD'}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
  let attempt = 1;
  while (existingSkus.has(candidate.toLowerCase())) {
    candidate = `${prefix || 'PRD'}-${Date.now().toString(36).toUpperCase().slice(-4)}${attempt}`;
    attempt += 1;
  }
  return candidate;
}

function productToFormValues(product: Product): ProductFormValues {
  return {
    name: product.name,
    sku: product.sku,
    costPrice: product.costPrice.toString(),
    sellingPrice: product.sellingPrice.toString(),
    stock: product.stock.toString(),
    category: product.category,
    description: product.description || '',
    expiryDate: product.expiryDate ? product.expiryDate.slice(0, 10) : '',
  };
}

interface ProductFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingProduct: Product | null;
  initialValues?: ProductFormValues | null;
  categories: string[];
  existingSkus: string[];
  currency: string;
  formatMoney: (amount: number) => string;
  canViewCostPrice: boolean;
  onSubmit: (values: ProductFormValues) => Promise<void>;
}

export function ProductFormSheet({
  open,
  onOpenChange,
  editingProduct,
  initialValues,
  categories,
  existingSkus,
  currency,
  formatMoney,
  canViewCostPrice,
  onSubmit,
}: ProductFormSheetProps) {
  const [formData, setFormData] = useState<ProductFormValues>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof ProductFormValues, string>>>({});

  const skuSet = useMemo(() => new Set(existingSkus.map((sku) => sku.toLowerCase())), [existingSkus]);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setFormData(productToFormValues(editingProduct));
    } else if (initialValues) {
      setFormData({ ...EMPTY_FORM, ...initialValues });
    } else {
      setFormData(EMPTY_FORM);
    }
    setErrors({});
  }, [open, editingProduct, initialValues]);

  const tradePrice = parseFloat(formData.costPrice) || 0;
  const retailPrice = parseFloat(formData.sellingPrice) || 0;
  const profitPerUnit = retailPrice - tradePrice;
  const marginPct = retailPrice > 0 ? (profitPerUnit / retailPrice) * 100 : 0;
  const markupPct = tradePrice > 0 ? (profitPerUnit / tradePrice) * 100 : 0;
  const stockValue = (parseInt(formData.stock, 10) || 0) * retailPrice;

  const validate = () => {
    const next: Partial<Record<keyof ProductFormValues, string>> = {};
    if (!formData.name.trim()) next.name = 'Item name is required';
    if (!formData.sku.trim()) next.sku = 'Item code / SKU is required';
    else if (
      !editingProduct &&
      skuSet.has(formData.sku.trim().toLowerCase())
    ) {
      next.sku = 'This item code is already in use';
    } else if (
      editingProduct &&
      formData.sku.trim().toLowerCase() !== editingProduct.sku.toLowerCase() &&
      skuSet.has(formData.sku.trim().toLowerCase())
    ) {
      next.sku = 'This item code is already in use';
    }
    if (canViewCostPrice) {
      if (formData.costPrice === '' || Number.isNaN(parseFloat(formData.costPrice))) {
        next.costPrice = 'Enter a valid trade price';
      } else if (parseFloat(formData.costPrice) < 0) {
        next.costPrice = 'Trade price cannot be negative';
      }
    }
    if (formData.sellingPrice === '' || Number.isNaN(parseFloat(formData.sellingPrice))) {
      next.sellingPrice = 'Enter a valid retail price';
    } else if (parseFloat(formData.sellingPrice) < 0) {
      next.sellingPrice = 'Retail price cannot be negative';
    }
    if (formData.stock === '' || Number.isNaN(parseInt(formData.stock, 10))) {
      next.stock = 'Enter quantity on hand';
    } else if (parseInt(formData.stock, 10) < 0) {
      next.stock = 'Quantity cannot be negative';
    }
    if (canViewCostPrice && retailPrice > 0 && tradePrice > retailPrice) {
      next.sellingPrice = 'Retail price is below trade price';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setIsSubmitting(true);
    try {
      await onSubmit(formData);
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateField = <K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader className="space-y-1 pb-2">
          <SheetTitle className="flex items-center gap-2">
            <Package className="h-5 w-5 text-primary" />
            {editingProduct ? 'Edit Item' : 'Add New Item'}
          </SheetTitle>
          <SheetDescription>
            {editingProduct
              ? 'Update item master, trade/retail pricing, stock, and expiry.'
              : 'Create an item with item code, trade price, retail price, and stock on hand.'}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-6 py-2">
          <section className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Sparkles className="h-4 w-4 text-primary" />
              Item Master
            </div>
            <div className="space-y-2">
              <Label htmlFor="product-name">Item Name *</Label>
              <Input
                id="product-name"
                value={formData.name}
                onChange={(e) => updateField('name', e.target.value)}
                placeholder="e.g. Nestle Milk Pack 1L"
                className={cn(errors.name && 'border-destructive')}
              />
              {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="product-sku">Item Code / SKU *</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => updateField('sku', generateSku(formData.name, skuSet))}
                >
                  <RefreshCw className="h-3 w-3 mr-1" />
                  Auto-generate
                </Button>
              </div>
              <div className="relative">
                <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="product-sku"
                  value={formData.sku}
                  onChange={(e) => updateField('sku', e.target.value.toUpperCase())}
                  placeholder="ITEM-001"
                  className={cn('pl-9 font-mono uppercase', errors.sku && 'border-destructive')}
                />
              </div>
              {errors.sku && <p className="text-xs text-destructive">{errors.sku}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="product-category">Category</Label>
              <Input
                id="product-category"
                list="product-category-options"
                value={formData.category}
                onChange={(e) => updateField('category', e.target.value)}
                placeholder="Grocery, Beverages, Personal Care..."
              />
              <datalist id="product-category-options">
                {categories.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div className="space-y-2">
              <Label htmlFor="product-description">Remarks</Label>
              <Textarea
                id="product-description"
                value={formData.description}
                onChange={(e) => updateField('description', e.target.value)}
                placeholder="Optional notes — brand, pack size, supplier, etc."
                rows={3}
              />
            </div>
          </section>

          <Separator />

          <section className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <DollarSign className="h-4 w-4 text-primary" />
              Pricing
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {canViewCostPrice && (
                <div className="space-y-2">
                  <Label htmlFor="product-cost">Trade Price ({currency})</Label>
                  <Input
                    id="product-cost"
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.costPrice}
                    onChange={(e) => updateField('costPrice', e.target.value)}
                    placeholder="0.00"
                    className={cn(errors.costPrice && 'border-destructive')}
                  />
                  <p className="text-[11px] text-muted-foreground">Purchase / wholesale cost</p>
                  {errors.costPrice && <p className="text-xs text-destructive">{errors.costPrice}</p>}
                </div>
              )}
              <div className={cn('space-y-2', !canViewCostPrice && 'sm:col-span-2')}>
                <Label htmlFor="product-sell">Retail Price ({currency}) *</Label>
                <Input
                  id="product-sell"
                  type="number"
                  step="0.01"
                  min="0"
                  value={formData.sellingPrice}
                  onChange={(e) => updateField('sellingPrice', e.target.value)}
                  placeholder="0.00"
                  className={cn(errors.sellingPrice && 'border-destructive')}
                />
                <p className="text-[11px] text-muted-foreground">MRP / customer selling price</p>
                {errors.sellingPrice && <p className="text-xs text-destructive">{errors.sellingPrice}</p>}
              </div>
            </div>

            {retailPrice > 0 && canViewCostPrice && (
              <div className="rounded-xl border bg-muted/40 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <TrendingUp className="h-4 w-4 text-accent" />
                  Gross Profit Preview
                </div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-background border p-2">
                    <p className="text-xs text-muted-foreground">GP / Unit</p>
                    <p className={cn('font-semibold', profitPerUnit >= 0 ? 'text-accent' : 'text-destructive')}>
                      {formatMoney(profitPerUnit)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-background border p-2">
                    <p className="text-xs text-muted-foreground">GP %</p>
                    <p className="font-semibold">{marginPct.toFixed(1)}%</p>
                  </div>
                  <div className="rounded-lg bg-background border p-2">
                    <p className="text-xs text-muted-foreground">Markup %</p>
                    <p className="font-semibold">{markupPct.toFixed(1)}%</p>
                  </div>
                </div>
              </div>
            )}
          </section>

          <Separator />

          <section className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Package className="h-4 w-4 text-primary" />
              Stock & Expiry
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="product-stock">Qty on Hand *</Label>
                <Input
                  id="product-stock"
                  type="number"
                  min="0"
                  value={formData.stock}
                  onChange={(e) => updateField('stock', e.target.value)}
                  placeholder="0"
                  className={cn(errors.stock && 'border-destructive')}
                />
                {errors.stock && <p className="text-xs text-destructive">{errors.stock}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="product-expiry">Expiry Date</Label>
                <div className="relative">
                  <CalendarClock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                  <Input
                    id="product-expiry"
                    type="date"
                    value={formData.expiryDate}
                    onChange={(e) => updateField('expiryDate', e.target.value)}
                    className="pl-9"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">Leave blank if not applicable</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {STOCK_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  variant={formData.stock === String(preset) ? 'default' : 'outline'}
                  size="sm"
                  className="h-8"
                  onClick={() => updateField('stock', String(preset))}
                >
                  {preset}
                </Button>
              ))}
            </div>
            {retailPrice > 0 && parseInt(formData.stock, 10) > 0 && (
              <p className="text-xs text-muted-foreground">
                Stock value (retail):{' '}
                <Badge variant="secondary">{formatMoney(stockValue)}</Badge>
              </p>
            )}
          </section>

          <SheetFooter className="gap-2 sm:gap-0 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editingProduct ? 'Save Item' : 'Add Item'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
