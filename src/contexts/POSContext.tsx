import { getErrorMessage } from '@/lib/errors';
import React, {
  createContext,
  useContext,
  ReactNode,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import { Product, Customer, Invoice, ProductReturn, Supplier, Purchase, PurchaseItem } from '@/types/pos';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { createAfterDemoMutex } from '@/lib/demoCleared';
import {
  deductTabletsFromProductCopy,
  resolvePackQty,
  restoreTabletsToProductCopy,
  saleQtyToTablets,
} from '@/lib/looseStock';

export type SyncStatus = 'idle' | 'saving' | 'saved' | 'error';

export type POSDataKey = 'products' | 'customers' | 'suppliers' | 'invoices' | 'returns' | 'purchases';

interface POSContextType {
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  invoices: Invoice[];
  returns: ProductReturn[];
  purchases: Purchase[];
  loading: boolean;
  syncStatus: SyncStatus;
  syncMessage: string;
  clearSyncStatus: () => void;
  addProduct: (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateProduct: (id: string, product: Partial<Product>) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  addCustomer: (
    customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<Customer>;
  updateCustomer: (id: string, customer: Partial<Customer>) => Promise<Customer>;
  deleteCustomer: (id: string) => Promise<void>;
  addSupplier: (supplier: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateSupplier: (id: string, supplier: Partial<Supplier>) => Promise<void>;
  deleteSupplier: (id: string) => Promise<void>;
  addInvoice: (
    invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>
  ) => Promise<{ invoiceNumber: string; id: string; items?: Invoice['items'] }>;
  updateInvoice: (id: string, invoice: Partial<Invoice>) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  addReturn: (data: {
    invoiceId: string;
    items: {
      productId: string;
      productName: string;
      quantity: number;
      lineId?: string;
      lineIndex?: number;
    }[];
    notes?: string;
  }) => Promise<{ returnNumber: string; id: string }>;
  deleteReturn: (id: string) => Promise<void>;
  addPurchase: (data: {
    supplierId?: string;
    supplierName: string;
    items: PurchaseItem[];
    subtotal: number;
    discount: number;
    total: number;
    notes?: string;
    paidAmount?: number;
    dueDate?: string;
    payMethod?: string;
  }) => Promise<{ purchaseNumber: string; id: string }>;
  deletePurchase: (id: string) => Promise<void>;
  /** Full reload of core + any already-loaded lazy sets */
  refreshData: () => Promise<void>;
  /** Lazy-load datasets the current page needs (no-op if already loaded, unless force) */
  ensureLoaded: (keys: POSDataKey[], force?: boolean) => Promise<void>;
  mergeProducts: (items: Product[], opts?: { overwriteStock?: boolean }) => void;
  /** Drop a product from the in-memory cache (after server delete). */
  removeProduct: (id: string) => void;
  patchProductStock: (deltas: { productId: string; delta: number; looseDelta?: number }[]) => void;
  /** Apply absolute stock snapshots from the server (preferred after adjust/count). */
  applyProductStocks: (updates: { id: string; stock: number; looseQty?: number }[]) => void;
}

const POSContext = createContext<POSContextType | undefined>(undefined);

export function POSProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [returns, setReturns] = useState<ProductReturn[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const loadedRef = useRef<Set<POSDataKey>>(new Set());
  const savedTimerRef = useRef<number | null>(null);
  /** Product ids with optimistic stock — lookup merge must not overwrite until server refresh. */
  const optimisticStockIdsRef = useRef(new Set<string>());

  const markLoaded = (key: POSDataKey) => {
    loadedRef.current.add(key);
  };

  const flashSaved = (message: string) => {
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    setSyncStatus('saved');
    setSyncMessage(message);
    savedTimerRef.current = window.setTimeout(() => {
      setSyncStatus('idle');
      setSyncMessage('');
    }, 2500);
  };

  const setSyncError = (message: string) => {
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    setSyncStatus('error');
    setSyncMessage(message);
  };

  const clearSyncStatus = useCallback(() => {
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    setSyncStatus('idle');
    setSyncMessage('');
  }, []);

  const fetchProducts = useCallback(async () => {
    try {
      setProducts((await api.getProducts()) as Product[]);
      markLoaded('products');
    } catch {
      setProducts([]);
    }
  }, []);

  const fetchCustomers = useCallback(async () => {
    try {
      setCustomers((await api.getCustomers()) as Customer[]);
      markLoaded('customers');
    } catch {
      setCustomers([]);
    }
  }, []);

  const fetchSuppliers = useCallback(async () => {
    try {
      setSuppliers((await api.getSuppliers()) as Supplier[]);
      markLoaded('suppliers');
    } catch {
      setSuppliers([]);
    }
  }, []);

  const fetchInvoices = useCallback(async () => {
    try {
      setInvoices((await api.getInvoices()) as Invoice[]);
      markLoaded('invoices');
    } catch {
      setInvoices([]);
    }
  }, []);

  const fetchReturns = useCallback(async () => {
    try {
      setReturns((await api.getReturns()) as ProductReturn[]);
      markLoaded('returns');
    } catch {
      setReturns([]);
    }
  }, []);

  const fetchPurchases = useCallback(async () => {
    try {
      const data = await api.getPurchases();
      setPurchases((Array.isArray(data) ? data : data?.items ?? []) as Purchase[]);
      markLoaded('purchases');
    } catch {
      setPurchases([]);
    }
  }, []);

  const loaders: Record<POSDataKey, () => Promise<void>> = {
    products: fetchProducts,
    customers: fetchCustomers,
    suppliers: fetchSuppliers,
    invoices: fetchInvoices,
    returns: fetchReturns,
    purchases: fetchPurchases,
  };

  const ensureLoaded = useCallback(
    async (keys: POSDataKey[], force = false) => {
      if (!user) return;
      const jobs = keys
        .filter((k) => force || !loadedRef.current.has(k))
        .map((k) => loaders[k]());
      if (jobs.length) await Promise.all(jobs);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, fetchProducts, fetchCustomers, fetchSuppliers, fetchInvoices, fetchReturns, fetchPurchases]
  );

  /**
   * Startup lean load: customers only.
   * Products / invoices / purchases / etc. load when a page calls ensureLoaded.
   * Already-loaded lazy sets refresh if previously opened this session.
   */
  const refreshData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const core: POSDataKey[] = ['customers'];
    const extra = (
      ['products', 'suppliers', 'invoices', 'returns', 'purchases'] as POSDataKey[]
    ).filter((k) => loadedRef.current.has(k));
    await Promise.all([...core, ...extra].map((k) => loaders[k]()));
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, fetchProducts, fetchCustomers, fetchSuppliers, fetchInvoices, fetchReturns, fetchPurchases]);

  useEffect(() => {
    if (user) {
      refreshData();
    } else {
      loadedRef.current.clear();
      setProducts([]);
      setCustomers([]);
      setSuppliers([]);
      setInvoices([]);
      setReturns([]);
      setPurchases([]);
      setLoading(false);
      setSyncStatus('idle');
      setSyncMessage('');
    }
  }, [user, refreshData]);

  useEffect(() => {
    const onCatalogChanged = () => {
      if (!user) return;
      void ensureLoaded(
        ['products', 'customers', 'suppliers', 'invoices', 'returns', 'purchases'],
        true
      );
    };
    window.addEventListener('pos-catalog-changed', onCatalogChanged);
    return () => window.removeEventListener('pos-catalog-changed', onCatalogChanged);
  }, [user, ensureLoaded]);

  const mergeProducts = useCallback((items: Product[], opts?: { overwriteStock?: boolean }) => {
    if (!items.length) return;
    setProducts((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]));
      for (const item of items) {
        const existing = map.get(item.id);
        const keepStock =
          !opts?.overwriteStock && existing && optimisticStockIdsRef.current.has(item.id);
        if (keepStock) {
          map.set(item.id, {
            ...item,
            stock: existing.stock,
            looseQty: existing.looseQty ?? 0,
          });
        } else {
          map.set(item.id, item);
        }
      }
      return Array.from(map.values());
    });
    markLoaded('products');
  }, []);

  const applyInvoiceStockChange = useCallback(
    (items: Invoice['items'], mode: 'deduct' | 'restore') => {
      if (!items.length) return;
      setProducts((prev) => {
        const map = new Map(prev.map((p) => [p.id, p]));
        for (const item of items) {
          if (!item.productId || !item.quantity) continue;
          const existing = map.get(item.productId);
          if (!existing) continue;
          const pack = resolvePackQty(existing) || Number(item.unitsPerPack) || 0;
          const saleUnit = item.saleUnit || (pack > 1 ? 'loose' : 'strip');
          if (pack > 1) {
            const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
            const updated =
              mode === 'deduct'
                ? deductTabletsFromProductCopy(existing, tablets, pack)
                : restoreTabletsToProductCopy(existing, tablets, pack);
            map.set(item.productId, updated);
          } else {
            const delta = (mode === 'deduct' ? -1 : 1) * Math.abs(item.quantity);
            map.set(item.productId, {
              ...existing,
              stock: Math.max(0, existing.stock + delta),
            });
          }
        }
        return Array.from(map.values());
      });
    },
    []
  );

  const removeProduct = useCallback((id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const patchProductStock = useCallback(
    (deltas: { productId: string; delta: number; looseDelta?: number }[]) => {
      if (!deltas.length) return;
      const byId = new Map(deltas.map((d) => [d.productId, d]));
      setProducts((prev) =>
        prev.map((p) => {
          const d = byId.get(p.id);
          if (!d) return p;
          let stock = Math.max(0, (Number(p.stock) || 0) + d.delta);
          let looseQty = Math.max(0, (Number(p.looseQty) || 0) + (d.looseDelta ?? 0));
          const pack = resolvePackQty(p);
          if (pack && pack > 1) {
            stock += Math.floor(looseQty / pack);
            looseQty = looseQty % pack;
          }
          return { ...p, stock, looseQty };
        })
      );
    },
    []
  );

  const applyProductStocks = useCallback(
    (updates: { id: string; stock: number; looseQty?: number }[]) => {
      if (!updates.length) return;
      const byId = new Map(updates.map((u) => [u.id, u]));
      setProducts((prev) =>
        prev.map((p) => {
          const u = byId.get(p.id);
          if (!u) return p;
          return {
            ...p,
            stock: Math.max(0, Number(u.stock) || 0),
            looseQty: u.looseQty != null ? Math.max(0, Number(u.looseQty) || 0) : p.looseQty,
          };
        })
      );
    },
    []
  );

  const addProduct = async (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => {
    setSyncStatus('saving');
    setSyncMessage('Saving product…');
    try {
      const created = await createAfterDemoMutex(
        () =>
          api.createProduct({
            name: product.name,
            sku: product.sku,
            barcode: product.barcode,
            barcodeAlt: product.barcodeAlt,
            unit: product.unit,
            company: product.company,
            costPrice: product.costPrice,
            sellingPrice: product.sellingPrice,
            wholesalePrice: product.wholesalePrice,
            stock: product.stock,
            reorderLevel: product.reorderLevel,
            maxStock: product.maxStock,
            category: product.category,
            description: product.description,
            batchNo: product.batchNo,
            expiryDate: product.expiryDate ?? null,
          }) as Promise<Product>,
        toast
      );
      mergeProducts([created]);
      flashSaved('Product saved');
    } catch (e) {
      setSyncError(getErrorMessage(e, 'Save failed'));
      throw e;
    }
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    setSyncStatus('saving');
    setSyncMessage('Updating product…');
    try {
      const payload: Parameters<typeof api.updateProduct>[1] = {};
      if (updates.name !== undefined) payload.name = updates.name;
      if (updates.sku !== undefined) payload.sku = updates.sku;
      if (updates.barcode !== undefined) payload.barcode = updates.barcode;
      if (updates.barcodeAlt !== undefined) payload.barcodeAlt = updates.barcodeAlt;
      if (updates.unit !== undefined) payload.unit = updates.unit;
      if (updates.company !== undefined) payload.company = updates.company;
      if (updates.costPrice !== undefined) payload.costPrice = updates.costPrice;
      if (updates.sellingPrice !== undefined) payload.sellingPrice = updates.sellingPrice;
      if (updates.wholesalePrice !== undefined) payload.wholesalePrice = updates.wholesalePrice;
      if (updates.stock !== undefined) payload.stock = updates.stock;
      if (updates.reorderLevel !== undefined) payload.reorderLevel = updates.reorderLevel;
      if (updates.maxStock !== undefined) payload.maxStock = updates.maxStock;
      if (updates.category !== undefined) payload.category = updates.category;
      if (updates.description !== undefined) payload.description = updates.description;
      if (updates.batchNo !== undefined) payload.batchNo = updates.batchNo;
      if (updates.expiryDate !== undefined) payload.expiryDate = updates.expiryDate;
      const updated = (await api.updateProduct(id, payload)) as Product;
      mergeProducts([updated]);
      flashSaved('Product updated');
    } catch (e) {
      setSyncError(getErrorMessage(e, 'Update failed'));
      throw e;
    }
  };

  const deleteProduct = async (id: string) => {
    await api.deleteProduct(id);
    removeProduct(id);
  };

  const addCustomer = async (
    customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<Customer> => {
    const created = await createAfterDemoMutex(
      () =>
        api.createCustomer({
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
          address: customer.address,
          notes: customer.notes,
          openingBalance: customer.openingBalance,
        }) as Promise<Customer>,
      toast
    );
    setCustomers((prev) => {
      const others = prev.filter((c) => c.id !== created.id);
      return [created, ...others];
    });
    markLoaded('customers');
    return created;
  };

  const updateCustomer = async (
    id: string,
    updates: Partial<Customer>
  ): Promise<Customer> => {
    const updated = (await api.updateCustomer(id, {
      name: updates.name,
      email: updates.email,
      phone: updates.phone,
      address: updates.address,
      notes: updates.notes,
      openingBalance: updates.openingBalance,
    })) as Customer;
    setCustomers((prev) => prev.map((c) => (c.id === id ? { ...c, ...updated } : c)));
    return updated;
  };

  const deleteCustomer = async (id: string) => {
    await api.deleteCustomer(id);
    setCustomers((prev) => prev.filter((c) => c.id !== id));
  };

  const addSupplier = async (supplier: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>) => {
    await createAfterDemoMutex(
      () =>
        api.createSupplier({
          name: supplier.name,
          phone: supplier.phone,
          email: supplier.email,
          address: supplier.address,
          company: supplier.company,
          notes: supplier.notes,
          openingBalance: supplier.openingBalance,
        }),
      toast
    );
    await fetchSuppliers();
  };

  const updateSupplier = async (id: string, updates: Partial<Supplier>) => {
    await api.updateSupplier(id, {
      name: updates.name,
      phone: updates.phone,
      email: updates.email,
      address: updates.address,
      company: updates.company,
      notes: updates.notes,
      openingBalance: updates.openingBalance,
    });
    await fetchSuppliers();
  };

  const deleteSupplier = async (id: string) => {
    await api.deleteSupplier(id);
    await fetchSuppliers();
  };

  const addInvoice = async (
    invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>
  ): Promise<{ invoiceNumber: string; id: string; items?: Invoice['items'] }> => {
    const productIds = [...new Set(invoice.items.map((item) => item.productId).filter(Boolean))];
    for (const id of productIds) optimisticStockIdsRef.current.add(id);

    applyInvoiceStockChange(invoice.items, 'deduct');
    setSyncStatus('saving');
    setSyncMessage('Saving bill…');

    try {
      const data = await api.createInvoice({
        customerId: invoice.customerId || undefined,
        customerName: invoice.customerName,
        items: invoice.items,
        subtotal: invoice.subtotal,
        discount: invoice.discount,
        tax: invoice.tax ?? 0,
        total: invoice.total,
        profit: invoice.profit,
        paymentMethod: invoice.paymentMethod,
        cashAmount: invoice.cashAmount,
        cardAmount: invoice.cardAmount,
        creditAmount: invoice.creditAmount,
        bankAmount: invoice.bankAmount,
        chequeAmount: invoice.chequeAmount,
        jazzcashAmount: invoice.jazzcashAmount,
        easypaisaAmount: invoice.easypaisaAmount,
        salesman: invoice.salesman,
        notes: invoice.notes,
        managerOverridePin: (invoice as { managerOverridePin?: string }).managerOverridePin,
      });

      if (productIds.length) {
        try {
          const refreshed = await Promise.all(
            productIds.map((id) => api.getProduct(id) as Promise<Product>)
          );
          mergeProducts(refreshed.filter(Boolean), { overwriteStock: true });
        } catch {
          // Keep optimistic stock if refresh fails — next lookup fetch will reconcile.
        }
      }

      if (loadedRef.current.has('invoices')) {
        const created: Invoice = {
          ...invoice,
          id: data.id,
          invoiceNumber: data.invoiceNumber,
          createdAt: new Date().toISOString(),
        };
        setInvoices((prev) => [created, ...prev]);
      }

      flashSaved(`Bill ${data.invoiceNumber} saved`);
      return {
        invoiceNumber: data.invoiceNumber,
        id: data.id,
        items: Array.isArray(data.items) ? data.items : undefined,
      };
    } catch (e) {
      applyInvoiceStockChange(invoice.items, 'restore');
      setSyncError(getErrorMessage(e, 'Bill save failed'));
      throw e;
    } finally {
      for (const id of productIds) optimisticStockIdsRef.current.delete(id);
    }
  };

  const updateInvoice = async (id: string, updates: Partial<Invoice>) => {
    console.log('Update invoice not implemented', id, updates);
  };

  const deleteInvoice = async (id: string) => {
    setSyncStatus('saving');
    setSyncMessage('Deleting bill…');
    try {
      const result = (await api.deleteInvoice(id)) as { products?: Product[] };
      setInvoices((prev) => prev.filter((inv) => inv.id !== id));
      if (Array.isArray(result?.products) && result.products.length) {
        mergeProducts(result.products as Product[], { overwriteStock: true });
      }
      flashSaved('Bill deleted');
    } catch (e) {
      setSyncError(getErrorMessage(e, 'Delete failed'));
      throw e;
    }
  };

  const addReturn = async (data: {
    invoiceId: string;
    items: {
      productId: string;
      productName: string;
      quantity: number;
      lineId?: string;
      lineIndex?: number;
    }[];
    notes?: string;
  }): Promise<{ returnNumber: string; id: string }> => {
    setSyncStatus('saving');
    setSyncMessage('Saving return…');
    try {
      const result = await api.createReturn(data);
      const jobs: Promise<void>[] = [fetchReturns(), fetchProducts()];
      if (loadedRef.current.has('invoices')) jobs.push(fetchInvoices());
      await Promise.all(jobs);
      flashSaved(`Return ${result.returnNumber} saved`);
      return { returnNumber: result.returnNumber, id: result.id };
    } catch (e) {
      setSyncError(getErrorMessage(e, 'Return failed'));
      throw e;
    }
  };

  const deleteReturn = async (id: string) => {
    await api.deleteReturn(id);
    await Promise.all([fetchReturns(), fetchProducts()]);
  };

  const addPurchase = async (data: {
    supplierId?: string;
    supplierName: string;
    items: PurchaseItem[];
    subtotal: number;
    discount: number;
    total: number;
    notes?: string;
    paidAmount?: number;
    dueDate?: string;
    payMethod?: string;
  }): Promise<{ purchaseNumber: string; id: string }> => {
    setSyncStatus('saving');
    setSyncMessage('Saving purchase…');
    try {
      const result = await api.createPurchase(data);
      await Promise.all([fetchPurchases(), fetchProducts(), fetchSuppliers()]);
      flashSaved(`Purchase ${result.purchaseNumber} saved`);
      return { purchaseNumber: result.purchaseNumber, id: result.id };
    } catch (e) {
      setSyncError(getErrorMessage(e, 'Purchase failed'));
      throw e;
    }
  };

  const deletePurchase = async (id: string) => {
    await api.deletePurchase(id);
    await Promise.all([fetchPurchases(), fetchProducts(), fetchSuppliers()]);
  };

  return (
    <POSContext.Provider
      value={{
        products,
        customers,
        suppliers,
        invoices,
        returns,
        purchases,
        loading,
        syncStatus,
        syncMessage,
        clearSyncStatus,
        addProduct,
        updateProduct,
        deleteProduct,
        addCustomer,
        updateCustomer,
        deleteCustomer,
        addSupplier,
        updateSupplier,
        deleteSupplier,
        addInvoice,
        updateInvoice,
        deleteInvoice,
        addReturn,
        deleteReturn,
        addPurchase,
        deletePurchase,
        refreshData,
        ensureLoaded,
        mergeProducts,
        removeProduct,
        patchProductStock,
        applyProductStocks,
      }}
    >
      {children}
    </POSContext.Provider>
  );
}

export function usePOS() {
  const context = useContext(POSContext);
  if (context === undefined) {
    throw new Error('usePOS must be used within a POSProvider');
  }
  return context;
}
