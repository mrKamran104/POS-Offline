/**
 * Helpers to turn audit meta into readable detail rows for the Audit Log UI.
 */

const HIDDEN_META_KEYS = new Set([
  'changes',
  'items',
  'allocations',
  'overrideLines',
  'lines',
]);

export const AUDIT_FIELD_LABELS: Record<string, string> = {
  fullName: 'Full name',
  avatarUrl: 'Avatar',
  role: 'Role',
  pages: 'Pages',
  actions: 'Actions',
  name: 'Name',
  sku: 'SKU',
  barcode: 'Barcode',
  barcodeAlt: 'Alt barcode',
  unit: 'Unit',
  company: 'Company',
  genericName: 'Generic name',
  packSize: 'Pack size',
  unitsPerPack: 'Units / pack',
  looseQty: 'Loose qty',
  costPrice: 'Cost price',
  sellingPrice: 'Selling price',
  wholesalePrice: 'Wholesale price',
  stock: 'Stock',
  reorderLevel: 'Reorder level',
  maxStock: 'Max stock',
  category: 'Category',
  location: 'Location',
  description: 'Description',
  batchNo: 'Batch no',
  expiryDate: 'Expiry',
  phone: 'Phone',
  email: 'Email',
  address: 'Address',
  notes: 'Notes',
  openingBalance: 'Opening balance',
  companyName: 'Shop name',
  footerText: 'Footer',
  currencySymbol: 'Currency',
  timezone: 'Timezone',
  shopType: 'Edition',
  showBatchExpiry: 'Batch & expiry',
  lowStockThreshold: 'Low stock',
  enableDayClose: 'Day close',
  enableCustomers: 'Customers',
  enableQuotations: 'Quotations',
  enableSuppliers: 'Suppliers',
  enablePurchases: 'Purchases',
  taxEnabled: 'Tax enabled',
  taxRatePercent: 'Tax rate %',
  taxLabel: 'Tax label',
  expiryWarnDays: 'Expiry warn days',
  discountMode: 'Discount mode',
  discountDefault: 'Default discount',
  managerPin: 'Manager PIN',
  amount: 'Amount',
  method: 'Method',
  expenseDate: 'Expense date',
  customerName: 'Customer',
  customerId: 'Customer ID',
  supplierName: 'Supplier',
  supplierId: 'Supplier ID',
  subtotal: 'Subtotal',
  discount: 'Discount',
  tax: 'Tax',
  total: 'Total',
  status: 'Status',
  paymentMethod: 'Payment',
  invoiceNumber: 'Invoice #',
  purchaseNumber: 'Purchase #',
  returnNumber: 'Return #',
  quotationNumber: 'Quotation #',
  expenseNumber: 'Expense #',
  paymentNumber: 'Payment #',
  adjustmentNumber: 'Adjustment #',
  itemCount: 'Line items',
  created: 'Created',
  updated: 'Updated',
  skipped: 'Skipped',
  changed: 'Changed',
  count: 'Count',
  fails: 'Failed attempts',
  source: 'Source',
  lockMs: 'Lock (ms)',
  reason: 'Reason',
  batchId: 'Batch ID',
  lossValue: 'Loss value',
  profit: 'Profit',
  businessDate: 'Business date',
  openingCash: 'Opening cash',
  estimatedCash: 'Est. cash movement',
  expectedCash: 'Expected drawer',
  closingCash: 'Closing cash',
  cashVariance: 'Cash variance',
  invoiceCount: 'Invoices',
  salesTotal: 'Sales total',
  cashSales: 'Cash sales',
  returnsCount: 'Returns',
  returnsTotal: 'Returns total',
  expensesCount: 'Expenses',
  expensesTotal: 'Expenses total',
  purchasesTotal: 'Purchases',
  creditCollected: 'Credit collected',
  closedBy: 'Closed by',
  thankYouLine: 'Thank-you line',
  footerLine: 'Footer line',
  headerLine: 'Header line',
  receiptLabel: 'Receipt label',
  paperWidth: 'Paper width',
  showLogo: 'Show logo',
  showAddress: 'Show address',
  showPhone: 'Show phone',
  invoiceTitle: 'Invoice title',
  reportFooter: 'Report footer',
  paidAmount: 'Paid',
  billTotal: 'Bill total',
  productName: 'Product',
  quantity: 'Qty',
  stripDelta: 'Strip Δ',
  looseDelta: 'Loose Δ',
};

export type AuditChange = { field: string; from?: unknown; to?: unknown };
export type AuditFact = { key: string; label: string; value: string };

export function humanizeKey(key: string): string {
  if (AUDIT_FIELD_LABELS[key]) return AUDIT_FIELD_LABELS[key];
  if (key.includes('.')) {
    return key
      .split('.')
      .map((part) => AUDIT_FIELD_LABELS[part] || part.replace(/([a-z])([A-Z])/g, '$1 $2'))
      .join(' · ');
  }
  return key.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
}

export function formatAuditValue(key: string, v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) {
    if (!v.length) return '—';
    if (v.every((x) => typeof x === 'string' || typeof x === 'number')) {
      return v.join(', ');
    }
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  if (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()))) {
    const n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    if (/count|fails|items|created|updated|skipped|changed/i.test(key)) {
      return String(Math.round(n));
    }
    if (/cash|total|amount|price|sales|profit|discount|tax|variance|paid|loss|collected/i.test(key)) {
      return n.toLocaleString('en-PK', { maximumFractionDigits: 2 });
    }
  }
  return String(v);
}

export function extractChanges(meta: unknown): AuditChange[] {
  if (!meta || typeof meta !== 'object') return [];
  const changes = (meta as { changes?: unknown }).changes;
  if (!Array.isArray(changes)) return [];
  return changes.filter(
    (c): c is AuditChange =>
      c != null && typeof c === 'object' && typeof (c as AuditChange).field === 'string'
  );
}

function flattenFacts(obj: Record<string, unknown>, prefix = '', out: AuditFact[] = []): AuditFact[] {
  for (const [rawKey, value] of Object.entries(obj)) {
    if (HIDDEN_META_KEYS.has(rawKey)) continue;
    const key = prefix ? `${prefix}.${rawKey}` : rawKey;
    if (value != null && typeof value === 'object' && !Array.isArray(value)) {
      flattenFacts(value as Record<string, unknown>, key, out);
      continue;
    }
    if (value === undefined) continue;
    out.push({
      key,
      label: humanizeKey(key),
      value: formatAuditValue(key, value),
    });
  }
  return out;
}

/** Flat key/value facts from meta (excludes changes + item arrays). */
export function extractFacts(meta: unknown): AuditFact[] {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return [];
  return flattenFacts(meta as Record<string, unknown>);
}

export type AuditItemRow = Record<string, unknown>;

export function extractItemRows(meta: unknown): AuditItemRow[] {
  if (!meta || typeof meta !== 'object') return [];
  const m = meta as Record<string, unknown>;
  for (const key of ['items', 'lines', 'overrideLines'] as const) {
    if (Array.isArray(m[key]) && m[key].length) {
      return m[key] as AuditItemRow[];
    }
  }
  return [];
}

export function itemRowLabel(row: AuditItemRow): string {
  return String(
    row.productName || row.name || row.sku || row.productId || row.field || 'Item'
  );
}

export function metaWithoutStructured(meta: unknown): unknown {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return meta;
  const copy = { ...(meta as Record<string, unknown>) };
  for (const k of HIDDEN_META_KEYS) delete copy[k];
  // Facts renderer already shows flat keys — only keep leftover nested oddities via empty check
  return Object.keys(copy).length ? null : null;
}
