import React, { createContext, useContext, ReactNode, useState, useEffect, useCallback } from 'react';
import { Product, Customer, Invoice, ProductReturn, Supplier, Purchase, PurchaseItem } from '@/types/pos';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

interface POSContextType {
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  invoices: Invoice[];
  returns: ProductReturn[];
  purchases: Purchase[];
  loading: boolean;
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
  addInvoice: (invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>) => Promise<{ invoiceNumber: string; id: string }>;
  updateInvoice: (id: string, invoice: Partial<Invoice>) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  addReturn: (data: {
    invoiceId: string;
    items: { productId: string; productName: string; quantity: number }[];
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
  }) => Promise<{ purchaseNumber: string; id: string }>;
  deletePurchase: (id: string) => Promise<void>;
  refreshData: () => Promise<void>;
}

const POSContext = createContext<POSContextType | undefined>(undefined);

export function POSProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [returns, setReturns] = useState<ProductReturn[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchProducts = async () => {
    try {
      setProducts(await api.getProducts());
    } catch {
      setProducts([]);
    }
  };

  const fetchCustomers = async () => {
    try {
      setCustomers(await api.getCustomers());
    } catch {
      setCustomers([]);
    }
  };

  const fetchSuppliers = async () => {
    try {
      setSuppliers(await api.getSuppliers());
    } catch {
      setSuppliers([]);
    }
  };

  const fetchInvoices = async () => {
    try {
      setInvoices(await api.getInvoices());
    } catch {
      setInvoices([]);
    }
  };

  const fetchReturns = async () => {
    try {
      setReturns(await api.getReturns());
    } catch {
      setReturns([]);
    }
  };

  const fetchPurchases = async () => {
    try {
      setPurchases(await api.getPurchases());
    } catch {
      setPurchases([]);
    }
  };

  const refreshData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    await Promise.all([
      fetchProducts(),
      fetchCustomers(),
      fetchSuppliers(),
      fetchInvoices(),
      fetchReturns(),
      fetchPurchases(),
    ]);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshData();
    } else {
      setProducts([]);
      setCustomers([]);
      setSuppliers([]);
      setInvoices([]);
      setReturns([]);
      setPurchases([]);
      setLoading(false);
    }
  }, [user, refreshData]);

  const addProduct = async (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => {
    await api.createProduct({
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
    });
    await fetchProducts();
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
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
    await api.updateProduct(id, payload);
    await fetchProducts();
  };

  const deleteProduct = async (id: string) => {
    await api.deleteProduct(id);
    await fetchProducts();
  };

  const addCustomer = async (
    customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<Customer> => {
    const created = await api.createCustomer({
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
    });
    await fetchCustomers();
    return created as Customer;
  };

  const updateCustomer = async (
    id: string,
    updates: Partial<Customer>
  ): Promise<Customer> => {
    const updated = await api.updateCustomer(id, {
      name: updates.name,
      email: updates.email,
      phone: updates.phone,
      address: updates.address,
    });
    await fetchCustomers();
    return updated as Customer;
  };

  const deleteCustomer = async (id: string) => {
    await api.deleteCustomer(id);
    await fetchCustomers();
  };

  const addSupplier = async (supplier: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>) => {
    await api.createSupplier({
      name: supplier.name,
      phone: supplier.phone,
      email: supplier.email,
      address: supplier.address,
      company: supplier.company,
      notes: supplier.notes,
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
    });
    await fetchSuppliers();
  };

  const deleteSupplier = async (id: string) => {
    await api.deleteSupplier(id);
    await fetchSuppliers();
  };

  const addInvoice = async (
    invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>
  ): Promise<{ invoiceNumber: string; id: string }> => {
    const data = await api.createInvoice({
      customerId: invoice.customerId || undefined,
      customerName: invoice.customerName,
      items: invoice.items,
      subtotal: invoice.subtotal,
      discount: invoice.discount,
      total: invoice.total,
      profit: invoice.profit,
      paymentMethod: invoice.paymentMethod,
      cashAmount: invoice.cashAmount,
      cardAmount: invoice.cardAmount,
      creditAmount: invoice.creditAmount,
      salesman: invoice.salesman,
      notes: invoice.notes,
    });

    await Promise.all([fetchInvoices(), fetchProducts()]);
    return { invoiceNumber: data.invoiceNumber, id: data.id };
  };

  const updateInvoice = async (id: string, updates: Partial<Invoice>) => {
    console.log('Update invoice not implemented', id, updates);
  };

  const deleteInvoice = async (id: string) => {
    await api.deleteInvoice(id);
    await Promise.all([fetchInvoices(), fetchProducts()]);
  };

  const addReturn = async (data: {
    invoiceId: string;
    items: { productId: string; productName: string; quantity: number }[];
    notes?: string;
  }): Promise<{ returnNumber: string; id: string }> => {
    const result = await api.createReturn(data);
    await Promise.all([fetchReturns(), fetchProducts(), fetchInvoices()]);
    return { returnNumber: result.returnNumber, id: result.id };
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
  }): Promise<{ purchaseNumber: string; id: string }> => {
    const result = await api.createPurchase(data);
    await Promise.all([fetchPurchases(), fetchProducts()]);
    return { purchaseNumber: result.purchaseNumber, id: result.id };
  };

  const deletePurchase = async (id: string) => {
    await api.deletePurchase(id);
    await Promise.all([fetchPurchases(), fetchProducts()]);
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
