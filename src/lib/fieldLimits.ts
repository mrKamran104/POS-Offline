import { PrintTemplateConfig } from '@/lib/print/types';

/** Receipt / invoice template text — thermal-safe lengths. */
export const PRINT_FIELD_LIMITS = {
  companyName: 48,
  address: 120,
  phone: 24,
  email: 60,
  footerText: 120,
  thermalHeaderLine: 60,
  thermalThankYouLine: 60,
  thermalFooterLine: 60,
  thermalReceiptLabel: 28,
  a4InvoiceTitle: 40,
  reportTitle: 60,
  reportFooter: 120,
} as const;

/** Settings page — locale, tax, inventory. */
export const SETTINGS_FIELD_LIMITS = {
  currencySymbol: 8,
  taxLabel: 20,
  lowStockMin: 1,
  lowStockMax: 500,
  expiryMin: 0,
  expiryMax: 365,
  taxRateMin: 0,
  taxRateMax: 100,
  genericNameMax: 80,
  packSizeMax: 40,
} as const;

export type PrintFieldKey = keyof typeof PRINT_FIELD_LIMITS;
export type SettingsTextFieldKey = 'currencySymbol' | 'taxLabel';

export function clampText(field: PrintFieldKey, value: string): string {
  return value.slice(0, PRINT_FIELD_LIMITS[field]);
}

export function getTextCountProps(field: PrintFieldKey, currentLength: number) {
  const max = PRINT_FIELD_LIMITS[field];
  const remaining = max - currentLength;
  return {
    counter:
      remaining <= 10 ? `${remaining} left` : `${currentLength}/${max} chars`,
    counterAtLimit: currentLength >= max,
  };
}

export function getSettingsTextCountProps(field: SettingsTextFieldKey, currentLength: number) {
  const max = SETTINGS_FIELD_LIMITS[field];
  const remaining = max - currentLength;
  if (remaining > 5) return {};
  return {
    counter: remaining <= 2 ? `${remaining} left` : `${currentLength}/${max}`,
    counterAtLimit: currentLength >= max,
  };
}

function parseDisplayNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/** Low stock — show units, not a silly max like 9999. */
export function getLowStockCounterProps(raw: string) {
  const n = parseDisplayNumber(raw);
  const max = SETTINGS_FIELD_LIMITS.lowStockMax;
  const units = n != null ? Math.floor(n) : null;
  return {
    counter: units != null ? `${units} units` : '— units',
    counterAtLimit: units != null && (units < SETTINGS_FIELD_LIMITS.lowStockMin || units > max),
  };
}

/** Expiry warning — show days ahead, not 3650. */
export function getExpiryDaysCounterProps(raw: string) {
  const n = parseDisplayNumber(raw);
  const max = SETTINGS_FIELD_LIMITS.expiryMax;
  const days = n != null ? Math.floor(n) : null;
  return {
    counter: days != null ? `${days} days` : '— days',
    counterAtLimit: days != null && (days < SETTINGS_FIELD_LIMITS.expiryMin || days > max),
  };
}

/** Tax rate — show as percentage. */
export function getTaxRateCounterProps(raw: string) {
  const n = parseDisplayNumber(raw);
  const max = SETTINGS_FIELD_LIMITS.taxRateMax;
  return {
    counter: n != null ? `${n}%` : '—%',
    counterAtLimit: n != null && (n < SETTINGS_FIELD_LIMITS.taxRateMin || n > max),
  };
}

/** @deprecated Prefer getLowStockCounterProps / getExpiryDaysCounterProps / getTaxRateCounterProps */
export function getNumericCountProps(raw: string, min: number, max: number) {
  const trimmed = raw.trim();
  const parsed = trimmed === '' ? null : Number(trimmed);
  const valid = parsed != null && Number.isFinite(parsed);
  const clamped = valid ? Math.min(max, Math.max(min, parsed!)) : null;
  return {
    counter: clamped == null ? `—/${max}` : `${clamped}/${max}`,
    counterAtLimit: clamped != null && clamped >= max,
  };
}

export function clampTemplateConfig(tpl: PrintTemplateConfig): PrintTemplateConfig {
  return {
    ...tpl,
    thermal: {
      ...tpl.thermal,
      receiptLabel: clampText('thermalReceiptLabel', tpl.thermal.receiptLabel || ''),
      headerLine: clampText('thermalHeaderLine', tpl.thermal.headerLine || ''),
      thankYouLine: clampText('thermalThankYouLine', tpl.thermal.thankYouLine || ''),
      footerLine: clampText('thermalFooterLine', tpl.thermal.footerLine || ''),
    },
    a4: {
      ...tpl.a4,
      invoiceTitle: clampText('a4InvoiceTitle', tpl.a4.invoiceTitle || ''),
      reportTitle: clampText('reportTitle', tpl.a4.reportTitle || ''),
      reportFooter: clampText('reportFooter', tpl.a4.reportFooter || ''),
    },
  };
}

export function clampCompanyFields(fields: {
  companyName: string;
  address: string;
  phone: string;
  email: string;
  footerText: string;
}) {
  return {
    companyName: clampText('companyName', fields.companyName || ''),
    address: clampText('address', fields.address || ''),
    phone: clampText('phone', fields.phone || ''),
    email: clampText('email', fields.email || ''),
    footerText: clampText('footerText', fields.footerText || ''),
  };
}

export function clampSettingsText(fields: { currencySymbol: string; taxLabel: string }) {
  return {
    currencySymbol: fields.currencySymbol.slice(0, SETTINGS_FIELD_LIMITS.currencySymbol),
    taxLabel: fields.taxLabel.slice(0, SETTINGS_FIELD_LIMITS.taxLabel),
  };
}
