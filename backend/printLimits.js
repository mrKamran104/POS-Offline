/** Keep in sync with src/lib/fieldLimits.ts */
import { UPLOADED_LOGO_URL } from './logoStorage.js';
import { defaultShowBatchExpiry, applyShopTypeDefaults } from './shopType.js';

export const PRINT_FIELD_LIMITS = {
  companyName: 48,
  address: 120,
  phone: 30,
  email: 60,
  footerText: 500,
  thermalReceiptLabel: 28,
  a4InvoiceTitle: 40,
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
  // Shop type is chosen once at setup — fill missing defaults; suppliers/purchases/quotes stay on.
  applyShopTypeDefaults(tpl);
  tpl.enableSuppliers = true;
  tpl.enablePurchases = true;
  tpl.enableQuotations = true;
  if (tpl.enableCustomers !== undefined) {
    tpl.enableCustomers = Boolean(tpl.enableCustomers);
  }
  if (tpl.enableDayClose !== undefined) {
    tpl.enableDayClose = Boolean(tpl.enableDayClose);
  }
  if (tpl.confirmCashierOnBill !== undefined) {
    tpl.confirmCashierOnBill = Boolean(tpl.confirmCashierOnBill);
  }
  if (tpl.taxEnabled !== undefined) {
    tpl.taxEnabled = Boolean(tpl.taxEnabled);
  }
  if (tpl.taxInclusive !== undefined) {
    tpl.taxInclusive = Boolean(tpl.taxInclusive);
  }
  if (tpl.fbr && typeof tpl.fbr === 'object') {
    const f = tpl.fbr;
    tpl.fbr = {
      enabled: Boolean(f.enabled),
      environment: String(f.environment || 'sandbox').toLowerCase() === 'production' ? 'production' : 'sandbox',
      apiToken: String(f.apiToken ?? f.token ?? '').trim().slice(0, 200),
      sellerNTNCNIC: String(f.sellerNTNCNIC ?? f.sellerNtn ?? '')
        .replace(/\D/g, '')
        .slice(0, 13),
      sellerProvince: String(f.sellerProvince || 'Punjab').trim().slice(0, 40) || 'Punjab',
      saleType: String(f.saleType || 'Goods at standard rate (default)').trim().slice(0, 120),
      defaultHsCode: String(f.defaultHsCode || '3004.9099').trim().slice(0, 20),
      defaultUom: String(f.defaultUom || 'Numbers, pieces, units').trim().slice(0, 80),
      scenarioId: String(f.scenarioId || 'SN001').trim().slice(0, 20),
      blockSaleOnFailure: Boolean(f.blockSaleOnFailure),
    };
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
    const { headerLine: _headerLine, thankYouLine: _thankYouLine, footerLine: _footerLine, ...thermalRest } = tpl.thermal;
    tpl.thermal = {
      ...thermalRest,
      receiptLabel: clampField('thermalReceiptLabel', thermalRest.receiptLabel),
      showBatchExpiry: Boolean(thermalRest.showBatchExpiry),
    };
  }
  if (tpl.a4 && typeof tpl.a4 === 'object') {
    const { reportTitle: _reportTitle, reportFooter: _reportFooter, reportShowLogo: _reportShowLogo, ...a4Rest } = tpl.a4;
    tpl.a4 = {
      ...a4Rest,
      invoiceTitle: clampField('a4InvoiceTitle', a4Rest.invoiceTitle),
      showBatchExpiry: Boolean(a4Rest.showBatchExpiry),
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
