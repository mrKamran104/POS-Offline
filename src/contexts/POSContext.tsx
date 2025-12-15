import React, { createContext, useContext, ReactNode, useState, useEffect, useCallback } from 'react';
import { Product, Customer, Invoice, InvoiceItem } from '@/types/pos';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import type { Json } from '@/integrations/supabase/types';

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
  addInvoice: (invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>) => Promise<void>;
  updateInvoice: (id: string, invoice: Partial<Invoice>) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  refreshData: () => Promise<void>;
}

const POSContext = createContext<POSContextType | undefined>(undefined);

// Helper to convert DB row to Product
const dbToProduct = (row: any): Product => ({
  id: row.id,
  name: row.name,
  sku: row.sku,
  costPrice: Number(row.cost_price),
  sellingPrice: Number(row.selling_price),
  stock: row.stock,
  category: row.category,
  description: row.description,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// Helper to convert DB row to Customer
const dbToCustomer = (row: any): Customer => ({
  id: row.id,
  name: row.name,
  email: row.email,
  phone: row.phone,
  address: row.address,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// Helper to convert DB row to Invoice
const dbToInvoice = (row: any): Invoice => ({
  id: row.id,
  invoiceNumber: row.invoice_number,
  customerId: row.customer_id,
  customerName: row.customer_name,
  items: row.items as InvoiceItem[],
  subtotal: Number(row.subtotal),
  tax: Number(row.tax),
  discount: Number(row.discount),
  total: Number(row.total),
  profit: Number(row.profit),
  paymentMethod: row.payment_method,
  status: row.status,
  createdAt: row.created_at,
  notes: row.notes,
});

export function POSProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchProducts = async () => {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .order('created_at', { ascending: false });
    
    if (error) {
      console.error('Error fetching products:', error);
      return;
    }
    setProducts(data?.map(dbToProduct) || []);
  };

  const fetchCustomers = async () => {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .order('created_at', { ascending: false });
    
    if (error) {
      console.error('Error fetching customers:', error);
      return;
    }
    setCustomers(data?.map(dbToCustomer) || []);
  };

  const fetchInvoices = async () => {
    const { data, error } = await supabase
      .from('invoices')
      .select('*')
      .order('created_at', { ascending: false });
    
    if (error) {
      console.error('Error fetching invoices:', error);
      return;
    }
    setInvoices(data?.map(dbToInvoice) || []);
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
    const { error } = await supabase.from('products').insert({
      name: product.name,
      sku: product.sku,
      cost_price: product.costPrice,
      selling_price: product.sellingPrice,
      stock: product.stock,
      category: product.category,
      description: product.description,
    });
    
    if (error) throw error;
    await fetchProducts();
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    const dbUpdates: Record<string, any> = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.sku !== undefined) dbUpdates.sku = updates.sku;
    if (updates.costPrice !== undefined) dbUpdates.cost_price = updates.costPrice;
    if (updates.sellingPrice !== undefined) dbUpdates.selling_price = updates.sellingPrice;
    if (updates.stock !== undefined) dbUpdates.stock = updates.stock;
    if (updates.category !== undefined) dbUpdates.category = updates.category;
    if (updates.description !== undefined) dbUpdates.description = updates.description;

    const { error } = await supabase
      .from('products')
      .update(dbUpdates)
      .eq('id', id);
    
    if (error) throw error;
    await fetchProducts();
  };

  const deleteProduct = async (id: string) => {
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) throw error;
    await fetchProducts();
  };

  const addCustomer = async (customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>) => {
    const { error } = await supabase.from('customers').insert({
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
    });
    
    if (error) throw error;
    await fetchCustomers();
  };

  const updateCustomer = async (id: string, updates: Partial<Customer>) => {
    const dbUpdates: Record<string, any> = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.email !== undefined) dbUpdates.email = updates.email;
    if (updates.phone !== undefined) dbUpdates.phone = updates.phone;
    if (updates.address !== undefined) dbUpdates.address = updates.address;

    const { error } = await supabase
      .from('customers')
      .update(dbUpdates)
      .eq('id', id);
    
    if (error) throw error;
    await fetchCustomers();
  };

  const deleteCustomer = async (id: string) => {
    const { error } = await supabase.from('customers').delete().eq('id', id);
    if (error) throw error;
    await fetchCustomers();
  };

  const addInvoice = async (invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>) => {
    // Generate invoice number
    const { count } = await supabase
      .from('invoices')
      .select('*', { count: 'exact', head: true });
    
    const invoiceNumber = `INV-${String((count || 0) + 1).padStart(6, '0')}`;

    const insertData = {
      invoice_number: invoiceNumber,
      customer_id: invoice.customerId || null,
      customer_name: invoice.customerName,
      items: JSON.parse(JSON.stringify(invoice.items)) as Json,
      subtotal: invoice.subtotal,
      tax: invoice.tax,
      discount: invoice.discount,
      total: invoice.total,
      profit: invoice.profit,
      payment_method: invoice.paymentMethod,
      status: invoice.status,
      notes: invoice.notes,
    };

    const { error } = await supabase.from('invoices').insert([insertData]);
    
    if (error) throw error;

    // Update product stock
    for (const item of invoice.items) {
      const product = products.find(p => p.id === item.productId);
      if (product) {
        await supabase
          .from('products')
          .update({ stock: product.stock - item.quantity })
          .eq('id', item.productId);
      }
    }

    await Promise.all([fetchInvoices(), fetchProducts()]);
  };

  const updateInvoice = async (id: string, updates: Partial<Invoice>) => {
    const dbUpdates: Record<string, any> = {};
    if (updates.customerName !== undefined) dbUpdates.customer_name = updates.customerName;
    if (updates.items !== undefined) dbUpdates.items = JSON.parse(JSON.stringify(updates.items));
    if (updates.subtotal !== undefined) dbUpdates.subtotal = updates.subtotal;
    if (updates.tax !== undefined) dbUpdates.tax = updates.tax;
    if (updates.discount !== undefined) dbUpdates.discount = updates.discount;
    if (updates.total !== undefined) dbUpdates.total = updates.total;
    if (updates.profit !== undefined) dbUpdates.profit = updates.profit;
    if (updates.paymentMethod !== undefined) dbUpdates.payment_method = updates.paymentMethod;
    if (updates.status !== undefined) dbUpdates.status = updates.status;
    if (updates.notes !== undefined) dbUpdates.notes = updates.notes;

    const { error } = await supabase
      .from('invoices')
      .update(dbUpdates)
      .eq('id', id);
    
    if (error) throw error;
    await fetchInvoices();
  };

  const deleteInvoice = async (id: string) => {
    const { error } = await supabase.from('invoices').delete().eq('id', id);
    if (error) throw error;
    await fetchInvoices();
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
