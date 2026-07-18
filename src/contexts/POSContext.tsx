import React, { createContext, useContext, ReactNode, useState, useEffect, useCallback } from 'react';
import { Product, Customer, Invoice, ProductReturn } from '@/types/pos';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

interface POSContextType {
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  returns: ProductReturn[];
  loading: boolean;
  addProduct: (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateProduct: (id: string, product: Partial<Product>) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  addCustomer: (customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateCustomer: (id: string, customer: Partial<Customer>) => Promise<void>;
  deleteCustomer: (id: string) => Promise<void>;
  addInvoice: (invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>) => Promise<{ invoiceNumber: string; id: string }>;
  updateInvoice: (id: string, invoice: Partial<Invoice>) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  addReturn: (data: {
    invoiceId: string;
    items: { productId: string; productName: string; quantity: number }[];
    notes?: string;
  }) => Promise<{ returnNumber: string; id: string }>;
  deleteReturn: (id: string) => Promise<void>;
  refreshData: () => Promise<void>;
}

const POSContext = createContext<POSContextType | undefined>(undefined);

export function POSProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [returns, setReturns] = useState<ProductReturn[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchProducts = async () => {
    const data = await api.getProducts();
    setProducts(data);
  };

  const fetchCustomers = async () => {
    const data = await api.getCustomers();
    setCustomers(data);
  };

  const fetchInvoices = async () => {
    const data = await api.getInvoices();
    setInvoices(data);
  };

  const fetchReturns = async () => {
    const data = await api.getReturns();
    setReturns(data);
  };

  const refreshData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    await Promise.all([fetchProducts(), fetchCustomers(), fetchInvoices(), fetchReturns()]);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshData();
    } else {
      setProducts([]);
      setCustomers([]);
      setInvoices([]);
      setReturns([]);
      setLoading(false);
    }
  }, [user, refreshData]);

  const addProduct = async (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => {
    await api.createProduct({
      name: product.name,
      sku: product.sku,
      costPrice: product.costPrice,
      sellingPrice: product.sellingPrice,
      stock: product.stock,
      category: product.category,
      description: product.description,
      expiryDate: product.expiryDate ?? null,
    });
    await fetchProducts();
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    const payload: Parameters<typeof api.updateProduct>[1] = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.sku !== undefined) payload.sku = updates.sku;
    if (updates.costPrice !== undefined) payload.costPrice = updates.costPrice;
    if (updates.sellingPrice !== undefined) payload.sellingPrice = updates.sellingPrice;
    if (updates.stock !== undefined) payload.stock = updates.stock;
    if (updates.category !== undefined) payload.category = updates.category;
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.expiryDate !== undefined) payload.expiryDate = updates.expiryDate;
    await api.updateProduct(id, payload);
    await fetchProducts();
  };

  const deleteProduct = async (id: string) => {
    await api.deleteProduct(id);
    await fetchProducts();
  };

  const addCustomer = async (customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>) => {
    await api.createCustomer({
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
    });
    await fetchCustomers();
  };

  const updateCustomer = async (id: string, updates: Partial<Customer>) => {
    await api.updateCustomer(id, {
      name: updates.name,
      email: updates.email,
      phone: updates.phone,
      address: updates.address,
    });
    await fetchCustomers();
  };

  const deleteCustomer = async (id: string) => {
    await api.deleteCustomer(id);
    await fetchCustomers();
  };

  const addInvoice = async (invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>): Promise<{ invoiceNumber: string; id: string }> => {
    const data = await api.createInvoice({
      customerId: invoice.customerId || undefined,
      customerName: invoice.customerName,
      items: invoice.items,
      subtotal: invoice.subtotal,
      discount: invoice.discount,
      total: invoice.total,
      profit: invoice.profit,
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

  return (
    <POSContext.Provider
      value={{
        products,
        customers,
        invoices,
        returns,
        loading,
        addProduct,
        updateProduct,
        deleteProduct,
        addCustomer,
        updateCustomer,
        deleteCustomer,
        addInvoice,
        updateInvoice,
        deleteInvoice,
        addReturn,
        deleteReturn,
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
