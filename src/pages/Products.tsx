import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { HubTabBar } from '@/components/HubTabBar';
import { PriceListPanel } from '@/components/products/PriceListPanel';
import { LabelsPanel } from '@/components/products/LabelsPanel';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { Product } from '@/types/pos';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  Package,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ListOrdered,
  Tags,
} from 'lucide-react';
import { ListLoadingOverlay, ListEmptyRow, ListErrorBanner } from '@/components/list';
import { createAfterDemoMutex } from '@/lib/demoCleared';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { SetupField } from '@/components/setup/SetupForm';
import { getLowStockCounterProps } from '@/lib/fieldLimits';
import { emptyProductForm } from '@/lib/stockAlerts';

const PAGE_SIZE = 50;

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
  reorderLevel: '10',
  maxStock: '0',
  batchNo: '',
  expiryDate: '',
  description: '',
};

function productToForm(p: Product, defaultReorder: number): FormState {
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
    reorderLevel: String(p.reorderLevel ?? defaultReorder),
    maxStock: String(p.maxStock ?? 0),
    batchNo: p.batchNo || '',
    expiryDate: toDateInputValue(p.expiryDate),
    description: p.description || '',
  };
}

/** YYYY-MM-DD for <input type="date"> — never use Date#toISOString (UTC shift). */
function toDateInputValue(expiryDate?: string | null): string {
  if (!expiryDate) return '';
  const m = String(expiryDate).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

/** Parse calendar date as local midnight (date-only strings are not UTC). */
function parseExpiryLocal(expiryDate?: string | null): Date | null {
  const key = toDateInputValue(expiryDate);
  if (!key) return null;
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function formatExpiry(expiryDate?: string | null) {
  const d = parseExpiryLocal(expiryDate);
  if (!d) return '—';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

function isExpired(expiryDate?: string | null) {
  const expiry = parseExpiryLocal(expiryDate);
  if (!expiry) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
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
  const { mergeProducts, removeProduct } = usePOS();
  const { can, canViewCostPrice, canAccessPage } = usePermissions();
  const { formatMoney, currency, defaultReorderLevel, isProductLowStock: isLowStockItem } =
    useShopLocale();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const showMaster = canAccessPage('products');
  const showRates = canAccessPage('priceList');
  const showLabels = canAccessPage('labels');

  const parseTab = (raw: string | null): 'items' | 'rates' | 'labels' => {
    if (raw === 'rates' && showRates) return 'rates';
    if (raw === 'labels' && showLabels) return 'labels';
    if (raw === 'items' && showMaster) return 'items';
    if (showMaster) return 'items';
    if (showRates) return 'rates';
    return 'labels';
  };

  const [activeTab, setActiveTab] = useState<'items' | 'rates' | 'labels'>(() =>
    parseTab(searchParams.get('tab'))
  );

  useEffect(() => {
    setActiveTab(parseTab(searchParams.get('tab')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, showMaster, showRates, showLabels]);

  const setTab = (id: 'items' | 'rates' | 'labels') => {
    setActiveTab(id);
    const next = new URLSearchParams(searchParams);
    if (id === 'items') next.delete('tab');
    else next.set('tab', id);
    setSearchParams(next, { replace: true });
  };

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pageItems, setPageItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const nameRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);
  const companies = useMemo(
    () => [...new Set(pageItems.map((p) => p.company).filter(Boolean))].sort() as string[],
    [pageItems]
  );

  const selected =
    selectedProduct ||
    (selectedId ? pageItems.find((p) => p.id === selectedId) || null : null);

  const loadCategories = useCallback(async () => {
    try {
      setCategories(await api.getProductCategories());
    } catch {
      /* keep previous categories */
    }
  }, []);

  const loadPage = useCallback(
    async (nextPage: number, q: string, category: string) => {
      const reqId = ++requestIdRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const result = await api.getProductsPage({
          q: q.trim() || undefined,
          category: category !== 'all' ? category : undefined,
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== requestIdRef.current) return;
        const items = (result.items || []) as Product[];
        setPageItems(items);
        setTotal(Number(result.total) || 0);
        mergeProducts(items);
      } catch (error: unknown) {
        if (reqId !== requestIdRef.current) return;
        const message = getErrorMessage(error, 'Failed to load items');
        setListError(message);
        setPageItems([]);
        setTotal(0);
      } finally {
        if (reqId === requestIdRef.current) setListLoading(false);
      }
    },
    [mergeProducts]
  );

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    const delay = searchTerm.trim() ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, searchTerm, categoryFilter);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [page, searchTerm, categoryFilter, loadPage]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleClear = () => {
    setSelectedId(null);
    setSelectedProduct(null);
    setForm({ ...EMPTY_FORM, reorderLevel: emptyProductForm(defaultReorderLevel) });
    setTimeout(() => nameRef.current?.focus(), 50);
  };

  const loadItem = (product: Product) => {
    setSelectedId(product.id);
    setSelectedProduct(product);
    setForm(productToForm(product, defaultReorderLevel));
  };

  const refreshList = () => {
    void loadCategories();
    void loadPage(page, searchTerm, categoryFilter);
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
      reorderLevel: Number.isNaN(reorder) ? defaultReorderLevel : Math.max(0, reorder),
      maxStock: Number.isNaN(maxStock) ? 0 : Math.max(0, maxStock),
      category: form.category.trim(),
      description: form.description.trim(),
      batchNo: form.batchNo.trim(),
      expiryDate: toDateInputValue(form.expiryDate) || null,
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
        const updated = (await api.updateProduct(selectedId, payload)) as Product;
        mergeProducts([updated]);
        setSelectedProduct(updated);
        setForm(productToForm(updated, defaultReorderLevel));
        toast({ title: 'Item updated', description: payload.name });
        await loadPage(page, searchTerm, categoryFilter);
        void loadCategories();
      } else {
        const created = await createAfterDemoMutex(
          () => api.createProduct(payload) as Promise<Product>,
          toast
        );
        mergeProducts([created]);
        toast({ title: 'Item saved', description: payload.name });
        handleClear();
        if (page !== 0) setPage(0);
        else await loadPage(0, searchTerm, categoryFilter);
        void loadCategories();
      }
    } catch (error: unknown) {
      toast({
        title: 'Save failed',
        description: getErrorMessage(error),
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
      await api.deleteProduct(selectedId);
      removeProduct(selectedId);
      toast({ title: 'Item deleted', description: name });
      handleClear();
      const nextTotal = Math.max(0, total - 1);
      const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
      const nextPage = Math.min(page, maxPage);
      if (nextPage !== page) setPage(nextPage);
      else await loadPage(nextPage, searchTerm, categoryFilter);
      void loadCategories();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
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
    if (activeTab !== 'items') return;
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
  }, [activeTab, confirmDelete, form, selectedId, saving]);

  const tabMeta =
    activeTab === 'rates'
      ? {
          subtitle: 'Bulk update cost · Retail · Wholesale',
          icon: ListOrdered,
        }
      : activeTab === 'labels'
        ? {
            subtitle: 'Select items · Print thermal barcode labels',
            icon: Tags,
          }
        : {
            subtitle: 'Item Master · Trade / Retail / Wholesale · Stock & Expiry',
            icon: Package,
          };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Item Master"
        icon={tabMeta.icon}
        subtitle={tabMeta.subtitle}
        actions={
          activeTab === 'items' ? (
            <>
              {(can('products.create') || can('products.edit')) && (
                <Button type="button" size="sm" onClick={handleSave} disabled={saving}>
                  {saving ? (
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4 mr-1.5" />
                  )}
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
            </>
          ) : null
        }
      />

      {(showMaster || showRates || showLabels) && (
        <HubTabBar
          tabs={[
            ...(showMaster
              ? [
                  {
                    id: 'items',
                    label: 'Master',
                    icon: Package,
                    hint: 'Create / edit items · stock, expiry, trade & retail',
                  },
                ]
              : []),
            ...(showRates
              ? [
                  {
                    id: 'rates',
                    label: 'Price List',
                    icon: ListOrdered,
                    hint: 'Bulk update cost, selling and wholesale rates',
                  },
                ]
              : []),
            ...(showLabels
              ? [
                  {
                    id: 'labels',
                    label: 'Labels',
                    icon: Tags,
                    hint: 'Select items and print thermal barcode labels',
                  },
                ]
              : []),
          ]}
          value={activeTab}
          onChange={(id) => setTab(id as 'items' | 'rates' | 'labels')}
        />
      )}

      {activeTab === 'rates' ? (
        <PriceListPanel />
      ) : activeTab === 'labels' ? (
        <LabelsPanel />
      ) : (
        <>
      {/* Entry form panel */}
      <SectionPanel
        tone={selectedId ? 'edit' : 'inbound'}
        title={selectedId ? `Editing: ${selected?.name || ''}` : 'New Item Entry'}
        icon={Package}
        className="shadow-sm"
        headerRight={
          selectedId ? (
            <Badge variant="secondary" className="ml-2 normal-case font-normal">
              Edit Mode
            </Badge>
          ) : null
        }
        bodyClassName="p-3 space-y-3"
      >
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
            <SetupField
              label="Reorder level"
              hint={`Alert when stock is at or below this — shop default ${defaultReorderLevel} units`}
              {...getLowStockCounterProps(form.reorderLevel)}
            >
              <Input
                type="number"
                min="0"
                max={500}
                value={form.reorderLevel}
                onChange={(e) => setField('reorderLevel', e.target.value)}
                className="h-9"
              />
            </SetupField>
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
                onChange={(e) => setField('expiryDate', toDateInputValue(e.target.value))}
                className="h-9"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
            <Field label="Remarks">
              <Input
                value={form.description}
                onChange={(e) => setField('description', e.target.value)}
                placeholder="Optional remarks"
                className="h-9"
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
      </SectionPanel>

      {/* List toolbar */}
      <div className="shrink-0 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(0);
            }}
            placeholder="Search by name, item code, barcode, company..."
            className="h-9 pl-9"
          />
        </div>
        <Select
          value={categoryFilter}
          onValueChange={(value) => {
            setCategoryFilter(value);
            setPage(0);
          }}
        >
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
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          onClick={refreshList}
          disabled={listLoading}
          title="Refresh list"
        >
          <RefreshCw className={cn('h-4 w-4', listLoading && 'animate-spin')} />
        </Button>
        <div className="text-xs text-muted-foreground sm:text-right whitespace-nowrap px-1">
          {listLoading && total === 0 ? (
            'Loading…'
          ) : total === 0 ? (
            '0 items'
          ) : (
            <>
              Showing{' '}
              <span className="font-semibold text-foreground">
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)}
              </span>{' '}
              of <span className="font-semibold text-foreground">{total}</span>
            </>
          )}
        </div>
      </div>

      {listError && (
        <ListErrorBanner message={listError} onRetry={refreshList} />
      )}

      {/* Dense item grid — fills leftover height; rows scroll; pager stays visible */}
      <div className="min-h-0 flex-1 flex flex-col rounded-md border overflow-hidden bg-card relative">
        {listLoading && <ListLoadingOverlay />}
        <div className="app-h-scroll min-h-0 flex-1">
          <Table className="min-w-[640px]">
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
              {pageItems.length === 0 && !listLoading ? (
                <ListEmptyRow
                  colSpan={canViewCostPrice ? 10 : 9}
                  message={
                    listError
                      ? 'Could not load items.'
                      : searchTerm.trim() || categoryFilter !== 'all'
                        ? 'No items match your search.'
                        : 'No items in master. Fill the form above and press Save.'
                  }
                />
              ) : (
                pageItems.map((product) => {
                  const low = isLowStockItem(product);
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

        {total > 0 && (
          <div className="shrink-0 flex items-center justify-between gap-2 border-t bg-muted/40 px-2 py-1">
            <span className="text-xs text-muted-foreground">
              Page {page + 1} of {totalPages}
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7"
                disabled={listLoading || page <= 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="h-4 w-4 mr-0.5" />
                Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7"
                disabled={listLoading || page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4 ml-0.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <HotkeyBar hint="Item Master">
        <Hotkey keys="F2" label="Name Focus" />
        <Hotkey keys="F8" label="Clear" />
        <Hotkey keys="F9" label="Save / Update" />
        <Hotkey keys="Click" label="Load item" />
      </HotkeyBar>
        </>
      )}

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
