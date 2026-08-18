import { mergePrintTemplate, type A4TemplateConfig, type PrintTemplateConfig, type ThermalTemplateConfig } from '@/lib/print/types';

export type ShopBrandThermalPrint = {
  paperWidth: ThermalTemplateConfig['paperWidth'];
  receiptLabel: string;
  showLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  showEmail: boolean;
  showCustomer: boolean;
  showCashierLine: boolean;
  showPayment: boolean;
  showSalesman: boolean;
  showBatchExpiry: boolean;
};

export type ShopBrandA4Print = {
  invoiceTitle: string;
  showLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  showEmail: boolean;
  showCustomer: boolean;
  showPayment: boolean;
  showSalesman: boolean;
  showBatchExpiry: boolean;
};

export type ShopBrandPrint = {
  thermal: ShopBrandThermalPrint;
  a4: ShopBrandA4Print;
};

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asPaper(v: unknown, fallback: ThermalTemplateConfig['paperWidth']): ThermalTemplateConfig['paperWidth'] {
  return v === '58mm' || v === '80mm' ? v : fallback;
}

function asLabel(v: unknown, fallback: string, max: number): string {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : fallback;
}

/** JWT print block → overlay on invoice template. Missing print leaves DB/code defaults. */
export function applyBrandPrint(
  templateConfig: PrintTemplateConfig | null | undefined,
  print: ShopBrandPrint | null | undefined
): PrintTemplateConfig {
  const base = mergePrintTemplate(templateConfig);
  if (!print?.thermal && !print?.a4) return base;

  const t = print.thermal || ({} as ShopBrandThermalPrint);
  const a = print.a4 || ({} as ShopBrandA4Print);
  const cashier = asBool(t.showCashierLine, asBool(t.showSalesman, base.thermal.showCashierLine));

  const thermal: ThermalTemplateConfig = {
    ...base.thermal,
    paperWidth: asPaper(t.paperWidth, base.thermal.paperWidth),
    receiptLabel: asLabel(t.receiptLabel, base.thermal.receiptLabel, 40),
    showLogo: asBool(t.showLogo, base.thermal.showLogo),
    showAddress: asBool(t.showAddress, base.thermal.showAddress),
    showPhone: asBool(t.showPhone, base.thermal.showPhone),
    showEmail: asBool(t.showEmail, base.thermal.showEmail),
    showCustomer: asBool(t.showCustomer, base.thermal.showCustomer),
    showCashierLine: cashier,
    showSalesman: cashier,
    showPayment: asBool(t.showPayment, base.thermal.showPayment),
    showBatchExpiry: asBool(t.showBatchExpiry, base.thermal.showBatchExpiry),
  };

  const a4: A4TemplateConfig = {
    ...base.a4,
    invoiceTitle: asLabel(a.invoiceTitle, base.a4.invoiceTitle, 40),
    showLogo: asBool(a.showLogo, base.a4.showLogo),
    showAddress: asBool(a.showAddress, base.a4.showAddress),
    showPhone: asBool(a.showPhone, base.a4.showPhone),
    showEmail: asBool(a.showEmail, base.a4.showEmail),
    showCustomer: asBool(a.showCustomer, base.a4.showCustomer),
    showPayment: asBool(a.showPayment, base.a4.showPayment),
    showSalesman: asBool(a.showSalesman, base.a4.showSalesman),
    showBatchExpiry: asBool(a.showBatchExpiry, base.a4.showBatchExpiry),
  };

  return { ...base, thermal, a4 };
}

export function pickBrandPrintFromTemplate(tpl: PrintTemplateConfig): ShopBrandPrint {
  const t = tpl.thermal;
  const a = tpl.a4;
  return {
    thermal: {
      paperWidth: t.paperWidth,
      receiptLabel: t.receiptLabel,
      showLogo: t.showLogo,
      showAddress: t.showAddress,
      showPhone: t.showPhone,
      showEmail: t.showEmail,
      showCustomer: t.showCustomer,
      showCashierLine: t.showCashierLine || t.showSalesman,
      showPayment: t.showPayment,
      showSalesman: t.showCashierLine || t.showSalesman,
      showBatchExpiry: t.showBatchExpiry,
    },
    a4: {
      invoiceTitle: a.invoiceTitle,
      showLogo: a.showLogo,
      showAddress: a.showAddress,
      showPhone: a.showPhone,
      showEmail: a.showEmail,
      showCustomer: a.showCustomer,
      showPayment: a.showPayment,
      showSalesman: a.showSalesman,
      showBatchExpiry: a.showBatchExpiry,
    },
  };
}
