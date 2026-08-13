import { normalizeShopType, defaultShowBatchExpiry, getShopTypeDefaults, type ShopType } from '@/lib/shopType';
import { resolveBuildEdition } from '@/lib/branding';
import { normalizeDiscountMode, type DiscountInputMode } from '@/lib/discount';

export type { DiscountInputMode };

export type ThermalPaperWidth = '58mm' | '80mm';

export interface ThermalTemplateConfig {
  paperWidth: ThermalPaperWidth;
  receiptLabel: string;
  headerLine: string;
  thankYouLine: string;
  footerLine: string;
  showLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  showEmail: boolean;
  showCustomer: boolean;
  showCashierLine: boolean;
  showPayment: boolean;
  showSalesman: boolean;
  /** Windows printer name for silent print (desktop). Empty = system default. */
  printerName: string;
  /** Skip Windows print dialog when running in Electron. */
  silentPrint: boolean;
  /** Send ESC/POS drawer kick after thermal print (Windows desktop). */
  openCashDrawer: boolean;
  /** Print batch no. & expiry under each sold line (pharmacy). */
  showBatchExpiry: boolean;
}

export interface A4TemplateConfig {
  invoiceTitle: string;
  reportTitle: string;
  reportFooter: string;
  showLogo: boolean;
  /** Independent of invoice `showLogo` — A4 sales report header. */
  reportShowLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  showEmail: boolean;
  showCustomer: boolean;
  showPayment: boolean;
  showSalesman: boolean;
  /** Print batch no. & expiry under each sold line (pharmacy). */
  showBatchExpiry: boolean;
}

export const DEFAULT_LOW_STOCK_THRESHOLD = 10;

export type { ShopType };

export interface PrintTemplateConfig {
  currencySymbol: string;
  timezone: string;
  /** general · pharmacy — controls product fields & defaults */
  shopType: ShopType;
  /** When true, batch no. & expiry show in Item Master */
  showBatchExpiry: boolean;
  /** Default reorder for new products (Settings → Inventory alerts). */
  lowStockThreshold: number;
  /** When false, Day Close is hidden from nav and POS ignores close status. */
  enableDayClose: boolean;
  /** When false, Suppliers page and supplier payments are hidden. */
  enableSuppliers: boolean;
  /** When false, Purchases flow, returns, and purchase report are hidden. */
  enablePurchases: boolean;
  /**
   * When false, Customers master page is hidden; POS uses bill-only guest name
   * (not saved to Customer Master). Credit sales require this on.
   */
  enableCustomers: boolean;
  /** When false, Quotations is hidden from nav and the route redirects away. */
  enableQuotations: boolean;
  /** When true, POS asks for cashier email + password before each bill save (shared PC). */
  confirmCashierOnBill: boolean;
  /** Add exclusive tax on (subtotal − discount). Usually off for pharmacy retail receipts. */
  taxEnabled: boolean;
  /**
   * Default discount field on POS / Quotes / Purchases.
   * Bills still store the resolved currency amount.
   */
  discountMode: DiscountInputMode;
  /**
   * Prefill on each new POS line (0 = off). Percent of line gross.
   * Cashier can still clear or change per item. Purchases keep bill-level discount.
   */
  discountDefault: number;
  /** e.g. 5, 15, 18 */
  taxRatePercent: number;
  /** Receipt line label — VAT, GST, Tax */
  taxLabel: string;
  /** POS / stock: warn when expiry within N days */
  expiryWarnDays: number;
  /** True when a manager override PIN is stored (hash never sent to client). */
  managerPinConfigured?: boolean;
  thermal: ThermalTemplateConfig;
  a4: A4TemplateConfig;
}

export const DEFAULT_PRINT_TEMPLATE: PrintTemplateConfig = {
  currencySymbol: 'Rs',
  timezone: 'Asia/Karachi',
  shopType: resolveBuildEdition(),
  showBatchExpiry: defaultShowBatchExpiry(resolveBuildEdition()),
  lowStockThreshold: DEFAULT_LOW_STOCK_THRESHOLD,
  enableDayClose: true,
  enableSuppliers: true,
  enablePurchases: true,
  enableCustomers: true,
  enableQuotations: true,
  /** Shared counter — confirm cashier identity on every POS bill (Abuzar-style). */
  confirmCashierOnBill: true,
  taxEnabled: false,
  /** Default discount input mode; shops can switch to amount in Settings. */
  discountMode: 'percent',
  discountDefault: 0,
  taxRatePercent: 0,
  taxLabel: 'VAT',
  expiryWarnDays: 30,
  thermal: {
    paperWidth: '80mm',
    receiptLabel: 'SALE RECEIPT',
    headerLine: '',
    thankYouLine: 'Thank you for shopping with us!',
    footerLine: '',
    showLogo: false,
    showAddress: true,
    showPhone: true,
    showEmail: false,
    showCustomer: true,
    showCashierLine: true,
    showPayment: true,
    showSalesman: true,
    printerName: '',
    silentPrint: true,
    openCashDrawer: false,
    showBatchExpiry: false,
  },
  a4: {
    invoiceTitle: 'SALE INVOICE',
    reportTitle: 'SALES REPORT',
    reportFooter: 'This is a computer-generated report.',
    showLogo: true,
    reportShowLogo: true,
    showAddress: true,
    showPhone: true,
    showEmail: true,
    showCustomer: true,
    showPayment: true,
    showSalesman: true,
    showBatchExpiry: false,
  },
};

function asFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function mergePrintTemplate(
  partial?: Partial<PrintTemplateConfig> | null
): PrintTemplateConfig {
  if (!partial) {
    return {
      ...DEFAULT_PRINT_TEMPLATE,
      thermal: { ...DEFAULT_PRINT_TEMPLATE.thermal },
      a4: { ...DEFAULT_PRINT_TEMPLATE.a4 },
    };
  }

  const lowRaw = asFiniteNumber(partial.lowStockThreshold);
  const lowStockThreshold =
    lowRaw != null && lowRaw >= 1
      ? Math.min(500, Math.floor(lowRaw))
      : DEFAULT_PRINT_TEMPLATE.lowStockThreshold;

  const taxRaw = asFiniteNumber(partial.taxRatePercent);
  const taxRatePercent =
    taxRaw != null && taxRaw >= 0
      ? Math.min(100, taxRaw)
      : DEFAULT_PRINT_TEMPLATE.taxRatePercent;

  const expiryRaw = asFiniteNumber(partial.expiryWarnDays);
  const expiryWarnDays =
    expiryRaw != null && expiryRaw >= 0
      ? Math.min(365, Math.floor(expiryRaw))
      : DEFAULT_PRINT_TEMPLATE.expiryWarnDays;

  const a4Partial = partial.a4 || {};
  const reportShowLogo =
    typeof a4Partial.reportShowLogo === 'boolean'
      ? a4Partial.reportShowLogo
      : typeof a4Partial.showLogo === 'boolean'
        ? a4Partial.showLogo
        : DEFAULT_PRINT_TEMPLATE.a4.reportShowLogo;

  const shopType = normalizeShopType(partial.shopType);
  const showBatchExpiry =
    shopType === 'pharmacy'
      ? true
      : typeof partial.showBatchExpiry === 'boolean'
        ? partial.showBatchExpiry
        : defaultShowBatchExpiry(shopType);

  return {
    currencySymbol: partial.currencySymbol ?? DEFAULT_PRINT_TEMPLATE.currencySymbol,
    timezone: partial.timezone ?? DEFAULT_PRINT_TEMPLATE.timezone,
    shopType,
    showBatchExpiry,
    lowStockThreshold,
    enableDayClose:
      typeof partial.enableDayClose === 'boolean'
        ? partial.enableDayClose
        : DEFAULT_PRINT_TEMPLATE.enableDayClose,
    enableSuppliers:
      typeof partial.enableSuppliers === 'boolean'
        ? partial.enableSuppliers
        : getShopTypeDefaults(shopType).enableSuppliers ?? DEFAULT_PRINT_TEMPLATE.enableSuppliers,
    enablePurchases:
      typeof partial.enablePurchases === 'boolean'
        ? partial.enablePurchases
        : getShopTypeDefaults(shopType).enablePurchases ?? DEFAULT_PRINT_TEMPLATE.enablePurchases,
    enableCustomers:
      typeof partial.enableCustomers === 'boolean'
        ? partial.enableCustomers
        : getShopTypeDefaults(shopType).enableCustomers ?? DEFAULT_PRINT_TEMPLATE.enableCustomers,
    enableQuotations:
      typeof partial.enableQuotations === 'boolean'
        ? partial.enableQuotations
        : DEFAULT_PRINT_TEMPLATE.enableQuotations,
    confirmCashierOnBill:
      typeof partial.confirmCashierOnBill === 'boolean'
        ? partial.confirmCashierOnBill
        : DEFAULT_PRINT_TEMPLATE.confirmCashierOnBill,
    taxEnabled:
      typeof partial.taxEnabled === 'boolean'
        ? partial.taxEnabled
        : DEFAULT_PRINT_TEMPLATE.taxEnabled,
    discountMode: normalizeDiscountMode(
      partial.discountMode ?? DEFAULT_PRINT_TEMPLATE.discountMode
    ),
    discountDefault: (() => {
      const mode = normalizeDiscountMode(
        partial.discountMode ?? DEFAULT_PRINT_TEMPLATE.discountMode
      );
      const raw = asFiniteNumber(partial.discountDefault);
      if (raw == null || raw <= 0) return 0;
      if (mode === 'percent') return Math.min(100, Math.round(raw * 100) / 100);
      return Math.min(1_000_000, Math.round(raw * 100) / 100);
    })(),
    taxRatePercent,
    taxLabel: (partial.taxLabel || DEFAULT_PRINT_TEMPLATE.taxLabel).trim() || 'VAT',
    expiryWarnDays,
    managerPinConfigured: Boolean(partial.managerPinConfigured),
    thermal: {
      ...DEFAULT_PRINT_TEMPLATE.thermal,
      ...partial.thermal,
      showBatchExpiry:
        typeof partial.thermal?.showBatchExpiry === 'boolean'
          ? partial.thermal.showBatchExpiry
          : DEFAULT_PRINT_TEMPLATE.thermal.showBatchExpiry,
    },
    a4: {
      ...DEFAULT_PRINT_TEMPLATE.a4,
      ...a4Partial,
      invoiceTitle:
        !String(a4Partial.invoiceTitle || '').trim() ||
        String(a4Partial.invoiceTitle).trim().toUpperCase() === 'TAX INVOICE'
          ? DEFAULT_PRINT_TEMPLATE.a4.invoiceTitle
          : a4Partial.invoiceTitle,
      reportShowLogo,
      showBatchExpiry:
        typeof a4Partial.showBatchExpiry === 'boolean'
          ? a4Partial.showBatchExpiry
          : DEFAULT_PRINT_TEMPLATE.a4.showBatchExpiry,
    },
  };
}

export interface SalesReportRow {
  invoiceNumber: string;
  date: string;
  customerName: string;
  itemCount: number;
  total: number;
}

export interface SalesReportData {
  periodLabel: string;
  generatedAt: string;
  grossRevenue: number;
  totalRevenue: number;
  totalProfit: number;
  totalRefunds: number;
  totalTransactions: number;
  totalReturns: number;
  itemsSold: number;
  invoices: SalesReportRow[];
  topProducts: { name: string; quantity: number | string; revenue: number }[];
  showProfit?: boolean;
  billsNote?: string;
}
