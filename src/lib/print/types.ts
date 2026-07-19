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
  /** When false, Day Close is hidden from nav/dashboard and POS ignores close status. */
  enableDayClose: boolean;
  thermal: ThermalTemplateConfig;
  a4: A4TemplateConfig;
}

export const DEFAULT_PRINT_TEMPLATE: PrintTemplateConfig = {
  currencySymbol: 'Rs',
  timezone: 'Asia/Karachi',
  lowStockThreshold: DEFAULT_LOW_STOCK_THRESHOLD,
  enableDayClose: true,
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

  return {
    currencySymbol: partial.currencySymbol ?? DEFAULT_PRINT_TEMPLATE.currencySymbol,
    timezone: partial.timezone ?? DEFAULT_PRINT_TEMPLATE.timezone,
    lowStockThreshold,
    enableDayClose:
      typeof partial.enableDayClose === 'boolean'
        ? partial.enableDayClose
        : DEFAULT_PRINT_TEMPLATE.enableDayClose,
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
