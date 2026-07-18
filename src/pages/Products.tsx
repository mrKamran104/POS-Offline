import { useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { PageShell } from '@/components/PageShell';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { Product } from '@/types/pos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
  Save,
  Trash2,
  Eraser,
  Search,
  Loader2,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const UNITS = ['Pcs', 'Box', 'Pack', 'Dozen', 'Kg', 'Gram', 'Liter', 'Bottle', 'Strip', 'Carton'] as const;

type FormState = {
  name: string;
  sku: string;
  barcode: string;
  barcodeAlt: string;
  category: string;
  company: string;
  unit: string;
  costPrice: string;
  sellingPrice: string;
  wholesalePrice: string;
  stock: string;
  reorderLevel: string;
  maxStock: string;
  batchNo: string;
  expiryDate: string;
  description: string;
};

const EMPTY_FORM: FormState = {
  name: '',
  sku: '',
  barcode: '',
  barcodeAlt: '',
  category: '',
  company: '',
  unit: 'Pcs',
  costPrice: '',
  sellingPrice: '',
  wholesalePrice: '',
  stock: '0',
  reorderLevel: '5',
  maxStock: '0',
  batchNo: '',
  expiryDate: '',
  description: '',
};

function productToForm(p: Product): FormState {
  return {
    name: p.name,
    sku: p.sku,
    barcode: p.barcode || '',
    barcodeAlt: p.barcodeAlt || '',
    category: p.category || '',
    company: p.company || '',
    unit: p.unit || 'Pcs',
    costPrice: String(p.costPrice ?? ''),
    sellingPrice: String(p.sellingPrice ?? ''),
    wholesalePrice: String(p.wholesalePrice ?? ''),
    stock: String(p.stock ?? 0),
    reorderLevel: String(p.reorderLevel ?? 5),
    maxStock: String(p.maxStock ?? 0),
    batchNo: p.batchNo || '',
    expiryDate: p.expiryDate ? p.expiryDate.slice(0, 10) : '',
    description: p.description || '',
  };
}

function formatExpiry(expiryDate?: string | null) {
  if (!expiryDate) return '—';
  const d = new Date(expiryDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

function isExpired(expiryDate?: string | null) {
  if (!expiryDate) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(expiryDate);
  if (Number.isNaN(expiry.getTime())) return false;
  expiry.setHours(0, 0, 0, 0);
  return expiry < today;
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <Label className="text-xs font-semibold text-foreground/80 whitespace-nowrap">{label}</Label>
      {children}
    </div>
  );
}

export default function Products() {
  const { products, addProduct, updateProduct, deleteProduct } = usePOS();
  const { can, canViewCostPrice } = usePermissions();
  const { formatMoney, currency } = useShopLocale();
  const { toast } = useToast();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category).filter(Boolean))].sort(),
    [products]
  );
  const companies = useMemo(
    () => [...new Set(products.map((p) => p.company).filter(Boolean))].sort() as string[],
    [products]
  );

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const matchSearch =
        !term ||
        p.name.toLowerCase().includes(term) ||
        p.sku.toLowerCase().includes(term) ||
        (p.barcode || '').toLowerCase().includes(term) ||
        (p.barcodeAlt || '').toLowerCase().includes(term) ||
        (p.company || '').toLowerCase().includes(term) ||
        (p.category || '').toLowerCase().includes(term);
      const matchCat = categoryFilter === 'all' || p.category === categoryFilter;
      return matchSearch && matchCat;
    });
  }, [products, searchTerm, categoryFilter]);

  const selected = selectedId ? products.find((p) => p.id === selectedId) : null;

  useEffect(() => {
    if (selectedId && !products.some((p) => p.id === selectedId)) {
      setSelectedId(null);
      setForm(EMPTY_FORM);
    }
  }, [products, selectedId]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleClear = () => {
    setSelectedId(null);
    setForm(EMPTY_FORM);
    setTimeout(() => nameRef.current?.focus(), 50);
  };

  const loadItem = (product: Product) => {
    setSelectedId(product.id);
    setForm(productToForm(product));
  };

  const buildPayload = () => {
    const name = form.name.trim();
    const sku = form.sku.trim();
    if (!name || !sku) {
      toast({ title: 'Item Name and Item Code required', variant: 'destructive' });
      return null;
    }
    const trade = parseFloat(form.costPrice) || 0;
    const retail = parseFloat(form.sellingPrice) || 0;
    const wholesale = parseFloat(form.wholesalePrice) || 0;
    const stock = parseInt(form.stock, 10);
    const reorder = parseInt(form.reorderLevel, 10);
    const maxStock = parseInt(form.maxStock, 10);
    if (trade < 0 || retail < 0 || wholesale < 0) {
      toast({ title: 'Prices cannot be negative', variant: 'destructive' });
      return null;
    }
    if (Number.isNaN(stock) || stock < 0) {
      toast({ title: 'Invalid Qty on Hand', variant: 'destructive' });
      return null;
    }
    return {
      name,
      sku,
      barcode: form.barcode.trim() || sku,
      barcodeAlt: form.barcodeAlt.trim() || undefined,
      unit: form.unit || 'Pcs',
      company: form.company.trim(),
      costPrice: trade,
      sellingPrice: retail,
      wholesalePrice: wholesale,
      stock,
      reorderLevel: Number.isNaN(reorder) ? 5 : Math.max(0, reorder),
      maxStock: Number.isNaN(maxStock) ? 0 : Math.max(0, maxStock),
      category: form.category.trim(),
      description: form.description.trim(),
      batchNo: form.batchNo.trim(),
      expiryDate: form.expiryDate.trim() || null,
    };
  };

  const handleSave = async () => {
    if (!can(selectedId ? 'products.edit' : 'products.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    const payload = buildPayload();
    if (!payload) return;

    setSaving(true);
    try {
      if (selectedId) {
        await updateProduct(selectedId, payload);
        toast({ title: 'Item updated', description: payload.name });
      } else {
        await addProduct(payload);
        toast({ title: 'Item saved', description: payload.name });
        handleClear();
      }
    } catch (error: unknown) {
      toast({
        title: 'Save failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedId || !can('products.delete')) return;
    try {
      const name = selected?.name || 'Item';
      await deleteProduct(selectedId);
      toast({ title: 'Item deleted', description: name });
      handleClear();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setConfirmDelete(false);
    }
  };

  const trade = parseFloat(form.costPrice) || 0;
  const retail = parseFloat(form.sellingPrice) || 0;
  const gp = retail > 0 ? ((retail - trade) / retail) * 100 : 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirmDelete) return;
      if (e.key === 'F2') {
        e.preventDefault();
        nameRef.current?.focus();
      }
      if (e.key === 'F8') {
        e.preventDefault();
        handleClear();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmDelete, form, selectedId, saving]);

  return (
    <PageShell className="flex flex-col gap-3 !p-2 md:!p-3 !pb-0 min-h-0">
      {/* Title + toolbar — classic POS style */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b pb-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">Item Definition</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Item Master · Trade / Retail / Wholesale · Stock & Expiry
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(can('products.create') || can('products.edit')) && (
            <Button type="button" size="sm" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
              {selectedId ? 'Update' : 'Save'}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={handleClear}>
            <Eraser className="h-4 w-4 mr-1.5" />
            Clear
          </Button>
          {can('products.delete') && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={!selectedId}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-4 w-4 mr-1.5" />
              Delete
            </Button>
          )}
        </div>
      </div>

      {/* Entry form panel */}
      <div className="rounded-md border bg-card shadow-sm">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {selectedId ? `Editing: ${selected?.name || ''}` : 'New Item Entry'}
          {selectedId && (
            <Badge variant="secondary" className="ml-2 normal-case font-normal">
              Edit Mode
            </Badge>
          )}
        </div>
        <div className="p-3 space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-x-3 gap-y-2.5">
            <Field label="Item Name *" className="col-span-2">
              <Input
                ref={nameRef}
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                placeholder="Item name"
                className="h-9"
              />
            </Field>
            <Field label="Item Code *">
              <Input
                value={form.sku}
                onChange={(e) => setField('sku', e.target.value.toUpperCase())}
                placeholder="CODE-001"
                className="h-9 font-mono uppercase"
              />
            </Field>
            <Field label="Barcode">
              <Input
                value={form.barcode}
                onChange={(e) => setField('barcode', e.target.value)}
                placeholder="Scan / type barcode"
                className="h-9 font-mono"
              />
            </Field>
            <Field label="Alternate barcode">
              <Input
                value={form.barcodeAlt}
                onChange={(e) => setField('barcodeAlt', e.target.value)}
                placeholder="2nd barcode"
                className="h-9 font-mono"
              />
            </Field>
            <Field label="Category">
              <Input
                list="item-categories"
                value={form.category}
                onChange={(e) => setField('category', e.target.value)}
                placeholder="e.g. Grocery"
                className="h-9"
              />
              <datalist id="item-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="Company / Brand">
              <Input
                list="item-companies"
                value={form.company}
                onChange={(e) => setField('company', e.target.value)}
                placeholder="Company name"
                className="h-9"
              />
              <datalist id="item-companies">
                {companies.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="Unit">
              <Select value={form.unit} onValueChange={(v) => setField('unit', v)}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {canViewCostPrice && (
              <Field label={`Trade Price (${currency})`}>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.costPrice}
                  onChange={(e) => setField('costPrice', e.target.value)}
                  placeholder="0.00"
                  className="h-9"
                />
              </Field>
            )}
            <Field label={`Retail Price (${currency})`}>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.sellingPrice}
                onChange={(e) => setField('sellingPrice', e.target.value)}
                placeholder="0.00"
                className="h-9"
              />
            </Field>
            <Field label={`Wholesale (${currency})`}>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.wholesalePrice}
                onChange={(e) => setField('wholesalePrice', e.target.value)}
                placeholder="0.00"
                className="h-9"
              />
            </Field>
            <Field label="Qty on Hand">
              <Input
                type="number"
                min="0"
                value={form.stock}
                onChange={(e) => setField('stock', e.target.value)}
                className="h-9"
              />
            </Field>
            <Field label="Reorder Level">
              <Input
                type="number"
                min="0"
                value={form.reorderLevel}
                onChange={(e) => setField('reorderLevel', e.target.value)}
                className="h-9"
              />
            </Field>
            <Field label="Max stock">
              <Input
                type="number"
                min="0"
                value={form.maxStock}
                onChange={(e) => setField('maxStock', e.target.value)}
                placeholder="0 = unused"
                className="h-9"
              />
            </Field>
            <Field label="Batch No.">
              <Input
                value={form.batchNo}
                onChange={(e) => setField('batchNo', e.target.value)}
                placeholder="Batch / Lot"
                className="h-9"
              />
            </Field>
            <Field label="Expiry Date">
              <Input
                type="date"
                value={form.expiryDate}
                onChange={(e) => setField('expiryDate', e.target.value)}
                className="h-9"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
            <Field label="Remarks">
              <Textarea
                value={form.description}
                onChange={(e) => setField('description', e.target.value)}
                placeholder="Optional remarks"
                rows={2}
                className="min-h-[60px] resize-none"
              />
            </Field>
            {canViewCostPrice && retail > 0 && (
              <div className="rounded border bg-muted/40 px-3 py-2 text-sm min-w-[160px]">
                <p className="text-xs text-muted-foreground">Gross Profit %</p>
                <p className={cn('text-lg font-bold tabular-nums', gp >= 0 ? 'text-emerald-600' : 'text-destructive')}>
                  {gp.toFixed(1)}%
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  GP/Unit: {formatMoney(retail - trade)}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* List toolbar */}
      <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by name, item code, barcode, company..."
            className="h-9 pl-9"
          />
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="h-9 w-full sm:w-[180px]">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="text-xs text-muted-foreground sm:text-right whitespace-nowrap px-1">
          Showing <span className="font-semibold text-foreground">{filtered.length}</span> / {products.length} items
        </div>
      </div>

      {/* Dense item grid */}
      <div className="rounded-md border overflow-hidden bg-card">
        <div className="overflow-auto max-h-[calc(100vh-28rem)]">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/60 hover:bg-muted/60">
                <TableHead className="h-9 text-xs font-bold">Item Code</TableHead>
                <TableHead className="h-9 text-xs font-bold">Item Name</TableHead>
                <TableHead className="h-9 text-xs font-bold hidden lg:table-cell">Company</TableHead>
                <TableHead className="h-9 text-xs font-bold hidden md:table-cell">Category</TableHead>
                <TableHead className="h-9 text-xs font-bold text-center">Unit</TableHead>
                <TableHead className="h-9 text-xs font-bold text-right">Qty</TableHead>
                {canViewCostPrice && (
                  <TableHead className="h-9 text-xs font-bold text-right hidden sm:table-cell">Trade</TableHead>
                )}
                <TableHead className="h-9 text-xs font-bold text-right">Retail</TableHead>
                <TableHead className="h-9 text-xs font-bold text-right hidden xl:table-cell">Wholesale</TableHead>
                <TableHead className="h-9 text-xs font-bold hidden md:table-cell">Expiry</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-24 text-center text-muted-foreground text-sm">
                    {products.length === 0
                      ? 'No items in master. Fill the form above and press Save.'
                      : 'No items match your search.'}
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((product) => {
                  const low =
                    product.stock <= (product.reorderLevel ?? 5) && product.stock > 0;
                  const out = product.stock === 0;
                  const expired = isExpired(product.expiryDate);
                  return (
                    <TableRow
                      key={product.id}
                      onClick={() => loadItem(product)}
                      className={cn(
                        'cursor-pointer text-sm',
                        selectedId === product.id && 'bg-primary/10 hover:bg-primary/15',
                        out && 'bg-destructive/5',
                        expired && 'bg-amber-500/5'
                      )}
                    >
                      <TableCell className="py-1.5 font-mono text-xs">{product.sku}</TableCell>
                      <TableCell className="py-1.5 font-medium">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>{product.name}</span>
                          {out && (
                            <Badge variant="destructive" className="text-[10px] px-1 py-0 h-4">
                              Out
                            </Badge>
                          )}
                          {low && (
                            <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 border-amber-500 text-amber-700">
                              Low
                            </Badge>
                          )}
                          {expired && (
                            <Badge variant="destructive" className="text-[10px] px-1 py-0 h-4">
                              Exp
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-1.5 text-muted-foreground hidden lg:table-cell">
                        {product.company || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 hidden md:table-cell">{product.category || '—'}</TableCell>
                      <TableCell className="py-1.5 text-center text-xs">{product.unit || 'Pcs'}</TableCell>
                      <TableCell
                        className={cn(
                          'py-1.5 text-right tabular-nums font-semibold',
                          (low || out) && 'text-destructive'
                        )}
                      >
                        {product.stock}
                      </TableCell>
                      {canViewCostPrice && (
                        <TableCell className="py-1.5 text-right tabular-nums text-muted-foreground hidden sm:table-cell">
                          {formatMoney(product.costPrice)}
                        </TableCell>
                      )}
                      <TableCell className="py-1.5 text-right tabular-nums font-medium">
                        {formatMoney(product.sellingPrice)}
                      </TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums text-muted-foreground hidden xl:table-cell">
                        {formatMoney(product.wholesalePrice ?? 0)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'py-1.5 text-xs hidden md:table-cell',
                          expired && 'text-destructive font-medium'
                        )}
                      >
                        {formatExpiry(product.expiryDate)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <HotkeyBar hint="Item Master">
        <Hotkey keys="F2" label="Name Focus" />
        <Hotkey keys="F8" label="Clear" />
        <Hotkey keys="F9" label="Save / Update" />
        <Hotkey keys="Click" label="Load item" />
      </HotkeyBar>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete item?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <span className="font-medium text-foreground">{selected?.name}</span> (
              {selected?.sku}) from Item Master? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
