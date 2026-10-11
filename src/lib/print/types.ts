import { normalizeShopType, defaultShowBatchExpiry, getShopTypeDefaults, type ShopType } from '@/lib/shopType';
import { resolveBuildEdition } from '@/lib/branding';
import { normalizeDiscountMode, type DiscountInputMode } from '@/lib/discount';

export type { DiscountInputMode };

export type ThermalPaperWidth = '58mm' | '80mm';

/** FBR Digital Invoicing (real API) — credentials from shop Settings. */
export interface FbrTemplateConfig {
  enabled: boolean;
  environment: 'sandbox' | 'production';
  apiToken: string;
  /** True when a token is stored server-side (token itself is never sent to clients). */
  apiTokenConfigured?: boolean;
  sellerNTNCNIC: string;
  sellerProvince: string;
  saleType: string;
  defaultHsCode: string;
  defaultUom: string;
  scenarioId: string;
  blockSaleOnFailure: boolean;
}

export const DEFAULT_FBR_TEMPLATE: FbrTemplateConfig = {
  enabled: false,
  environment: 'sandbox',
  apiToken: '',
  sellerNTNCNIC: '',
  sellerProvince: 'Punjab',
  saleType: 'Goods at standard rate (default)',
  defaultHsCode: '3004.9099',
  defaultUom: 'Numbers, pieces, units',
  scenarioId: 'SN001',
  blockSaleOnFailure: false,
};

/** True when FBR is on and token + NTN are set (same rule as backend isFbrReady). */
export function isFbrReady(fbr?: Partial<FbrTemplateConfig> | null): boolean {
  if (!fbr?.enabled) return false;
  const token =
    String(fbr.apiToken || '').trim() || (fbr.apiTokenConfigured ? 'configured' : '');
  const ntn = String(fbr.sellerNTNCNIC || '').replace(/\D/g, '');
  return Boolean(token && ntn.length >= 7);
}

export interface ThermalTemplateConfig {
  paperWidth: ThermalPaperWidth;
  receiptLabel: string;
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
  showLogo: boolean;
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
  /** Always on — kept so older template JSON still merges. */
  enableSuppliers: boolean;
  /** Always on — kept so older template JSON still merges. */
  enablePurchases: boolean;
  /**
   * When false, Customers master page is hidden; POS uses bill-only guest name
   * (not saved to Customer Master). Credit sales require this on.
   */
  enableCustomers: boolean;
  /** Always on — kept so older template JSON still merges. */
  enableQuotations: boolean;
  /** When true, POS asks for cashier email + password before each bill save (shared PC). */
  confirmCashierOnBill: boolean;
  /** Add exclusive tax on (subtotal − discount). Usually off for pharmacy retail receipts. */
  taxEnabled: boolean;
  /** When tax is on: selling prices already include tax (extract, do not add). */
  taxInclusive: boolean;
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
  /** FBR Digital Invoicing — off until shop pastes token + NTN. */
  fbr: FbrTemplateConfig;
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
  enableCustomers: getShopTypeDefaults(resolveBuildEdition()).enableCustomers,
  enableQuotations: true,
  /** Shared counter — confirm cashier identity on every POS bill. */
  confirmCashierOnBill: true,
  taxEnabled: false,
  taxInclusive: false,
  /** Default discount input mode; shops can switch to amount in Settings. */
  discountMode: 'percent',
  discountDefault: 0,
  taxRatePercent: 0,
  taxLabel: 'VAT',
  expiryWarnDays: 30,
  fbr: { ...DEFAULT_FBR_TEMPLATE },
  thermal: {
    paperWidth: '80mm',
    receiptLabel: 'SALE RECEIPT',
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
    showLogo: true,
    showAddress: true,
    showPhone: true,
    showEmail: true,
    showCustomer: true,
    showPayment: true,
    showSalesman: true,
    showBatchExpiry: false,
  },
};

function omitDeadThermalFields(
  thermal: Partial<ThermalTemplateConfig> & Record<string, unknown>
): Partial<ThermalTemplateConfig> {
  const { headerLine: _h, thankYouLine: _t, footerLine: _f, ...rest } = thermal;
  return rest;
}

function omitDeadA4Fields(
  a4: Partial<A4TemplateConfig> & Record<string, unknown>
): Partial<A4TemplateConfig> {
  const { reportTitle: _rt, reportFooter: _rf, reportShowLogo: _rs, ...rest } = a4;
  return rest;
}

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

  const a4Partial = omitDeadA4Fields((partial.a4 || {}) as Partial<A4TemplateConfig> & Record<string, unknown>);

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
    enableSuppliers: true,
    enablePurchases: true,
    enableCustomers:
      typeof partial.enableCustomers === 'boolean'
        ? partial.enableCustomers
        : getShopTypeDefaults(shopType).enableCustomers ?? DEFAULT_PRINT_TEMPLATE.enableCustomers,
    enableQuotations: true,
    confirmCashierOnBill:
      typeof partial.confirmCashierOnBill === 'boolean'
        ? partial.confirmCashierOnBill
        : DEFAULT_PRINT_TEMPLATE.confirmCashierOnBill,
    taxEnabled:
      typeof partial.taxEnabled === 'boolean'
        ? partial.taxEnabled
        : DEFAULT_PRINT_TEMPLATE.taxEnabled,
    taxInclusive:
      typeof partial.taxInclusive === 'boolean'
        ? partial.taxInclusive
        : DEFAULT_PRINT_TEMPLATE.taxInclusive,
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
    fbr: (() => {
      const f = (partial.fbr || {}) as Partial<FbrTemplateConfig>;
      const env = String(f.environment || DEFAULT_FBR_TEMPLATE.environment).toLowerCase();
      return {
        enabled: typeof f.enabled === 'boolean' ? f.enabled : DEFAULT_FBR_TEMPLATE.enabled,
        environment: env === 'production' ? 'production' : 'sandbox',
        apiToken: String(f.apiToken || '').trim(),
        apiTokenConfigured: Boolean(f.apiTokenConfigured),
        sellerNTNCNIC: String(f.sellerNTNCNIC || '').replace(/\D/g, ''),
        sellerProvince:
          String(f.sellerProvince || DEFAULT_FBR_TEMPLATE.sellerProvince).trim() || 'Punjab',
        saleType: String(f.saleType || DEFAULT_FBR_TEMPLATE.saleType).trim(),
        defaultHsCode: String(f.defaultHsCode || DEFAULT_FBR_TEMPLATE.defaultHsCode).trim(),
        defaultUom: String(f.defaultUom || DEFAULT_FBR_TEMPLATE.defaultUom).trim(),
        scenarioId: String(f.scenarioId || DEFAULT_FBR_TEMPLATE.scenarioId).trim(),
        blockSaleOnFailure: Boolean(f.blockSaleOnFailure),
      };
    })(),
    thermal: {
      ...DEFAULT_PRINT_TEMPLATE.thermal,
      ...omitDeadThermalFields((partial.thermal || {}) as Partial<ThermalTemplateConfig> & Record<string, unknown>),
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
        String(a4Partial.invoiceTitle || '').trim().toUpperCase() === 'TAX INVOICE'
          ? DEFAULT_PRINT_TEMPLATE.a4.invoiceTitle
          : a4Partial.invoiceTitle || DEFAULT_PRINT_TEMPLATE.a4.invoiceTitle,
      showBatchExpiry:
        typeof a4Partial.showBatchExpiry === 'boolean'
          ? a4Partial.showBatchExpiry
          : DEFAULT_PRINT_TEMPLATE.a4.showBatchExpiry,
    },
  };
}
