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
  /** Pieces per pack (persisted) — enables Pack / Loose sale when > 1 */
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
  /** Sale tax % when shop tax is on. null = shop default. 0 = exempt. */
  taxRatePercent?: number | null;
  createdAt: string;
  updatedAt: string;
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
  /** Soft credit ceiling (0 = no limit). */
  creditLimit?: number;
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
  /** Pack size when line is strip-capable (from product at purchase time). */
  unitsPerPack?: number;
  tradePrice: number;
  total: number;
  /** GST / sales tax % on this line (supplier invoice) */
  taxRatePercent?: number;
  /** Exclusive tax amount for this line */
  tax?: number;
  /** True when trade price already includes this line's tax. */
  taxInclusive?: boolean;
  batchNo?: string;
  expiryDate?: string | null;
  updateTradePrice?: boolean;
  /** Free of cost / bonus — stock in with TP 0. */
  freeSample?: boolean;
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
  /** Exclusive GST / sales tax from supplier invoice */
  tax?: number;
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
  supplierInvoiceNo?: string;
  createdAt: string;
  /** When this stock-in fulfilled (part of) a PO */
  purchaseOrderId?: string;
}

export interface PurchaseOrderItem {
  productId: string;
  productName: string;
  sku?: string;
  /** Ordered qty */
  quantity: number;
  /** Cumulative received into stock */
  receivedQty?: number;
  remainingQty?: number;
  tradePrice: number;
  total: number;
  taxRatePercent?: number;
  tax?: number;
  taxInclusive?: boolean;
  unitsPerPack?: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseOrderItem[];
  subtotal: number;
  discount: number;
  tax?: number;
  total: number;
  status: 'open' | 'partial' | 'closed' | 'cancelled' | string;
  notes?: string;
  expectedDate?: string;
  createdAt: string;
  updatedAt?: string;
  receipts?: Array<{
    id: string;
    purchaseNumber: string;
    total: number;
    createdAt: string;
  }>;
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
  /** Gross line amount (qty × sellingPrice) before line discount */
  total: number;
  /** Exclusive discount on this line (currency) */
  discount?: number;
  /** Discount % used to compute line discount (when set) */
  discountPercent?: number;
  /** Sale tax % for this line when shop tax is on (0 = exempt). */
  taxRatePercent?: number;
  /** Exclusive or extracted tax amount for this line */
  tax?: number;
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
  /** FBR Digital Invoicing tracking number (from API). */
  fbrInvoiceNumber?: string;
  /** skipped | pending | submitted | failed */
  fbrStatus?: string;
  fbrSubmittedAt?: string;
  fbrLastError?: string;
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
  discount?: number;
  discountPercent?: number;
  saleUnit?: 'strip' | 'loose';
  unitsPerPack?: number;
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
  email?: string;
  address?: string;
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
  email?: string;
  address?: string;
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
  /** Exclusive GST / sales tax credited with this return */
  tax?: number;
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
  lineId?: string;
  quantity: number;
  sellingPrice: number;
  costPrice?: number;
  total: number;
  discount?: number;
  discountPercent?: number;
  saleUnit?: 'strip' | 'loose';
  unitsPerPack?: number;
  taxRatePercent?: number;
  batchId?: string;
  batchNo?: string;
  expiryDate?: string | null;
  batchFefoBypass?: boolean;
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
