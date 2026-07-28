import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useShopLocale } from '@/hooks/useShopLocale';
import { normalizeModelKeyClient } from '@/lib/posMobile';
import { resolvePackQty } from '@/lib/looseStock';
import { Product, type ProductBatch } from '@/types/pos';
import { api } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';
import {
  EMPTY_FORM,
  FormState,
  PAGE_SIZE,
  isStripSaleUnit,
  productToForm,
  toDateInputValue,
} from './productsShared';

export type ProductsMasterMode = 'retail' | 'mobile';

export function useProductsMaster(mode: ProductsMasterMode = 'retail') {
  const isMobileMode = mode === 'mobile';
  const { mergeProducts, removeProduct } = usePOS();
  const { can, canViewCostPrice, canAccessPage } = usePermissions();
  const {
    defaultReorderLevel,
    showBatchExpiry: localeShowBatchExpiry,
    shopType,
    currency,
    isProductLowStock: isLowStockItem,
    todayKey,
    formatMoney,
  } = useShopLocale();
  const isPharmacy = shopType === 'pharmacy';
  const showBatchExpiry = isMobileMode ? false : localeShowBatchExpiry;
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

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
  const [typeFilter, setTypeFilter] = useState<'all' | 'phone' | 'accessory'>('all');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
      ...categoryChoices.map((c) => ({ value: c, label: c })),
    ],
    [categoryChoices]
  );

  const selected =
    selectedProduct || (selectedId ? pageItems.find((p) => p.id === selectedId) || null : null);
  const multiBatch = !isMobileMode && showBatchExpiry && batches.length > 1;
  const batchStockLocked =
    !isMobileMode &&
    showBatchExpiry &&
    (batches.length > 0 || batchesLoadFailed || batchesLoading);
  const batchesInStock = useMemo(
    () => batches.filter((b) => b.quantity > 0 || (Number(b.looseQty) || 0) > 0),
    [batches]
  );

  const loadBatches = useCallback(
    async (productId: string) => {
      if (isMobileMode || !showBatchExpiry) {
        setBatches([]);
        setBatchesLoadFailed(false);
        return;
      }
      setBatchesLoading(true);
      setBatchesLoadFailed(false);
      try {
        const rows = (await api.getProductBatches(productId)) as ProductBatch[];
        setBatches(Array.isArray(rows) ? rows : []);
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
    },
    [isMobileMode, showBatchExpiry, toast]
  );

  useEffect(() => {
    if (defaultReorderAppliedRef.current) return;
    defaultReorderAppliedRef.current = true;
    setForm((prev) =>
      selectedId ? prev : { ...prev, reorderLevel: String(defaultReorderLevel) }
    );
  }, [defaultReorderLevel, selectedId]);

  useEffect(() => {
    if (isMobileMode || !selectedId || !showBatchExpiry) {
      setBatches([]);
      setBatchesLoadFailed(false);
      return;
    }
    void loadBatches(selectedId);
  }, [selectedId, showBatchExpiry, loadBatches, isMobileMode]);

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
      /* keep previous */
    }
  }, []);

  const loadCompanies = useCallback(async () => {
    try {
      setCompanies(await api.getProductCompanies());
    } catch {
      /* keep previous */
    }
  }, []);

  const loadPage = useCallback(
    async (nextPage: number, q: string, category: string, itemType: 'all' | 'phone' | 'accessory') => {
      const reqId = ++requestIdRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const result = await api.getProductsPage({
          q: q.trim() || undefined,
          category: category !== 'all' ? category : undefined,
          type: isMobileMode && itemType !== 'all' ? itemType : undefined,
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
        setListError(getErrorMessage(error, 'Failed to load items'));
        setPageItems([]);
        setTotal(0);
      } finally {
        if (reqId === requestIdRef.current) setListLoading(false);
      }
    },
    [mergeProducts, isMobileMode]
  );

  useEffect(() => {
    void loadCategories();
    void loadCompanies();
  }, [loadCategories, loadCompanies]);

  useEffect(() => {
    if (categoryFilter === 'all' || categoryChoices.length === 0) return;
    if (categoryChoices.includes(categoryFilter)) return;
    const match = categoryChoices.find(
      (c) => c.toLowerCase() === categoryFilter.toLowerCase()
    );
    if (match) setCategoryFilter(match);
  }, [categoryChoices, categoryFilter]);

  useEffect(() => {
    const delay = searchTerm.trim() ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, searchTerm, categoryFilter, typeFilter);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [page, searchTerm, categoryFilter, typeFilter, loadPage]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleClear = () => {
    setSelectedId(null);
    setSelectedProduct(null);
    setBatches([]);
    setBatchesLoadFailed(false);
    setForm({ ...EMPTY_FORM, reorderLevel: String(defaultReorderLevel) });
  };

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
      /* keep list row */
    }
  };

  const refreshList = () => {
    void loadCategories();
    void loadCompanies();
    void loadPage(page, searchTerm, categoryFilter, typeFilter);
  };

  const buildPayload = useCallback(() => {
    const name = form.name.trim();
    const sku = form.sku.trim();
    if (!name || !sku) {
      toast({ title: 'Item Name and Item Code required', variant: 'destructive' });
      return null;
    }
    const trade = parseFloat(form.costPrice) || 0;
    const retail = parseFloat(form.sellingPrice) || 0;
    const wholesale = isMobileMode ? 0 : parseFloat(form.wholesalePrice) || 0;
    const stock = parseInt(form.stock, 10);
    const reorder = parseInt(form.reorderLevel, 10);
    const maxStock = isMobileMode ? 0 : parseInt(form.maxStock, 10);
    if ((canViewCostPrice && (trade < 0 || wholesale < 0)) || retail < 0) {
      toast({ title: 'Prices cannot be negative', variant: 'destructive' });
      return null;
    }

    const stripMode =
      !isMobileMode && !form.trackImei && isStripSaleUnit(form.unit || 'Pcs');
    let unitsPerPack: number | undefined;
    let looseQty = 0;
    let packSize = form.packSize.trim() || undefined;

    if (!form.trackImei && !batchStockLocked) {
      if (Number.isNaN(stock) || stock < 0) {
        toast({ title: 'Invalid Qty on Hand', variant: 'destructive' });
        return null;
      }
    }

    if (stripMode) {
      const parsedPack = parseInt(form.unitsPerPack, 10);
      const fromLabel = resolvePackQty({
        unit: form.unit,
        packSize: form.packSize,
        unitsPerPack: 0,
      });
      unitsPerPack =
        Number.isFinite(parsedPack) && parsedPack > 1
          ? parsedPack
          : fromLabel && fromLabel > 1
            ? fromLabel
            : 0;

      if (!unitsPerPack || unitsPerPack < 2) {
        toast({
          title: 'Tablets per strip required',
          description: 'Enter tablets per strip (e.g. 10) for Strip / Tablet items.',
          variant: 'destructive',
        });
        return null;
      }

      looseQty = Math.round((parseFloat(form.looseQty) || 0) * 100) / 100;
      if (!batchStockLocked) {
        if (looseQty < 0) {
          toast({ title: 'Loose tablets cannot be negative', variant: 'destructive' });
          return null;
        }
        if (looseQty >= unitsPerPack) {
          toast({
            title: 'Loose qty too high',
            description: `Open tablets must be less than ${unitsPerPack}. Add full strips in Strips on hand.`,
            variant: 'destructive',
          });
          return null;
        }
      }

      if (!packSize) packSize = `${unitsPerPack}'s`;
    }

    if (!isMobileMode && !form.trackImei && !batchStockLocked && showBatchExpiry) {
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

    const unit = form.trackImei ? 'Pcs' : isMobileMode ? 'Pcs' : form.unit || 'Pcs';

    const catalog = {
      name,
      sku: sku.toUpperCase(),
      barcode: form.barcode.trim() || sku.toUpperCase(),
      barcodeAlt: isMobileMode ? '' : form.barcodeAlt.trim(),
      unit,
      company: form.company.trim(),
      genericName: isMobileMode ? '' : form.genericName.trim(),
      packSize: isMobileMode ? undefined : packSize,
      ...(form.trackImei
        ? { unitsPerPack: 0, looseQty: 0 }
        : stripMode && unitsPerPack
          ? {
              unitsPerPack: batchStockLocked
                ? selectedProduct?.unitsPerPack || unitsPerPack
                : unitsPerPack,
              ...(batchStockLocked ? {} : { looseQty }),
            }
          : { unitsPerPack: 0, ...(batchStockLocked ? {} : { looseQty: 0 }) }),
      ...(canViewCostPrice ? { costPrice: trade, wholesalePrice: wholesale } : {}),
      sellingPrice: retail,
      reorderLevel: Number.isNaN(reorder) ? defaultReorderLevel : Math.max(0, reorder),
      maxStock: Number.isNaN(maxStock) ? 0 : Math.max(0, maxStock),
      category: form.category.trim(),
      location: form.location.trim(),
      description: form.description.trim(),
      trackImei: Boolean(form.trackImei),
      modelKey: normalizeModelKeyClient(form.modelKey),
      compatibleModels: form.compatibleModels
        .split(/[,;|]/)
        .map((s) => normalizeModelKeyClient(s))
        .filter(Boolean),
    };

    if (form.trackImei || batchStockLocked) return catalog;

    return {
      ...catalog,
      stock,
      batchNo: isMobileMode ? '' : form.batchNo.trim(),
      expiryDate: isMobileMode ? null : toDateInputValue(form.expiryDate) || null,
    };
  }, [
    form,
    canViewCostPrice,
    batchStockLocked,
    selectedProduct,
    showBatchExpiry,
    defaultReorderLevel,
    toast,
    isMobileMode,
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
        await loadPage(page, searchTerm, categoryFilter, typeFilter);
        void loadBatches(selectedId);
        void loadCategories();
        void loadCompanies();
      } else {
        await api.createProduct(payload);
        toast({ title: 'Item saved', description: payload.name });
        handleClear();
        if (page !== 0) setPage(0);
        else await loadPage(0, searchTerm, categoryFilter, typeFilter);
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
      else await loadPage(nextPage, searchTerm, categoryFilter, typeFilter);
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
  const stripMode = !isMobileMode && !form.trackImei && isStripSaleUnit(form.unit);

  const refreshSelected = useCallback(async () => {
    if (!selectedId) return;
    try {
      const fresh = (await api.getProduct(selectedId)) as Product;
      setSelectedProduct(fresh);
      setForm(productToForm(fresh, defaultReorderLevel));
      mergeProducts([fresh]);
      setPageItems((prev) => prev.map((p) => (p.id === selectedId ? fresh : p)));
    } catch {
      /* ignore */
    }
  }, [selectedId, defaultReorderLevel, mergeProducts]);

  return {
    isPharmacy,
    isMobileMode,
    can,
    canViewCostPrice,
    showBatchExpiry,
    defaultReorderLevel,
    currency,
    isLowStockItem,
    todayKey,
    formatMoney,
    toast,
    showMaster,
    showRates,
    showLabels,
    showImport,
    activeTab,
    setTab,
    form,
    setField,
    selectedId,
    selectedProduct,
    selected,
    searchTerm,
    setSearchTerm,
    categoryFilter,
    setCategoryFilter,
    typeFilter,
    setTypeFilter,
    saving,
    confirmDelete,
    setConfirmDelete,
    pageItems,
    setPageItems,
    total,
    page,
    setPage,
    listLoading,
    listError,
    categories,
    companies,
    categoryChoices,
    categoryFilterOptions,
    batches,
    batchesLoading,
    batchesLoadFailed,
    batchesInStock,
    multiBatch,
    batchStockLocked,
    totalPages,
    trade,
    retail,
    gp,
    stripMode,
    handleClear,
    loadItem,
    refreshList,
    handleSave,
    handleDelete,
    mergeProducts,
    loadBatches,
    savingRef,
    refreshSelected,
  };
}
