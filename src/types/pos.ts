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
  /** Shelf / rack / bin where the item is kept */
  location?: string;
  description?: string;
  batchNo?: string;
  /** ISO date YYYY-MM-DD, optional */
  expiryDate?: string | null;
  /** Mobile: each handset tracked by IMEI unit */
  trackImei?: boolean;
  /** Mobile: model id for compatible-panel matching (e.g. samsung-a15) */
  modelKey?: string;
  /** Mobile: accessory/panel fits these model keys */
  compatibleModels?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductUnit {
  id: string;
  productId: string;
  imei: string;
  serial?: string;
  status: 'in_stock' | 'sold' | 'returned' | 'reserved' | string;
  costPrice: number;
  purchaseId?: string;
  invoiceId?: string;
  soldAt?: string;
  createdAt?: string;
  productName?: string;
  productSku?: string;
}

export interface Customer {
  id: string;
  name: string;
  email?: string;
  phone: string;
  address?: string;
  notes?: string;
  /** Prior AR before tracked credit sales. */
  openingBalance?: number;
  openingLocked?: boolean;
  due?: number;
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
  /** Legacy / migrated dues owed to supplier before tracked purchases. */
  openingBalance?: number;
  /** Payable due (negative = supplier credit). Present on GET /suppliers. */
  due?: number;
  bills?: number;
  purchaseAmount?: number;
  lastPurchaseAt?: string;
  openingLocked?: boolean;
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
  /** Sum of returns linked to this bill */
  returnCredit?: number;
  /** balanceDue − returnCredit (hint vs Payables net) */
  netAfterReturns?: number;
  dueDate?: string;
  status?: 'unpaid' | 'partial' | 'paid' | string;
  /** Bill-time tender when paidAmount > 0 */
  payMethod?: 'cash' | 'card' | 'bank' | string;
  notes?: string;
  createdAt: string;
}

export interface InvoiceItem {
  productId: string;
  productName: string;
  /** Stable line identity (duplicate SKUs / rates on one bill). */
  lineId?: string;
  /** Optional SKU snapshot on the line */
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
  /** Mobile IMEI handset sale */
  unitId?: string;
  imei?: string;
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
  /** Cashier user id who created the sale. */
  createdBy?: string;
  /** Resolved cashier display name for print. */
  createdByName?: string;
  createdAt: string;
  notes?: string;
  /** Number of sale returns against this invoice (list/detail). */
  returnCount?: number;
  /** Manager PIN supplied to authorize a policy override (non-FEFO batch, etc.) on this sale. */
  managerOverridePin?: string;
}

export interface ReturnItem {
  productId: string;
  productName: string;
  /** Matches invoice line when present. */
  lineId?: string;
  quantity: number;
  costPrice: number;
  sellingPrice: number;
  total: number;
  saleUnit?: 'strip' | 'loose';
  unitsPerPack?: number;
  unitId?: string;
  batchAllocations?: BatchAllocation[];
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
  /** Prorated share of original invoice bill discount. */
  discount?: number;
  tax?: number;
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

export type CreditPaymentMethod = 'cash' | 'card' | 'bank' | 'cheque' | 'jazzcash' | 'easypaisa';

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
  openingBalance?: number;
  creditSales: number;
  creditReturns: number;
  payments: number;
  balance: number;
}

export interface CreditLedgerEntry {
  id: string;
  type: 'sale' | 'return' | 'payment' | 'opening';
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
  /** Sum of invoice bill discounts for the day (informational; salesTotal is already net). */
  discountsTotal?: number;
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
  /** Cash drawer portion of returns (proportional to original invoice cash tender). */
  returnsCashTotal?: number;
  purchasesCount: number;
  purchasesTotal: number;
  purchaseCashPaid?: number;
  creditPaymentsCount: number;
  creditCollected: number;
  /** Cash-method credit collections only (used in estimatedCash). */
  creditCashCollected?: number;
  supplierPaymentsCount?: number;
  supplierPaidTotal?: number;
  supplierCashPaid?: number;
  expensesCount?: number;
  expensesTotal?: number;
  cashExpenses?: number;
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
  allocations?: { purchaseId: string; purchaseNumber?: string; amount: number }[];
  createdAt: string;
}

export interface PayableBalanceRow {
  supplierId: string;
  supplierName: string;
  phone: string;
  purchases: number;
  purchasesUnpaid?: number;
  returns: number;
  returnCredit?: number;
  payments: number;
  openingBalance?: number;
  balance: number;
  overdue?: number;
  aging?: {
    current: number;
    d1_30: number;
    d31_60: number;
    d61_90: number;
    d90_plus: number;
    overdue: number;
  };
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
  saleUnit?: 'strip' | 'loose';
  unitsPerPack?: number;
}

export interface Quotation {
  id: string;
  quotationNumber: string;
  customerId?: string;
  customerName: string;
  items: QuotationItem[];
  subtotal: number;
  discount: number;
  tax?: number;
  total: number;
  notes?: string;
  status: 'open' | 'converted' | 'cancelled' | string;
  convertedInvoiceId?: string;
  createdAt: string;
  updatedAt?: string;
}
