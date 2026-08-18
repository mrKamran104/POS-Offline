import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { HubTabBar } from '@/components/HubTabBar';
import { PriceListPanel } from '@/components/products/PriceListPanel';
import { LabelsPanel } from '@/components/products/LabelsPanel';
import { ProductImportPanel } from '@/components/products/ProductImportPanel';
import { ProductSaleHistoryDialog } from '@/components/products/ProductSaleHistoryDialog';
import { ProductMarginDialog } from '@/components/products/ProductMarginDialog';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { isExpiredProduct, parseExpiryLocal } from '@/lib/expiry';
import { shopTypeLabel } from '@/lib/shopType';
import { defaultProductUnit, productUnitOptions } from '@/lib/productUnits';
import {
  formatProductStockLabel,
  isPackSaleUnit,
  isProductOutOfStock,
  resolvePackQty,
  usesStripLooseStock,
} from '@/lib/looseStock';
import { Product, type ProductBatch } from '@/types/pos';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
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
  Upload,
  History,
  Percent,
  Boxes,
} from 'lucide-react';
import { ListLoadingOverlay, ListEmptyRow, ListErrorBanner } from '@/components/list';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { SetupField } from '@/components/setup/SetupForm';
import { FormFieldTip } from '@/components/FormFieldTip';
import { CreatableCombobox } from '@/components/CreatableCombobox';
import { AppSelect } from '@/components/AppSelect';
import { getLowStockCounterProps } from '@/lib/fieldLimits';

const PAGE_SIZE = 50;

type FormState = {
  name: string;
  sku: string;
  barcode: string;
  barcodeAlt: string;
  category: string;
  location: string;
  company: string;
  genericName: string;
  unitsPerPack: string;
  unit: string;
  costPrice: string;
  sellingPrice: string;
  wholesalePrice: string;
  stock: string;
  looseQty: string;
  reorderLevel: string;
  maxStock: string;
  batchNo: string;
  expiryDate: string;
  description: string;
  taxRatePercent: string;
};

const EMPTY_FORM: FormState = {
  name: '',
  sku: '',
  barcode: '',
  barcodeAlt: '',
  category: '',
  location: '',
  company: '',
  genericName: '',
  unitsPerPack: '',
  unit: 'Pcs',
  costPrice: '',
  sellingPrice: '',
  wholesalePrice: '',
  stock: '0',
  looseQty: '0',
  reorderLevel: '10',
  maxStock: '0',
  batchNo: '',
  expiryDate: '',
  description: '',
  taxRatePercent: '',
};

/** Products page — Pack / Loose stock labels for pack-capable items. */
function productStockForProductsPage(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): string {
  const pack = resolvePackQty(product);
  if (usesStripLooseStock(product) && pack) {
    const strips = Number(product.stock) || 0;
    const loose = Number(product.looseQty) || 0;
    const s = Math.max(0, Math.floor(strips));
    const lo = Math.max(0, Math.round(loose * 100) / 100);
    if (s > 0 && lo > 0) return `${s} Pack + ${lo} Loose`;
    if (s > 0) return `${s} Pack`;
    if (lo > 0) return `${lo} Loose`;
    return '0';
  }
  return formatProductStockLabel(product);
}

function formatProductsPageStock(strips: number, loose: number, pack: number, unit = 'Pack'): string {
  if (pack <= 1) return `${Math.max(0, Math.floor(strips))} ${unit}`;
  const s = Math.max(0, Math.floor(strips));
  const lo = Math.max(0, Math.round(loose * 100) / 100);
  if (s > 0 && lo > 0) return `${s} Pack + ${lo} Loose`;
  if (s > 0) return `${s} Pack`;
  if (lo > 0) return `${lo} Loose`;
  return '0';
}

/** List cell: pieces-per-pack label (e.g. 10's). */
function formatPackListLabel(product: Product): string {
  const pack = resolvePackQty(product);
  if (pack && pack > 1) return `${pack}'s`;
  return '—';
}

function productToForm(p: Product, defaultReorder: number): FormState {
  const pack = resolvePackQty(p);
  return {
    name: p.name,
    sku: p.sku,
    barcode: p.barcode || '',
    barcodeAlt: p.barcodeAlt || '',
    category: p.category || '',
    location: p.location || '',
    company: p.company || '',
    genericName: p.genericName || '',
    unitsPerPack: pack && pack > 1 ? String(pack) : '',
    unit: p.unit || 'Pcs',
    costPrice: String(p.costPrice ?? ''),
    sellingPrice: String(p.sellingPrice ?? ''),
    wholesalePrice: String(p.wholesalePrice ?? ''),
    stock: String(p.stock ?? 0),
    looseQty: String(p.looseQty ?? 0),
    reorderLevel: String(p.reorderLevel ?? defaultReorder),
    maxStock: String(p.maxStock ?? 0),
    batchNo: p.batchNo || '',
    expiryDate: toDateInputValue(p.expiryDate),
    description: p.description || '',
    taxRatePercent:
      p.taxRatePercent == null || !Number.isFinite(Number(p.taxRatePercent))
        ? ''
        : String(p.taxRatePercent),
  };
}

/** YYYY-MM-DD for <input type="date"> — never use Date#toISOString (UTC shift). */
function toDateInputValue(expiryDate?: string | null): string {
  if (!expiryDate) return '';
  const m = String(expiryDate).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function formatExpiry(expiryDate?: string | null) {
  const d = parseExpiryLocal(expiryDate);
  if (!d) return '—';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

function Field({
  label,
  required,
  tip,
  trailing,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  tip?: string;
  trailing?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <div className="flex items-center justify-between gap-2 min-h-[16px]">
        <div className="flex items-center gap-1 min-w-0">
          <Label className="text-xs font-semibold text-foreground/80 whitespace-nowrap">
            {label}
            {required ? <span className="text-destructive ml-0.5">*</span> : null}
          </Label>
          {tip ? <FormFieldTip text={tip} /> : null}
        </div>
        {trailing}
      </div>
      {children}
    </div>
  );
}

export default function Products() {
  const { mergeProducts, removeProduct } = usePOS();
  const { can, canViewCostPrice, canViewProfit, canAccessPage } = usePermissions();
  const { formatAmount, defaultReorderLevel, isProductLowStock: isLowStockItem, showBatchExpiry, shopType, todayKey, taxEnabled } =
    useShopLocale();
  const isPharmacy = shopType === 'pharmacy';
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const showMaster = canAccessPage('products');
  const showRates = canAccessPage('priceList');
  const showLabels = canAccessPage('labels');

  const showImport = showMaster && can('products.create');

  const parseTab = (raw: string | null): 'items' | 'rates' | 'labels' | 'import' => {
    if (raw === 'rates' && showRates) return 'rates';
    if (raw === 'labels' && showLabels) return 'labels';
    if (raw === 'import' && showImport) return 'import';
    if (raw === 'items' && showMaster) return 'items';
    if (showMaster) return 'items';
    if (showRates) return 'rates';
    if (showLabels) return 'labels';
    if (showImport) return 'import';
    return 'items';
  };

  const [activeTab, setActiveTab] = useState<'items' | 'rates' | 'labels' | 'import'>(() =>
    parseTab(searchParams.get('tab'))
  );

  useEffect(() => {
    setActiveTab(parseTab(searchParams.get('tab')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, showMaster, showRates, showLabels, showImport]);

  const setTab = (id: 'items' | 'rates' | 'labels' | 'import') => {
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
  const [marginOpen, setMarginOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pageItems, setPageItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchesLoadFailed, setBatchesLoadFailed] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);
  const defaultReorderAppliedRef = useRef(false);
  const savingRef = useRef(false);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const categoryChoices = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of categories) {
      const c = String(raw || '').trim();
      if (!c) continue;
      const key = c.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
    return out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [categories]);

  const categoryFilterOptions = useMemo(
    () => [
      { value: 'all', label: 'All Categories' },
      ...categories.map((c) => ({ value: c, label: c })),
    ],
    [categories],
  );

  const selected =
    selectedProduct ||
    (selectedId ? pageItems.find((p) => p.id === selectedId) || null : null);
  const multiBatch = showBatchExpiry && batches.length > 1;
  const batchesInStock = useMemo(
    () => batches.filter((b) => b.quantity > 0 || (Number(b.looseQty) || 0) > 0),
    [batches]
  );
  /** In-stock batches only — empty batch shells must not lock item master. */
  const batchStockLocked =
    showBatchExpiry && (batchesInStock.length > 0 || batchesLoadFailed || batchesLoading);

  const loadBatches = useCallback(async (productId: string) => {
    if (!showBatchExpiry) {
      setBatches([]);
      setBatchesLoadFailed(false);
      return;
    }
    setBatchesLoading(true);
    setBatchesLoadFailed(false);
    try {
      const rows = (await api.getProductBatches(productId)) as ProductBatch[];
      const list = Array.isArray(rows) ? rows : [];
      setBatches(list);
      setBatchesLoadFailed(false);
    } catch {
      setBatchesLoadFailed(true);
      toast({
        title: 'Could not load batches',
        description: 'Stock fields stay locked until batches load successfully.',
        variant: 'destructive',
      });
    } finally {
      setBatchesLoading(false);
    }
  }, [showBatchExpiry, toast]);

  useEffect(() => {
    if (defaultReorderAppliedRef.current) return;
    defaultReorderAppliedRef.current = true;
    setForm((prev) =>
      selectedId
        ? prev
        : {
            ...prev,
            reorderLevel: String(defaultReorderLevel),
            unit: defaultProductUnit(shopType),
          }
    );
  }, [defaultReorderLevel, selectedId, shopType]);

  useEffect(() => {
    if (!selectedId || !showBatchExpiry) {
      setBatches([]);
      setBatchesLoadFailed(false);
      return;
    }
    void loadBatches(selectedId);
  }, [selectedId, showBatchExpiry, loadBatches]);

  useEffect(() => {
    if (!selectedProduct || !batchStockLocked) return;
    setForm((prev) => ({
      ...prev,
      stock: String(selectedProduct.stock ?? 0),
      looseQty: String(selectedProduct.looseQty ?? 0),
      batchNo: selectedProduct.batchNo || '',
      expiryDate: toDateInputValue(selectedProduct.expiryDate),
    }));
  }, [selectedProduct, batchStockLocked]);

  const loadCategories = useCallback(async () => {
    try {
      setCategories(await api.getProductCategories());
    } catch {
      /* keep previous categories */
    }
  }, []);

  const loadCompanies = useCallback(async () => {
    try {
      setCompanies(await api.getProductCompanies());
    } catch {
      /* keep previous companies */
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
    void loadCompanies();
  }, [loadCategories, loadCompanies]);

  /** Keep filter label in sync when category casing differs from API list. */
  useEffect(() => {
    if (categoryFilter === 'all' || categories.length === 0) return;
    if (categories.includes(categoryFilter)) return;
    const match = categories.find((c) => c.toLowerCase() === categoryFilter.toLowerCase());
    if (match) setCategoryFilter(match);
  }, [categories, categoryFilter]);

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

  const handleClear = useCallback(() => {
    setSelectedId(null);
    setSelectedProduct(null);
    setBatches([]);
    setBatchesLoadFailed(false);
    setForm({
      ...EMPTY_FORM,
      unit: defaultProductUnit(shopType),
      reorderLevel: String(defaultReorderLevel),
    });
    setTimeout(() => nameRef.current?.focus(), 50);
  }, [defaultReorderLevel, shopType]);

  const loadItem = async (product: Product) => {
    setSelectedId(product.id);
    setSelectedProduct(product);
    setForm(productToForm(product, defaultReorderLevel));
    try {
      const fresh = (await api.getProduct(product.id)) as Product;
      setSelectedProduct(fresh);
      setForm(productToForm(fresh, defaultReorderLevel));
      mergeProducts([fresh]);
    } catch {
      /* keep list row data */
    }
  };

  const refreshList = () => {
    void loadCategories();
    void loadCompanies();
    void loadPage(page, searchTerm, categoryFilter);
  };

  const buildPayload = useCallback(() => {
    const name = form.name.trim();
    const sku = form.sku.trim();
    if (!name || !sku) {
      toast({ title: isPharmacy ? 'Medicine name and item code required' : 'Item Name and Item Code required', variant: 'destructive' });
      return null;
    }
    const trade = parseFloat(form.costPrice) || 0;
    const retail = parseFloat(form.sellingPrice) || 0;
    const wholesale = parseFloat(form.wholesalePrice) || 0;
    const stock = parseInt(form.stock, 10);
    const reorder = parseInt(form.reorderLevel, 10);
    const maxStock = parseInt(form.maxStock, 10);
    if (
      (canViewCostPrice && (trade < 0 || (!isPharmacy && wholesale < 0))) ||
      retail < 0
    ) {
      toast({ title: 'Prices cannot be negative', variant: 'destructive' });
      return null;
    }

    const stripMode = isPackSaleUnit(form.unit || 'Pcs');
    let unitsPerPack: number | undefined;
    let looseQty = 0;

    if (!batchStockLocked) {
      if (Number.isNaN(stock) || stock < 0) {
        toast({ title: 'Invalid Qty on Hand', variant: 'destructive' });
        return null;
      }
    }

    if (stripMode) {
      const parsedPack = parseInt(form.unitsPerPack, 10);
      unitsPerPack =
        Number.isFinite(parsedPack) && parsedPack > 1 ? parsedPack : 0;

      if (!unitsPerPack || unitsPerPack < 2) {
        toast({
          title: 'Pieces per pack required',
          description: 'Enter pieces per pack (e.g. 10 tablets or 40 diapers) for Pack items.',
          variant: 'destructive',
        });
        return null;
      }

      looseQty = Math.round((parseFloat(form.looseQty) || 0) * 100) / 100;
      if (!batchStockLocked) {
        if (looseQty < 0) {
          toast({ title: 'Loose pieces cannot be negative', variant: 'destructive' });
          return null;
        }
        if (looseQty >= unitsPerPack) {
          toast({
            title: 'Loose qty too high',
            description: `Open pieces must be less than ${unitsPerPack}. Add full packs in Packs on hand.`,
            variant: 'destructive',
          });
          return null;
        }
      }
    }

    if (!batchStockLocked && showBatchExpiry) {
      const openingStock = stock > 0 || (stripMode && looseQty > 0);
      if (openingStock && !toDateInputValue(form.expiryDate)) {
        toast({
          title: 'Expiry date required',
          description: 'Enter expiry when batch tracking is on and opening stock is entered.',
          variant: 'destructive',
        });
        return null;
      }
      if (openingStock && !form.batchNo.trim()) {
        toast({
          title: 'Batch number required',
          description: 'Enter batch / lot when batch tracking is on and opening stock is entered.',
          variant: 'destructive',
        });
        return null;
      }
    }

    if (batchStockLocked && selectedProduct) {
      const lockedUnit = (selectedProduct.unit || 'Pcs').toLowerCase();
      const nextUnit = (form.unit || 'Pcs').toLowerCase();
      if (lockedUnit !== nextUnit) {
        toast({
          title: 'Unit locked',
          description: 'This item has batch stock — change stock via Purchases or Stock Adjust.',
          variant: 'destructive',
        });
        return null;
      }
    }
    const catalog = {
      name,
      sku: sku.toUpperCase(),
      barcode: form.barcode.trim() || sku.toUpperCase(),
      barcodeAlt: form.barcodeAlt.trim(),
      unit: form.unit || 'Pcs',
      company: form.company.trim(),
      genericName: form.genericName.trim(),
      packSize: stripMode && unitsPerPack ? `${unitsPerPack}'s` : '',
      ...(stripMode && unitsPerPack
        ? {
            unitsPerPack: batchStockLocked
              ? selectedProduct?.unitsPerPack || unitsPerPack
              : unitsPerPack,
            ...(batchStockLocked ? {} : { looseQty }),
          }
        : { unitsPerPack: 0, ...(batchStockLocked ? {} : { looseQty: 0 }) }),
      // Without view.costPrice, omit cost/wholesale so we never wipe DB with 0.
      // Pharmacy has no wholesale UI — omit so we don't overwrite stored wholesale.
      ...(canViewCostPrice
        ? {
            costPrice: trade,
            ...(!isPharmacy ? { wholesalePrice: wholesale } : {}),
          }
        : {}),
      sellingPrice: retail,
      reorderLevel: Number.isNaN(reorder) ? defaultReorderLevel : Math.max(0, reorder),
      maxStock: Number.isNaN(maxStock) ? 0 : Math.max(0, maxStock),
      category: form.category.trim(),
      location: form.location.trim(),
      description: form.description.trim(),
      taxRatePercent: form.taxRatePercent.trim() === '' ? null : Number(form.taxRatePercent),
    };

    if (batchStockLocked) {
      return catalog;
    }

    return {
      ...catalog,
      stock,
      batchNo: form.batchNo.trim(),
      expiryDate: toDateInputValue(form.expiryDate) || null,
    };
  }, [
    form,
    canViewCostPrice,
    batchStockLocked,
    selectedProduct,
    showBatchExpiry,
    defaultReorderLevel,
    toast,
    isPharmacy,
  ]);

  const handleSave = useCallback(async () => {
    if (savingRef.current) return;
    if (!can(selectedId ? 'products.edit' : 'products.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    const payload = buildPayload();
    if (!payload) return;

    savingRef.current = true;
    setSaving(true);
    try {
      if (selectedId) {
        const updated = (await api.updateProduct(selectedId, payload)) as Product;
        mergeProducts([updated]);
        setPageItems((prev) => prev.map((p) => (p.id === selectedId ? updated : p)));
        setSelectedProduct(updated);
        setForm(productToForm(updated, defaultReorderLevel));
        toast({ title: 'Item updated', description: payload.name });
        await loadPage(page, searchTerm, categoryFilter);
        void loadBatches(selectedId);
        void loadCategories();
        void loadCompanies();
      } else {
        const created = (await api.createProduct(payload)) as Product;
        mergeProducts([created]);
        toast({ title: 'Item saved', description: payload.name });
        handleClear();
        if (page !== 0) setPage(0);
        else await loadPage(0, searchTerm, categoryFilter);
        void loadCategories();
        void loadCompanies();
      }
    } catch (error: unknown) {
      toast({
        title: 'Save failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [
    can,
    selectedId,
    buildPayload,
    mergeProducts,
    defaultReorderLevel,
    toast,
    loadPage,
    page,
    searchTerm,
    categoryFilter,
    loadBatches,
    loadCategories,
    loadCompanies,
    handleClear,
  ]);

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
      void loadCompanies();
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
  const stripMode = isPackSaleUnit(form.unit);
  const stripPackPreview = useMemo(() => {
    const parsed = parseInt(form.unitsPerPack, 10);
    return Number.isFinite(parsed) && parsed > 1 ? parsed : 0;
  }, [form.unitsPerPack]);
  const stripStockPreview = useMemo(() => {
    if (!stripMode || stripPackPreview <= 1) return null;
    const strips = parseInt(form.stock, 10) || 0;
    const loose = parseFloat(form.looseQty) || 0;
    return formatProductsPageStock(strips, loose, stripPackPreview, form.unit || 'Pack');
  }, [stripMode, stripPackPreview, form.stock, form.looseQty, form.unit]);

  const expiryRequired = useMemo(() => {
    if (!showBatchExpiry || batchStockLocked) return false;
    const stock = parseInt(form.stock, 10) || 0;
    const loose = parseFloat(form.looseQty) || 0;
    return stock > 0 || (stripMode && loose > 0);
  }, [showBatchExpiry, batchStockLocked, form.stock, form.looseQty, stripMode]);

  const reorderCounter = getLowStockCounterProps(form.reorderLevel);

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
        if (savingRef.current) return;
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab, confirmDelete, handleSave, handleClear]);

  const tabMeta =
    activeTab === 'rates'
      ? {
          subtitle: isPharmacy
            ? 'Bulk update cost · MRP / Retail'
            : 'Bulk update cost · Retail · Wholesale',
          icon: ListOrdered,
        }
      : activeTab === 'labels'
        ? {
            subtitle: isPharmacy
              ? 'Select items · Print shelf labels (batch, expiry, MRP)'
              : showBatchExpiry
                ? 'Select items · Print shelf labels (batch, expiry, price)'
                : 'Select items · Print shelf labels',
            icon: Tags,
          }
        : activeTab === 'import'
          ? {
              subtitle: isPharmacy
                ? 'CSV import · Starter medicine list for new shops'
                : 'CSV import · Starter items for new shops',
              icon: Upload,
            }
          : {
            subtitle: showBatchExpiry
              ? `${shopTypeLabel(shopType)} · Stock, batch & expiry`
              : isPharmacy
                ? `${shopTypeLabel(shopType)} · Trade / MRP`
                : `${shopTypeLabel(shopType)} · Trade / Retail / Wholesale`,
            icon: Package,
          };

  const tableColSpan =
    9 +
    (canViewCostPrice ? 1 : 0) +
    (showBatchExpiry ? 1 : 0) +
    (isPharmacy ? 1 : 0) +
    (!isPharmacy ? 1 : 0);

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Products"
        icon={tabMeta.icon}
        subtitle={tabMeta.subtitle}
        actions={
          activeTab === 'items' ? (
            <>
              {(selectedId ? can('products.edit') : can('products.create')) && (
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
              {selectedId && selected && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setMarginOpen(true)}
                  >
                    <Percent className="h-4 w-4 mr-1.5" />
                    Margin
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setHistoryOpen(true)}
                  >
                    <History className="h-4 w-4 mr-1.5" />
                    Sales
                  </Button>
                  {canAccessPage('stockReport') && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        navigate(
                          `/stock-report?mode=ledger&productId=${encodeURIComponent(selectedId)}`
                        )
                      }
                    >
                      <Boxes className="h-4 w-4 mr-1.5" />
                      Ledger
                    </Button>
                  )}
                </>
              )}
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

      {(showMaster || showRates || showLabels || showImport) && (
        <HubTabBar
          tabs={[
            ...(showMaster
              ? [
                  {
                    id: 'items',
                    label: 'Master',
                    icon: Package,
                  },
                ]
              : []),
            ...(showImport
              ? [
                  {
                    id: 'import',
                    label: 'Import',
                    icon: Upload
                  },
                ]
              : []),
            ...(showRates
              ? [
                  {
                    id: 'rates',
                    label: 'Price List',
                    icon: ListOrdered
                  },
                ]
              : []),
            ...(showLabels
              ? [
                  {
                    id: 'labels',
                    label: 'Labels',
                    icon: Tags
                  },
                ]
              : []),
          ]}
          value={activeTab}
          onChange={(id) => setTab(id as 'items' | 'rates' | 'labels' | 'import')}
        />
      )}

      {activeTab === 'rates' ? (
        <PriceListPanel />
      ) : activeTab === 'labels' ? (
        <LabelsPanel />
      ) : activeTab === 'import' ? (
        <ProductImportPanel />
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
            <Field label={isPharmacy ? 'Medicine Name' : 'Item Name'} required className="col-span-2">
              <Input
                ref={nameRef}
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                placeholder="Item name"
                className="h-9"
              />
            </Field>
            {isPharmacy && (
              <Field label="Generic / salt name" className="col-span-2">
                <Input
                  value={form.genericName}
                  onChange={(e) => setField('genericName', e.target.value)}
                  placeholder="e.g. Paracetamol"
                  className="h-9"
                  maxLength={80}
                />
              </Field>
            )}
            <Field label="Item Code" required>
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
            <Field
              label="Category"
              tip="Pick an existing category or type a new one — saved with the item."
            >
              <CreatableCombobox
                value={form.category}
                onChange={(v) => setField('category', v)}
                options={categoryChoices}
                placeholder={isPharmacy ? 'Medicines, OTC…' : 'Grocery, Household…'}
                clearOptionLabel="No category"
                emptyHint="No categories yet — type a name and tap Add"
              />
            </Field>
            <Field label={isPharmacy ? 'Manufacturer' : 'Company / Brand'}>
              <CreatableCombobox
                value={form.company}
                onChange={(v) => setField('company', v)}
                options={companies}
                placeholder={isPharmacy ? 'Manufacturer name' : 'Company name'}
                clearOptionLabel={isPharmacy ? 'No manufacturer' : 'No company'}
                emptyHint={
                  isPharmacy
                    ? 'No manufacturers yet — type a name and tap Create'
                    : 'No companies yet — type a name and tap Create'
                }
              />
            </Field>
            <Field
              label="Location"
              tip="Shelf / rack / bin where this item is kept (e.g. A-12, Rack 3)."
            >
              <Input
                value={form.location}
                onChange={(e) => setField('location', e.target.value)}
                placeholder="e.g. A-12, Rack 3"
                className="h-9"
                maxLength={40}
              />
            </Field>
            <Field label="Unit" tip={batchStockLocked ? 'Locked while batch stock exists.' : undefined}>
              <AppSelect
                value={form.unit || defaultProductUnit(shopType)}
                onChange={(v) => setField('unit', v)}
                options={productUnitOptions(shopType, form.unit)}
                disabled={batchStockLocked || batchesLoading}
              />
            </Field>

            {stripMode && (
              <Field
                label="Pieces per pack"
                required
                tip={
                  batchStockLocked
                    ? 'Locked while batch stock exists.'
                    : 'Used for Pack / Loose sales. Retail price is for one full pack.'
                }
              >
                <Input
                  type="number"
                  min={2}
                  max={500}
                  step={1}
                  value={form.unitsPerPack}
                  onChange={(e) => setField('unitsPerPack', e.target.value)}
                  placeholder="e.g. 10"
                  className="h-9 tabular-nums"
                  disabled={batchStockLocked || batchesLoading}
                />
              </Field>
            )}

            {canViewCostPrice && (
              <Field label="Trade Price">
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
            <Field label={isPharmacy ? 'MRP / Retail' : 'Retail Price'}>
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
            {taxEnabled && (
              <Field
                label="Sale tax %"
                tip="Blank = shop default. 0 = exempt. Used only when Tax on sale bills is ON."
              >
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.taxRatePercent}
                  onChange={(e) => setField('taxRatePercent', e.target.value)}
                  placeholder="Shop default"
                  className="h-9 tabular-nums"
                />
              </Field>
            )}
            {!isPharmacy && (
              <Field label="Wholesale">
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
            )}
            <Field
              label={stripMode ? 'Packs on hand' : 'Qty on Hand'}
              tip={
                batchStockLocked
                  ? 'Read-only — stock changes via Purchases or Stock Adjust.'
                  : stripMode
                    ? 'Full sealed packs only. Open pieces go in Loose.'
                    : undefined
              }
            >
              <Input
                type="number"
                min="0"
                value={form.stock}
                onChange={(e) => setField('stock', e.target.value)}
                className="h-9"
                disabled={batchStockLocked || batchesLoading}
              />
            </Field>
            {stripMode && (
              <Field
                label="Loose"
                tip={
                  batchStockLocked
                    ? 'Read-only — tracked per batch. Use Purchases or Stock Adjust.'
                    : stripPackPreview > 1
                      ? `Open pieces only — less than ${stripPackPreview} per pack.`
                      : 'Open pieces on the counter (not full packs).'
                }
                trailing={
                  stripStockPreview ? (
                    <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal tabular-nums">
                      {stripStockPreview}
                    </Badge>
                  ) : null
                }
              >
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={form.looseQty}
                  onChange={(e) => setField('looseQty', e.target.value)}
                  className="h-9 tabular-nums"
                  disabled={batchStockLocked || batchesLoading}
                />
              </Field>
            )}
            <SetupField
              label="Reorder level"
              hint={`Low-stock alert at or below this level. Shop default: ${defaultReorderLevel} units.`}
              {...reorderCounter}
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
            <Field label="Max stock" tip="Optional ceiling for planning. 0 = not used.">
              <Input
                type="number"
                min="0"
                value={form.maxStock}
                onChange={(e) => setField('maxStock', e.target.value)}
                placeholder="0 = unused"
                className="h-9"
              />
            </Field>
            {showBatchExpiry && (
              <>
                <Field
                  label={multiBatch ? 'FEFO batch (read-only head)' : 'Batch No.'}
                  required={expiryRequired}
                  tip={
                    batchStockLocked
                      ? 'Read-only — edit batch via Purchases or Stock Adjust.'
                      : expiryRequired
                        ? 'Required when opening stock is entered.'
                        : undefined
                  }
                >
                  <Input
                    value={form.batchNo}
                    onChange={(e) => setField('batchNo', e.target.value)}
                    placeholder="Batch / Lot"
                    className="h-9"
                    disabled={batchStockLocked || batchesLoading}
                  />
                </Field>
                <Field
                  label={multiBatch ? 'FEFO expiry (read-only head)' : 'Expiry Date'}
                  required={expiryRequired}
                  tip={
                    batchStockLocked
                      ? 'Read-only — edit batch via Purchases or Stock Adjust.'
                      : expiryRequired
                        ? 'Required when opening stock is entered.'
                        : undefined
                  }
                >
                  <Input
                    type="date"
                    value={form.expiryDate}
                    onChange={(e) => setField('expiryDate', toDateInputValue(e.target.value))}
                    className="h-9"
                    disabled={batchStockLocked || batchesLoading}
                  />
                </Field>
              </>
            )}
          </div>

          {showBatchExpiry && selectedId && batchStockLocked && batchesLoadFailed && !batchesLoading && (
            <p className="text-[11px] text-muted-foreground rounded-md border bg-muted/20 px-2.5 py-2">
              Batch load failed — stock fields stay locked. Retry by re-selecting the item.
            </p>
          )}

          {showBatchExpiry && selectedId && batchesInStock.length > 0 && (
            <div className="rounded-md border bg-muted/20 p-2.5 space-y-2">
              <div className="flex items-center gap-1">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Batches in stock ({batchesInStock.length}
                  {batches.length > batchesInStock.length
                    ? ` · ${batches.length} total`
                    : ''}
                  )
                </p>
                <FormFieldTip text="POS sells oldest expiry first (FEFO). New batches: Purchases → receive line with batch & expiry." />
              </div>
              <div className="overflow-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-muted-foreground border-b">
                      <th className="py-1 text-left font-semibold">Batch</th>
                      <th className="py-1 text-left font-semibold">Expiry</th>
                      <th className="py-1 text-right font-semibold">Stock</th>
                      {canViewCostPrice && (
                        <th className="py-1 text-right font-semibold hidden sm:table-cell">Cost</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {batchesInStock.map((b) => (
                      <tr key={b.id} className="border-b border-border/40 last:border-0">
                        <td className="py-1 font-mono">{b.batchNo || '—'}</td>
                        <td className="py-1 tabular-nums">{formatExpiry(b.expiryDate) || '—'}</td>
                        <td className="py-1 text-right font-semibold tabular-nums text-[11px] whitespace-nowrap">
                          {productStockForProductsPage({
                            stock: b.quantity,
                            looseQty: b.looseQty ?? 0,
                            unitsPerPack: stripPackPreview > 1 ? stripPackPreview : selected?.unitsPerPack,
                            unit: form.unit,
                          })}
                        </td>
                        {canViewCostPrice && (
                          <td className="py-1 text-right tabular-nums hidden sm:table-cell">
                            {formatAmount(b.costPrice)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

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
                  GP/Unit: {formatAmount(retail - trade)}
                </p>
              </div>
            )}
          </div>
      </SectionPanel>

      {/* List toolbar */}
      <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(0);
            }}
            placeholder={
              isPharmacy
                ? 'Search by name, generic, item code, barcode, manufacturer...'
                : 'Search by name, item code, barcode, company...'
            }
            className="h-9 pl-9"
          />
        </div>
        <AppSelect
          className="h-9 w-full min-w-0 shrink-0 sm:w-[180px] sm:max-w-[180px]"
          variant="filter"
          value={categoryFilter}
          onChange={(value) => {
            setCategoryFilter(value);
            setPage(0);
          }}
          options={categoryFilterOptions}
          placeholder="Category"
        />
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
                <TableHead className="h-9 text-xs font-bold">{isPharmacy ? 'Medicine' : 'Item Name'}</TableHead>
                {isPharmacy && (
                  <TableHead className="h-9 text-xs font-bold hidden xl:table-cell">Generic</TableHead>
                )}
                <TableHead className="h-9 text-xs font-bold hidden lg:table-cell">
                  {isPharmacy ? 'Manufacturer' : 'Company'}
                </TableHead>
                <TableHead className="h-9 text-xs font-bold hidden md:table-cell">Category</TableHead>
                <TableHead className="h-9 text-xs font-bold hidden lg:table-cell">Location</TableHead>
                <TableHead className="h-9 text-xs font-bold text-center">Unit</TableHead>
                <TableHead className="h-9 text-xs font-bold text-center hidden sm:table-cell min-w-[72px]">
                  Pack
                </TableHead>
                <TableHead className="h-9 text-xs font-bold text-right min-w-[92px]">Stock</TableHead>
                {canViewCostPrice && (
                  <TableHead className="h-9 text-xs font-bold text-right hidden sm:table-cell">Trade</TableHead>
                )}
                <TableHead className="h-9 text-xs font-bold text-right">
                  {isPharmacy ? 'MRP' : 'Retail'}
                </TableHead>
                {!isPharmacy && (
                  <TableHead className="h-9 text-xs font-bold text-right hidden xl:table-cell">
                    Wholesale
                  </TableHead>
                )}
                {showBatchExpiry && (
                  <TableHead className="h-9 text-xs font-bold hidden md:table-cell">Expiry</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageItems.length === 0 && !listLoading ? (
                <ListEmptyRow
                  colSpan={tableColSpan}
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
                  const out = isProductOutOfStock(product);
                  const expired = showBatchExpiry && isExpiredProduct(product.expiryDate, todayKey());
                  const packQty = resolvePackQty(product);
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
                      {isPharmacy && (
                        <TableCell className="py-1.5 text-muted-foreground hidden xl:table-cell">
                          {product.genericName || '—'}
                        </TableCell>
                      )}
                      <TableCell className="py-1.5 text-muted-foreground hidden lg:table-cell">
                        {product.company || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 hidden md:table-cell">{product.category || '—'}</TableCell>
                      <TableCell className="py-1.5 font-mono text-xs text-muted-foreground hidden lg:table-cell">
                        {product.location || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 text-center text-xs">{product.unit || 'Pcs'}</TableCell>
                      <TableCell
                        className="py-1.5 text-center text-[11px] tabular-nums text-muted-foreground hidden sm:table-cell"
                        title={packQty && packQty > 1 ? `${packQty} pieces per pack` : undefined}
                      >
                        {formatPackListLabel(product)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'py-1.5 text-right tabular-nums font-semibold text-[11px] leading-tight whitespace-nowrap min-w-[92px]',
                          (low || out) && 'text-destructive'
                        )}
                      >
                        {productStockForProductsPage(product)}
                      </TableCell>
                      {canViewCostPrice && (
                        <TableCell className="py-1.5 text-right tabular-nums text-muted-foreground hidden sm:table-cell">
                          {formatAmount(product.costPrice)}
                        </TableCell>
                      )}
                      <TableCell className="py-1.5 text-right tabular-nums font-medium">
                        {formatAmount(product.sellingPrice)}
                      </TableCell>
                      {!isPharmacy && (
                        <TableCell className="py-1.5 text-right tabular-nums text-muted-foreground hidden xl:table-cell">
                          {formatAmount(product.wholesalePrice ?? 0)}
                        </TableCell>
                      )}
                      {showBatchExpiry && (
                        <TableCell
                          className={cn(
                            'py-1.5 text-xs hidden md:table-cell',
                            expired && 'text-destructive font-medium'
                          )}
                        >
                          {formatExpiry(product.expiryDate)}
                        </TableCell>
                      )}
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

      <HotkeyBar hint="Products">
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
              {selected?.sku}) from Products? This cannot be undone.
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

      <ProductMarginDialog
        product={selected}
        open={marginOpen}
        onOpenChange={setMarginOpen}
        canViewCostPrice={canViewCostPrice}
        canViewProfit={canViewProfit}
        onViewHistory={() => {
          setMarginOpen(false);
          setHistoryOpen(true);
        }}
      />
      <ProductSaleHistoryDialog
        product={selected}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
      />
    </PageShell>
  );
}
