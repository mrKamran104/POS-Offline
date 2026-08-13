/** Keep in sync with src/lib/fieldLimits.ts */
import { UPLOADED_LOGO_URL } from './logoStorage.js';
import { defaultShowBatchExpiry, applyShopTypeDefaults } from './shopType.js';

export const PRINT_FIELD_LIMITS = {
  companyName: 48,
  address: 120,
  phone: 30,
  email: 60,
  footerText: 500,
  thermalHeaderLine: 60,
  thermalThankYouLine: 60,
  thermalFooterLine: 60,
  thermalReceiptLabel: 28,
  a4InvoiceTitle: 40,
  reportTitle: 60,
  reportFooter: 120,
};

export const SETTINGS_FIELD_LIMITS = {
  currencySymbol: 8,
  taxLabel: 20,
  lowStockMin: 1,
  lowStockMax: 500,
  expiryMin: 0,
  expiryMax: 365,
  taxRateMin: 0,
  taxRateMax: 100,
};

export function clampField(field, value) {
  const max = PRINT_FIELD_LIMITS[field] ?? SETTINGS_FIELD_LIMITS[field];
  if (!max) return value == null ? '' : String(value);
  return String(value ?? '').slice(0, max);
}

function clampNumeric(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export function sanitizeTemplateConfig(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const tpl = { ...raw };

  if (tpl.currencySymbol !== undefined) {
    tpl.currencySymbol = clampField('currencySymbol', tpl.currencySymbol) || 'Rs';
  }
  if (tpl.taxLabel !== undefined) {
    tpl.taxLabel = clampField('taxLabel', tpl.taxLabel) || 'VAT';
  }
  if (tpl.lowStockThreshold !== undefined) {
    tpl.lowStockThreshold = clampNumeric(
      tpl.lowStockThreshold,
      SETTINGS_FIELD_LIMITS.lowStockMin,
      SETTINGS_FIELD_LIMITS.lowStockMax,
      5
    );
  }
  if (tpl.expiryWarnDays !== undefined) {
    tpl.expiryWarnDays = clampNumeric(
      tpl.expiryWarnDays,
      SETTINGS_FIELD_LIMITS.expiryMin,
      SETTINGS_FIELD_LIMITS.expiryMax,
      30
    );
  }
  if (tpl.taxRatePercent !== undefined) {
    tpl.taxRatePercent = clampNumeric(
      tpl.taxRatePercent,
      SETTINGS_FIELD_LIMITS.taxRateMin,
      SETTINGS_FIELD_LIMITS.taxRateMax,
      0
    );
  }
  if (tpl.showBatchExpiry !== undefined) {
    tpl.showBatchExpiry = Boolean(tpl.showBatchExpiry);
  } else if (tpl.shopType !== undefined) {
    tpl.showBatchExpiry = defaultShowBatchExpiry(tpl.shopType);
  }
  // Shop type is chosen once at setup — fill any missing defaults, never override an explicit value.
  applyShopTypeDefaults(tpl);
  if (tpl.enableCustomers !== undefined) {
    tpl.enableCustomers = Boolean(tpl.enableCustomers);
  }
  if (tpl.enableQuotations !== undefined) {
    tpl.enableQuotations = Boolean(tpl.enableQuotations);
  }
  if (tpl.enableDayClose !== undefined) {
    tpl.enableDayClose = Boolean(tpl.enableDayClose);
  }
  if (tpl.confirmCashierOnBill !== undefined) {
    tpl.confirmCashierOnBill = Boolean(tpl.confirmCashierOnBill);
  }
  if (tpl.discountMode !== undefined) {
    tpl.discountMode = tpl.discountMode === 'percent' ? 'percent' : 'amount';
  }
  if (tpl.discountDefault !== undefined) {
    const n = Number(tpl.discountDefault);
    if (!Number.isFinite(n) || n <= 0) {
      tpl.discountDefault = 0;
    } else if (tpl.discountMode === 'percent' || tpl.discountMode === undefined) {
      tpl.discountDefault = Math.min(100, Math.round(n * 100) / 100);
    } else {
      tpl.discountDefault = Math.min(1_000_000, Math.round(n * 100) / 100);
    }
  }

  if (tpl.thermal && typeof tpl.thermal === 'object') {
    tpl.thermal = {
      ...tpl.thermal,
      receiptLabel: clampField('thermalReceiptLabel', tpl.thermal.receiptLabel),
      headerLine: clampField('thermalHeaderLine', tpl.thermal.headerLine),
      thankYouLine: clampField('thermalThankYouLine', tpl.thermal.thankYouLine),
      footerLine: clampField('thermalFooterLine', tpl.thermal.footerLine),
      showBatchExpiry: Boolean(tpl.thermal.showBatchExpiry),
    };
  }
  if (tpl.a4 && typeof tpl.a4 === 'object') {
    tpl.a4 = {
      ...tpl.a4,
      invoiceTitle: clampField('a4InvoiceTitle', tpl.a4.invoiceTitle),
      reportTitle: clampField('reportTitle', tpl.a4.reportTitle),
      reportFooter: clampField('reportFooter', tpl.a4.reportFooter),
      showBatchExpiry: Boolean(tpl.a4.showBatchExpiry),
    };
  }
  return tpl;
}

export function sanitizeInvoiceSettingsBody(body) {
  const out = { ...body };
  if (body.companyName !== undefined) out.companyName = clampField('companyName', body.companyName);
  if (body.address !== undefined) out.address = clampField('address', body.address);
  if (body.phone !== undefined) out.phone = clampField('phone', body.phone);
  if (body.email !== undefined) out.email = clampField('email', body.email);
  if (body.footerText !== undefined) out.footerText = clampField('footerText', body.footerText);
  if (body.templateConfig !== undefined) {
    out.templateConfig = sanitizeTemplateConfig(body.templateConfig);
  }
  return out;
}

export function sanitizeAboutSettingsBody(body) {
  const out = { ...body };
  if (body.logoUrl !== undefined) {
    if (body.logoUrl == null || body.logoUrl === '') {
      out.logoUrl = null;
    } else {
      const s = String(body.logoUrl).trim();
      if (s === UPLOADED_LOGO_URL || s.startsWith(`${UPLOADED_LOGO_URL}?`)) {
        out.logoUrl = UPLOADED_LOGO_URL;
      } else {
        out.logoUrl = null;
      }
    }
  }
  return out;
}
