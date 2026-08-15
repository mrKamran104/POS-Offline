import { createContext, useContext } from 'react';
import type { Product, Customer, Invoice, ProductReturn, Supplier, Purchase, PurchaseItem } from '@/types/pos';

/**
 * Keep this module free of api/auth imports so HMR of POSContext.tsx
 * does not recreate the context (same pattern as authContextBase).
 */
export type SyncStatus = 'idle' | 'saving' | 'saved' | 'error';

export type POSDataKey = 'products' | 'customers' | 'suppliers' | 'invoices' | 'returns' | 'purchases';

export interface POSContextType {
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
    tax?: number;
    total: number;
    notes?: string;
    paidAmount?: number;
    dueDate?: string;
    payMethod?: string;
    purchaseOrderId?: string;
  }) => Promise<{ purchaseNumber: string; id: string }>;
  deletePurchase: (id: string) => Promise<void>;
  refreshData: () => Promise<void>;
  ensureLoaded: (keys: POSDataKey[], force?: boolean) => Promise<void>;
  mergeProducts: (items: Product[], opts?: { overwriteStock?: boolean }) => void;
  removeProduct: (id: string) => void;
  patchProductStock: (deltas: { productId: string; delta: number; looseDelta?: number }[]) => void;
  applyProductStocks: (updates: { id: string; stock: number; looseQty?: number }[]) => void;
}

export const POSContext = createContext<POSContextType | undefined>(undefined);

export function usePOS() {
  const context = useContext(POSContext);
  if (context === undefined) {
    throw new Error('usePOS must be used within a POSProvider');
  }
  return context;
}
