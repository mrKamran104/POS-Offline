export interface Product {
  id: string;
  name: string;
  sku: string;
  /** Trade / wholesale purchase price */
  costPrice: number;
  /** Retail / MRP price */
  sellingPrice: number;
  stock: number;
  category: string;
  description?: string;
  /** ISO date YYYY-MM-DD, optional */
  expiryDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  email?: string;
  phone: string;
  address?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceItem {
  productId: string;
  productName: string;
  quantity: number;
  costPrice: number;
  sellingPrice: number;
  total: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  customerId?: string;
  customerName: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  total: number;
  profit: number;
  createdAt: string;
  notes?: string;
}

export interface ReturnItem {
  productId: string;
  productName: string;
  quantity: number;
  costPrice: number;
  sellingPrice: number;
  total: number;
}

export interface ProductReturn {
  id: string;
  returnNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId?: string;
  customerName: string;
  items: ReturnItem[];
  subtotal: number;
  total: number;
  profitReversed: number;
  createdAt: string;
  notes?: string;
}

export interface InvoiceSettings {
  id: string;
  companyName: string;
  address: string;
  phone: string;
  email: string;
  footerText: string;
  templateConfig?: import('@/lib/print/types').PrintTemplateConfig;
}
