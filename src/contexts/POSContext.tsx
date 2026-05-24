import React, { createContext, useContext, ReactNode, useState, useEffect, useCallback } from 'react';
import { Product, Customer, Invoice, InvoiceItem } from '@/types/pos';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

interface POSContextType {
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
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
  refreshData: () => Promise<void>;
}

const POSContext = createContext<POSContextType | undefined>(undefined);

export function POSProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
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

  const refreshData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    await Promise.all([fetchProducts(), fetchCustomers(), fetchInvoices()]);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshData();
    } else {
      setProducts([]);
      setCustomers([]);
      setInvoices([]);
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
    });
    await fetchProducts();
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    await api.updateProduct(id, {
      name: updates.name,
      sku: updates.sku,
      costPrice: updates.costPrice,
      sellingPrice: updates.sellingPrice,
      stock: updates.stock,
      category: updates.category,
      description: updates.description,
    });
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
    console.log('Update invoice not implemented');
  };

  const deleteInvoice = async (id: string) => {
    await api.deleteInvoice(id);
    await Promise.all([fetchInvoices(), fetchProducts()]);
  };

  return (
    <POSContext.Provider
      value={{
        products,
        customers,
        invoices,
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
