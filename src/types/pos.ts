export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  /** Alternate barcode / second scan code */
  barcodeAlt?: string;
  unit?: string;
  company?: string;
  /** Generic / salt name (pharmacy) */
  genericName?: string;
  /** Pack e.g. 10's, 100ml */
  packSize?: string;
  /** Tablets per strip (persisted) */
  unitsPerPack?: number;
  /** Open / loose tablets on hand */
  looseQty?: number;
  /** Trade / purchase price */
  costPrice: number;
  /** Retail / MRP */
  sellingPrice: number;
  /** Wholesale / dealer price */
  wholesalePrice?: number;
  stock: number;
  reorderLevel?: number;
  /** Optional max stock ceiling (0 = unused) */
  maxStock?: number;
  category: string;
  description?: string;
  batchNo?: string;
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

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  company?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItem {
  productId: string;
  productName: string;
  sku?: string;
  /** Ordered quantity (strips / pcs) */
  quantity: number;
  /** Qty received into stock (partial receive). Defaults to quantity. */
  receivedQty?: number;
  /** Open tablets received (strip-capable items only). */
  looseQty?: number;
  tradePrice: number;
  total: number;
  batchNo?: string;
  expiryDate?: string | null;
  updateTradePrice?: boolean;
  /** Set when received into batch inventory */
  batchId?: string;
}

export interface BatchAllocation {
  batchId: string;
  batchNo?: string;
  expiryDate?: string | null;
  qty: number;
  costPrice: number;
  saleUnit?: 'strip' | 'loose';
}

export interface ProductBatch {
  id: string;
  productId: string;
  batchNo: string;
  expiryDate?: string | null;
  quantity: number;
  looseQty?: number;
  costPrice: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Purchase {
  id: string;
  purchaseNumber: string;
  supplierId?: string;
  supplierName: string;
  items: PurchaseItem[];
  subtotal: number;
  discount: number;
  total: number;
  paidAmount?: number;
  balanceDue?: number;
  dueDate?: string;
  status?: 'unpaid' | 'partial' | 'paid' | string;
  notes?: string;
  createdAt: string;
}

export interface InvoiceItem {
  productId: string;
  productName: string;
  /** Optional — helps demo clear / reports match DEMO- skus */
  sku?: string;
  /** loose = tablets; strip = full strips (when unitsPerPack set) */
  saleUnit?: 'strip' | 'loose';
  unitsPerPack?: number;
  quantity: number;
  costPrice: number;
  sellingPrice: number;
  total: number;
  batchId?: string;
  batchAllocations?: BatchAllocation[];
  expiryOverride?: boolean;
}

export type PaymentMethod =
  | 'cash'
  | 'card'
  | 'credit'
  | 'bank'
  | 'cheque'
  | 'jazzcash'
  | 'easypaisa'
  | 'mixed';

export interface Invoice {
  id: string;
  invoiceNumber: string;
  customerId?: string;
  customerName: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  /** Exclusive tax/VAT amount (0 when tax off) */
  tax?: number;
  total: number;
  profit: number;
  paymentMethod?: PaymentMethod;
  /** Portion settled in cash (also used inside mixed); may be tendered amount for pure cash */
  cashAmount?: number;
  /** Portion settled by card */
  cardAmount?: number;
  /** Portion put on customer credit */
  creditAmount?: number;
  bankAmount?: number;
  chequeAmount?: number;
  jazzcashAmount?: number;
  easypaisaAmount?: number;
  salesman?: string;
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

export type CreditPaymentMethod = 'cash' | 'card' | 'bank';

export interface CreditPayment {
  id: string;
  paymentNumber: string;
  customerId: string;
  customerName: string;
  amount: number;
  method: CreditPaymentMethod;
  notes?: string;
  createdAt: string;
}

export interface CreditBalanceRow {
  customerId: string;
  customerName: string;
  phone: string;
  creditSales: number;
  creditReturns: number;
  payments: number;
  balance: number;
}

export interface CreditLedgerEntry {
  id: string;
  type: 'sale' | 'return' | 'payment';
  ref: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  createdAt: string;
  paymentId?: string;
}

export interface CreditLedger {
  customerId: string;
  customerName: string;
  phone: string;
  balance: number;
  entries: CreditLedgerEntry[];
}

export interface DayCloseSummary {
  businessDate: string;
  timeZone: string;
  invoiceCount: number;
  salesTotal: number;
  profitTotal: number;
  /** Allocated tenders. `mixed` = gross of mixed bills (info only). */
  byPayment: {
    cash: number;
    card: number;
    credit: number;
    bank: number;
    cheque: number;
    jazzcash: number;
    easypaisa: number;
    mixed: number;
  };
  mixedCount?: number;
  returnsCount: number;
  returnsTotal: number;
  purchasesCount: number;
  purchasesTotal: number;
  creditPaymentsCount: number;
  creditCollected: number;
  expensesCount?: number;
  expensesTotal?: number;
  estimatedCash: number;
  closed?: DayClose | null;
}

export interface DayClose {
  id: string;
  businessDate: string;
  summary: DayCloseSummary | Record<string, unknown>;
  openingCash: number;
  closingCash: number;
  notes?: string;
  closedBy?: string;
  closedAt: string;
}

export interface PurchaseReturn {
  id: string;
  returnNumber: string;
  purchaseId?: string;
  purchaseNumber?: string;
  supplierId?: string;
  supplierName: string;
  items: PurchaseItem[];
  subtotal: number;
  discount: number;
  total: number;
  notes?: string;
  createdAt: string;
}

export type SupplierPaymentMethod = 'cash' | 'card' | 'bank';

export interface SupplierPayment {
  id: string;
  paymentNumber: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  method: SupplierPaymentMethod;
  notes?: string;
  createdAt: string;
}

export interface PayableBalanceRow {
  supplierId: string;
  supplierName: string;
  phone: string;
  purchases: number;
  returns: number;
  payments: number;
  balance: number;
}

export interface StockAdjustment {
  id: string;
  adjustmentNumber: string;
  productId: string;
  productName: string;
  quantityDelta: number;
  /** Open tablets delta for strip-capable items (0 when unused). */
  looseQtyDelta?: number;
  reason: string;
  notes?: string;
  batchId?: string;
  batchNo?: string;
  expiryDate?: string | null;
  unitCost?: number;
  lossValue?: number;
  createdAt: string;
}

export interface Expense {
  id: string;
  expenseNumber: string;
  category: string;
  description: string;
  amount: number;
  method: string;
  expenseDate: string;
  notes?: string;
  createdAt: string;
}

export interface QuotationItem {
  productId: string;
  productName: string;
  quantity: number;
  sellingPrice: number;
  costPrice?: number;
  total: number;
}

export interface Quotation {
  id: string;
  quotationNumber: string;
  customerId?: string;
  customerName: string;
  items: QuotationItem[];
  subtotal: number;
  discount: number;
  total: number;
  notes?: string;
  status: 'open' | 'converted' | string;
  convertedInvoiceId?: string;
  createdAt: string;
  updatedAt?: string;
}
