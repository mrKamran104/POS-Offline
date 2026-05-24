import React, { createContext, useContext, ReactNode, useState, useEffect, useCallback } from 'react';
import { Product, Customer, Invoice, InvoiceItem } from '@/types/pos';
import { initDatabase, dbApi } from '@/lib/database';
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

const dbToProduct = (row: any): Product => ({
  id: row.id,
  name: row.name,
  sku: row.sku,
  costPrice: Number(row.cost_price),
  sellingPrice: Number(row.selling_price),
  stock: row.stock,
  category: row.category || '',
  description: row.description,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const dbToCustomer = (row: any): Customer => ({
  id: row.id,
  name: row.name,
  email: row.email,
  phone: row.phone,
  address: row.address,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const dbToInvoice = (row: any): Invoice => ({
  id: row.id,
  invoiceNumber: row.invoice_number,
  customerId: row.customer_id,
  customerName: row.customer_name,
  items: JSON.parse(row.items || '[]') as InvoiceItem[],
  subtotal: Number(row.subtotal),
  discount: Number(row.discount),
  total: Number(row.total),
  profit: Number(row.profit),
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
    const data = await dbApi.getProducts();
    setProducts(data.map(dbToProduct));
  };

  const fetchCustomers = async () => {
    const data = await dbApi.getCustomers();
    setCustomers(data.map(dbToCustomer));
  };

  const fetchInvoices = async () => {
    const data = await dbApi.getInvoices();
    setInvoices(data.map(dbToInvoice));
  };

  const refreshData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    await Promise.all([fetchProducts(), fetchCustomers(), fetchInvoices()]);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    const init = async () => {
      await initDatabase();
      if (user) {
        await refreshData();
      } else {
        setProducts([]);
        setCustomers([]);
        setInvoices([]);
        setLoading(false);
      }
    };

    init();
  }, [user, refreshData]);

  const addProduct = async (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => {
    const existing = await dbApi.getProductBySku(product.sku);
    if (existing) {
      throw new Error('A product with this SKU already exists');
    }

    await dbApi.createProduct({
      name: product.name,
      sku: product.sku,
      cost_price: product.costPrice,
      selling_price: product.sellingPrice,
      stock: product.stock,
      category: product.category,
      description: product.description,
    });
    await fetchProducts();
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    if (updates.sku) {
      const existing = await dbApi.getProductBySku(updates.sku);
      if (existing && existing.id !== id) {
        throw new Error('A product with this SKU already exists');
      }
    }

    await dbApi.updateProduct(id, {
      name: updates.name,
      sku: updates.sku,
      cost_price: updates.costPrice,
      selling_price: updates.sellingPrice,
      stock: updates.stock,
      category: updates.category,
      description: updates.description,
    });
    await fetchProducts();
  };

  const deleteProduct = async (id: string) => {
    await dbApi.deleteProduct(id);
    await fetchProducts();
  };

  const addCustomer = async (customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>) => {
    await dbApi.createCustomer({
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
    });
    await fetchCustomers();
  };

  const updateCustomer = async (id: string, updates: Partial<Customer>) => {
    await dbApi.updateCustomer(id, {
      name: updates.name,
      email: updates.email,
      phone: updates.phone,
      address: updates.address,
    });
    await fetchCustomers();
  };

  const deleteCustomer = async (id: string) => {
    await dbApi.deleteCustomer(id);
    await fetchCustomers();
  };

  const addInvoice = async (invoice: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'>): Promise<{ invoiceNumber: string; id: string }> => {
    await initDatabase();

    const count = await dbApi.getInvoiceCount();
    const invoiceNumber = `INV-${String(count + 1).padStart(6, '0')}`;

    const dbInvoice = await dbApi.createInvoice({
      customer_id: invoice.customerId || null,
      customer_name: invoice.customerName,
      items: JSON.stringify(invoice.items),
      subtotal: invoice.subtotal,
      tax: 0,
      discount: invoice.discount,
      total: invoice.total,
      profit: invoice.profit,
      payment_method: 'cash',
      status: 'paid',
      notes: invoice.notes,
    }, invoiceNumber);

    for (const item of invoice.items) {
      const product = products.find(p => p.id === item.productId);
      if (product) {
        await dbApi.updateProduct(item.productId, {
          stock: product.stock - item.quantity,
        });
      }
    }

    await Promise.all([fetchInvoices(), fetchProducts()]);

    return { invoiceNumber, id: dbInvoice.id };
  };

  const updateInvoice = async (id: string, updates: Partial<Invoice>) => {
    await dbApi.updateInvoice(id, {
      customer_id: updates.customerId,
      customer_name: updates.customerName,
      items: updates.items ? JSON.stringify(updates.items) : undefined,
      subtotal: updates.subtotal,
      discount: updates.discount,
      total: updates.total,
      profit: updates.profit,
      notes: updates.notes,
    });
    await fetchInvoices();
  };

  const deleteInvoice = async (id: string) => {
    const invoice = invoices.find(i => i.id === id);
    if (invoice) {
      for (const item of invoice.items) {
        const product = products.find(p => p.id === item.productId);
        if (product) {
          await dbApi.updateProduct(item.productId, {
            stock: product.stock + item.quantity,
          });
        }
      }
    }

    await dbApi.deleteInvoice(id);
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
