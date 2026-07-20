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
}

export interface A4TemplateConfig {
  invoiceTitle: string;
  reportTitle: string;
  reportFooter: string;
  showLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  showEmail: boolean;
  showCustomer: boolean;
  showPayment: boolean;
  showSalesman: boolean;
}

export const DEFAULT_LOW_STOCK_THRESHOLD = 10;

export interface PrintTemplateConfig {
  currencySymbol: string;
  timezone: string;
  lowStockThreshold: number;
  /** When false, Day Close is hidden from nav and POS ignores close status. */
  enableDayClose: boolean;
  /** Add exclusive tax/VAT on (subtotal − discount). */
  taxEnabled: boolean;
  /** e.g. 5, 15, 18 */
  taxRatePercent: number;
  /** Receipt line label — VAT, GST, Tax */
  taxLabel: string;
  /** POS / stock: warn when expiry within N days */
  expiryWarnDays: number;
  thermal: ThermalTemplateConfig;
  a4: A4TemplateConfig;
}

export const DEFAULT_PRINT_TEMPLATE: PrintTemplateConfig = {
  currencySymbol: 'Rs',
  timezone: 'Asia/Karachi',
  lowStockThreshold: DEFAULT_LOW_STOCK_THRESHOLD,
  enableDayClose: true,
  taxEnabled: false,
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
  },
  a4: {
    invoiceTitle: 'TAX INVOICE',
    reportTitle: 'SALES REPORT',
    reportFooter: 'This is a computer-generated report.',
    showLogo: true,
    showAddress: true,
    showPhone: true,
    showEmail: true,
    showCustomer: true,
    showPayment: true,
    showSalesman: true,
  },
};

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
  const lowStockThreshold =
    typeof partial.lowStockThreshold === 'number' && partial.lowStockThreshold >= 1
      ? Math.min(9999, Math.floor(partial.lowStockThreshold))
      : DEFAULT_PRINT_TEMPLATE.lowStockThreshold;

  const taxRatePercent =
    typeof partial.taxRatePercent === 'number' && partial.taxRatePercent >= 0
      ? Math.min(100, partial.taxRatePercent)
      : DEFAULT_PRINT_TEMPLATE.taxRatePercent;
  const expiryWarnDays =
    typeof partial.expiryWarnDays === 'number' && partial.expiryWarnDays >= 0
      ? Math.min(3650, Math.floor(partial.expiryWarnDays))
      : DEFAULT_PRINT_TEMPLATE.expiryWarnDays;

  return {
    currencySymbol: partial.currencySymbol ?? DEFAULT_PRINT_TEMPLATE.currencySymbol,
    timezone: partial.timezone ?? DEFAULT_PRINT_TEMPLATE.timezone,
    lowStockThreshold,
    enableDayClose:
      typeof partial.enableDayClose === 'boolean'
        ? partial.enableDayClose
        : DEFAULT_PRINT_TEMPLATE.enableDayClose,
    taxEnabled:
      typeof partial.taxEnabled === 'boolean'
        ? partial.taxEnabled
        : DEFAULT_PRINT_TEMPLATE.taxEnabled,
    taxRatePercent,
    taxLabel: (partial.taxLabel || DEFAULT_PRINT_TEMPLATE.taxLabel).trim() || 'VAT',
    expiryWarnDays,
    thermal: { ...DEFAULT_PRINT_TEMPLATE.thermal, ...partial.thermal },
    a4: { ...DEFAULT_PRINT_TEMPLATE.a4, ...partial.a4 },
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
  topProducts: { name: string; quantity: number; revenue: number }[];
}
