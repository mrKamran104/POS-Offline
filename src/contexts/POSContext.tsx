import { getErrorMessage, isNetworkError } from '@/lib/errors';
import React, { ReactNode, useState, useEffect, useCallback, useRef } from 'react';
import { Product, Customer, Invoice, ProductReturn, Supplier, Purchase, PurchaseItem } from '@/types/pos';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import {
  deductTabletsFromProductCopy,
  resolvePackQty,
  restoreTabletsToProductCopy,
  saleQtyToTablets,
} from '@/lib/looseStock';
import {
  POSContext,
  type POSDataKey,
  type SyncStatus,
} from '@/contexts/posContextBase';

export type { POSDataKey, SyncStatus, POSContextType } from '@/contexts/posContextBase';
export { usePOS } from '@/contexts/posContextBase';

export function POSProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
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

  const refreshProductsByIds = useCallback(
    async (ids: string[]) => {
      const unique = [...new Set(ids.filter(Boolean))];
      if (!unique.length) return;
      try {
        const refreshed = await Promise.all(
          unique.map((id) => api.getProduct(id) as Promise<Product>)
        );
        mergeProducts(
          refreshed.filter(Boolean),
          { overwriteStock: true }
        );
      } catch {
        // leave cache; next lookup will reconcile
      }
    },
    [mergeProducts]
  );

  const refreshCustomerById = useCallback(async (customerId?: string | null) => {
    if (!customerId) return;
    try {
      const row = (await api.getCustomer(customerId)) as Customer;
      if (!row?.id) return;
      setCustomers((prev) => {
        const idx = prev.findIndex((c) => c.id === row.id);
        if (idx < 0) return [...prev, row];
        const next = prev.slice();
        next[idx] = { ...prev[idx], ...row };
        return next;
      });
    } catch {
      // ignore
    }
  }, []);

  const adjustCustomerDue = useCallback((customerId: string | undefined, delta: number) => {
    if (!customerId || Math.abs(delta) < 0.001) return;
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === customerId
          ? { ...c, due: Math.round(((Number(c.due) || 0) + delta) * 100) / 100 }
          : c
      )
    );
  }, []);

  const noteLoadFail = useCallback((label: string, err: unknown) => {
    // Keep prior cache; surface once via sync badge so silent failures are visible.
    setSyncError(getErrorMessage(err, `Could not load ${label}`));
  }, []);

  const fetchProducts = useCallback(async () => {
    try {
      // Seed/refresh a page into the cache — never wipe search-merged SKUs.
      const page = await api.getProductsPage({ limit: 200, offset: 0 });
      const items = page.items as Product[];
      setProducts((prev) => {
        const map = new Map(prev.map((p) => [p.id, p]));
        for (const item of items) {
          const existing = map.get(item.id);
          const keepStock = existing && optimisticStockIdsRef.current.has(item.id);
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
    } catch (e) {
      // Keep previous products — a failed fetch must not wipe stock caps.
      noteLoadFail('products', e);
    }
  }, [noteLoadFail]);

  const fetchCustomers = useCallback(async () => {
    try {
      setCustomers((await api.getCustomers()) as Customer[]);
      markLoaded('customers');
    } catch (e) {
      noteLoadFail('customers', e);
    }
  }, [noteLoadFail]);

  const fetchSuppliers = useCallback(async () => {
    try {
      setSuppliers((await api.getSuppliers()) as Supplier[]);
      markLoaded('suppliers');
    } catch (e) {
      noteLoadFail('suppliers', e);
    }
  }, [noteLoadFail]);

  const fetchInvoices = useCallback(async () => {
    try {
      // Cap context cache — Sale Register pages use paged API themselves.
      const page = await api.getInvoicesPage({ limit: 100, offset: 0 });
      setInvoices(page.items as Invoice[]);
      markLoaded('invoices');
    } catch (e) {
      noteLoadFail('invoices', e);
    }
  }, [noteLoadFail]);

  const fetchReturns = useCallback(async () => {
    try {
      setReturns((await api.getReturns()) as ProductReturn[]);
      markLoaded('returns');
    } catch (e) {
      noteLoadFail('returns', e);
    }
  }, [noteLoadFail]);

  const fetchPurchases = useCallback(async () => {
    try {
      const data = await api.getPurchases({ limit: 100, offset: 0, paged: true });
      setPurchases((Array.isArray(data) ? data : data?.items ?? []) as Purchase[]);
      markLoaded('purchases');
    } catch (e) {
      noteLoadFail('purchases', e);
    }
  }, [noteLoadFail]);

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
      const created = (await api.createProduct({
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
          })) as Product;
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
    const created = (await api.createCustomer({
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      notes: customer.notes,
      openingBalance: customer.openingBalance,
    })) as Customer;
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
    await api.createSupplier({
      name: supplier.name,
      phone: supplier.phone,
      email: supplier.email,
      address: supplier.address,
      company: supplier.company,
      notes: supplier.notes,
      openingBalance: supplier.openingBalance,
    });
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
  ): Promise<{
    invoiceNumber: string;
    id: string;
    items?: Invoice['items'];
    fbrInvoiceNumber?: string;
    fbrStatus?: string;
    fbrLastError?: string;
  }> => {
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
          fbrInvoiceNumber: data.fbrInvoiceNumber,
          fbrStatus: data.fbrStatus || data.fbr?.status,
          fbrLastError: data.fbrLastError || data.fbr?.error,
        };
        setInvoices((prev) => [created, ...prev]);
      }

      adjustCustomerDue(invoice.customerId, Math.max(0, Number(invoice.creditAmount) || 0));

      flashSaved(`Bill ${data.invoiceNumber} saved`);
      return {
        invoiceNumber: data.invoiceNumber,
        id: data.id,
        items: Array.isArray(data.items) ? data.items : undefined,
        fbrInvoiceNumber: data.fbrInvoiceNumber || data.fbr?.fbrInvoiceNumber,
        fbrStatus: data.fbrStatus || data.fbr?.status,
        fbrLastError: data.fbrLastError || data.fbr?.error,
      };
    } catch (e) {
      // Network/timeout after the server may have committed — do not resurrect stock.
      // Refresh from server instead; only restore optimistic stock on clear client/server rejects.
      if (isNetworkError(e)) {
        try {
          const refreshed = await Promise.all(
            productIds.map((id) => api.getProduct(id) as Promise<Product>)
          );
          mergeProducts(refreshed.filter(Boolean), { overwriteStock: true });
        } catch {
          // leave optimistic deduct; next lookup will reconcile
        }
      } else {
        applyInvoiceStockChange(invoice.items, 'restore');
      }
      setSyncError(getErrorMessage(e, 'Bill save failed'));
      throw e;
    } finally {
      for (const id of productIds) optimisticStockIdsRef.current.delete(id);
    }
  };

  const deleteInvoice = async (id: string) => {
    setSyncStatus('saving');
    setSyncMessage('Deleting bill…');
    try {
      let creditAmt = 0;
      let customerId: string | undefined;
      try {
        const inv = (await api.getInvoice(id)) as Invoice;
        customerId = inv?.customerId;
        creditAmt = Math.max(0, Number(inv?.creditAmount) || 0);
      } catch {
        // proceed with delete even if snapshot fails
      }
      const result = (await api.deleteInvoice(id)) as { products?: Product[] };
      setInvoices((prev) => prev.filter((inv) => inv.id !== id));
      if (Array.isArray(result?.products) && result.products.length) {
        mergeProducts(result.products as Product[], { overwriteStock: true });
      }
      adjustCustomerDue(customerId, -creditAmt);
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
      const productIds = data.items.map((i) => i.productId);
      const jobs: Promise<void>[] = [fetchReturns(), refreshProductsByIds(productIds)];
      if (loadedRef.current.has('invoices')) jobs.push(fetchInvoices());
      await Promise.all(jobs);
      // Credit AR may drop when returning a credit sale — refresh customer if known.
      try {
        const inv = (await api.getInvoice(data.invoiceId)) as Invoice;
        await refreshCustomerById(inv?.customerId);
      } catch {
        // ignore
      }
      flashSaved(`Return ${result.returnNumber} saved`);
      return { returnNumber: result.returnNumber, id: result.id };
    } catch (e) {
      setSyncError(getErrorMessage(e, 'Return failed'));
      throw e;
    }
  };

  const deleteReturn = async (id: string) => {
    const existing = returns.find((r) => r.id === id);
    await api.deleteReturn(id);
    const productIds = (existing?.items || []).map((i) => i.productId).filter(Boolean);
    await Promise.all([fetchReturns(), refreshProductsByIds(productIds)]);
  };

  const addPurchase = async (data: {
    supplierId?: string;
    supplierName: string;
    items: PurchaseItem[];
    subtotal: number;
    discount: number;
    tax?: number;
    total: number;
    notes?: string;
    paidAmount?: number;
    dueDate?: string;
    payMethod?: string;
    purchaseOrderId?: string;
  }): Promise<{ purchaseNumber: string; id: string }> => {
    setSyncStatus('saving');
    setSyncMessage('Saving purchase…');
    try {
      const result = await api.createPurchase(data);
      const productIds = data.items.map((i) => i.productId).filter(Boolean);
      await Promise.all([
        fetchPurchases(),
        refreshProductsByIds(productIds),
        fetchSuppliers(),
      ]);
      flashSaved(`Purchase ${result.purchaseNumber} saved`);
      return { purchaseNumber: result.purchaseNumber, id: result.id };
    } catch (e) {
      setSyncError(getErrorMessage(e, 'Purchase failed'));
      throw e;
    }
  };

  const deletePurchase = async (id: string) => {
    let existing = purchases.find((p) => p.id === id) || null;
    if (!existing) {
      try {
        existing = (await api.getPurchase(id)) as Purchase;
      } catch {
        existing = null;
      }
    }
    await api.deletePurchase(id);
    const productIds = (existing?.items || []).map((i) => i.productId).filter(Boolean);
    await Promise.all([
      fetchPurchases(),
      refreshProductsByIds(productIds),
      fetchSuppliers(),
    ]);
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
