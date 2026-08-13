/** Keep in sync with src/lib/shopType.ts and src/lib/branding.ts */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const SHOP_TYPES = ['general', 'pharmacy'];
/** Default edition when SHOP_TYPE / metadata missing. */
export const DEFAULT_SHOP_TYPE = 'pharmacy';

/** Build / runtime modes — choose picker removed; only locked editions. */
export const SHOP_TYPE_MODES = ['general', 'pharmacy'];
export const DEFAULT_SHOP_TYPE_MODE = 'pharmacy';

/** Keep in sync with src/lib/branding.ts EDITION_BRANDS.*.name */
export function getEditionProductName(shopType = DEFAULT_SHOP_TYPE) {
  return normalizeShopType(shopType) === 'general' ? 'Payilo Retail' : 'Payilo Pharmacy';
}

export function normalizeShopType(raw) {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'retail' || v === 'grocery' || v === 'kiryana' || v === 'mobile' || v === 'cafe') {
    return 'general';
  }
  return SHOP_TYPES.includes(v) ? v : DEFAULT_SHOP_TYPE;
}

/**
 * Normalize SHOP_TYPE env / build metadata.
 * Legacy choose/ask/select → default pharmacy.
 * @returns {'general' | 'pharmacy'}
 */
export function normalizeShopTypeMode(raw) {
  const key = String(raw ?? DEFAULT_SHOP_TYPE_MODE)
    .trim()
    .toLowerCase();
  if (!key || key === 'choose' || key === 'ask' || key === 'select') {
    return DEFAULT_SHOP_TYPE_MODE;
  }
  if (key === 'retail') return 'general';
  if (key === 'pharmacy' || key === 'general') return key;
  throw new Error(
    `Invalid SHOP_TYPE "${raw}". Use pharmacy (default) or general (Payilo Retail).`
  );
}

export function resolveShopTypeModeFromEnv() {
  return normalizeShopTypeMode(process.env.SHOP_TYPE);
}

/** Read shop type mode baked at generate/build time. */
export function readBuiltShopTypeMode() {
  const metaPath = path.join(__dirname, 'build-metadata.json');
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta?.shopTypeMode != null) return normalizeShopTypeMode(meta.shopTypeMode);
      if (meta?.shopType != null) return normalizeShopTypeMode(meta.shopType);
    } catch {
      /* fall through */
    }
  }
  return DEFAULT_SHOP_TYPE_MODE;
}

/**
 * Runtime mode. Packaged builds ignore env so a shipped edition cannot be flipped.
 */
export function resolveRuntimeShopTypeMode() {
  const built = readBuiltShopTypeMode();
  const envRaw = process.env.SHOP_TYPE;
  if (envRaw == null || String(envRaw).trim() === '') return built;

  const fromEnv = normalizeShopTypeMode(envRaw);
  if (fromEnv === built) return fromEnv;

  if (process.env.ELECTRON_IS_PACKAGED === '1') {
    console.warn(
      `Ignoring SHOP_TYPE=${fromEnv}: this build is locked to "${built}". ` +
        `Rebuild with SHOP_TYPE=${fromEnv} to change the shipped edition.`
    );
    return built;
  }

  console.log(`SHOP_TYPE=${fromEnv} overrides build metadata ("${built}") for this dev run.`);
  return fromEnv;
}

/** Editions are always locked (no setup picker). */
export function isShopTypeLocked(_mode = readBuiltShopTypeMode()) {
  return true;
}

/** Effective shop type for first-run setup — always the baked/runtime edition. */
export function resolveSetupShopType(mode, _clientShopType) {
  return normalizeShopTypeMode(mode);
}

export function defaultShowBatchExpiry(shopType) {
  return normalizeShopType(shopType) === 'pharmacy';
}

export function getShopTypeDefaults(shopType = DEFAULT_SHOP_TYPE) {
  const type = normalizeShopType(shopType);
  if (type === 'pharmacy') {
    return {
      shopType: 'pharmacy',
      showBatchExpiry: true,
      expiryWarnDays: 60,
      lowStockThreshold: 15,
      enableSuppliers: false,
      enablePurchases: false,
      enableCustomers: false,
      /** Retail receipt tax off — GST usually on supplier purchase invoices */
      taxEnabled: false,
      taxLabel: 'Sales Tax',
    };
  }
  return {
    shopType: 'general',
    showBatchExpiry: false,
    expiryWarnDays: 30,
    lowStockThreshold: 10,
    enableSuppliers: true,
    enablePurchases: true,
    enableCustomers: true,
    taxEnabled: false,
    taxLabel: 'VAT',
  };
}

/** Seed company / footer copy for first-run invoice settings. */
export function getShopTypeSeedIdentity(shopType = DEFAULT_SHOP_TYPE) {
  if (normalizeShopType(shopType) === 'pharmacy') {
    return {
      companyName: 'My Pharmacy',
      footerText:
        '1. Refunds are accepted only with the original receipt, within 7 days of purchase.\n2. No returns on sugar strips, unsealed syrups, inhalers, or fridge items.\n\nThank you for trusting us with your health.',
    };
  }
  return {
    companyName: 'My Shop',
    footerText:
      '1. Returns are accepted only with the original receipt, within 7 days of purchase.\n2. Opened, used, or perishable goods cannot be returned.\n\nThank you for shopping with us.',
  };
}

/**
 * Default receipt / A4 titles are the same for both editions.
 * Thank-you / footer lines differ (pharmacy vs general retail).
 */
export function getShopTypePrintSeed(shopType = DEFAULT_SHOP_TYPE) {
  const type = normalizeShopType(shopType);
  if (type === 'pharmacy') {
    return {
      thermal: {
        receiptLabel: 'SALE RECEIPT',
        thankYouLine: 'Get well soon — thank you!',
      },
      a4: {
        invoiceTitle: 'SALE INVOICE',
        reportTitle: 'SALES REPORT',
      },
    };
  }
  return {
    thermal: {
      receiptLabel: 'SALE RECEIPT',
      thankYouLine: 'Thank you for shopping with us!',
    },
    a4: {
      invoiceTitle: 'SALE INVOICE',
      reportTitle: 'SALES REPORT',
    },
  };
}

const GENERAL_FOOTER = getShopTypeSeedIdentity('general').footerText;
const PHARMACY_FOOTER = getShopTypeSeedIdentity('pharmacy').footerText;
const STALE_PHARMACY_FOOTERS = ['Thank you for trusting us with your health!'];
const STALE_GENERAL_FOOTERS = ['Thank you for your business!'];
const GENERAL_THANK = getShopTypePrintSeed('general').thermal.thankYouLine;
const PHARMACY_THANK = getShopTypePrintSeed('pharmacy').thermal.thankYouLine;

/**
 * If footer is empty or still a stock default, swap to this edition's copy.
 * Custom shop footers are left alone.
 */
export function resolveEditionFooterText(shopType, currentFooter) {
  const type = normalizeShopType(shopType);
  const wanted = getShopTypeSeedIdentity(type).footerText;
  const raw = String(currentFooter || '').trim();
  if (!raw) return wanted;
  if (type === 'pharmacy') {
    if (raw === GENERAL_FOOTER || STALE_GENERAL_FOOTERS.includes(raw) || STALE_PHARMACY_FOOTERS.includes(raw)) {
      return wanted;
    }
  } else if (raw === PHARMACY_FOOTER || STALE_PHARMACY_FOOTERS.includes(raw) || STALE_GENERAL_FOOTERS.includes(raw)) {
    return wanted;
  }
  return raw;
}

/**
 * Swap stale thank-you line when it still matches the other edition's default.
 */
export function upgradeStaleGeneralPrintCopy(tpl, shopType) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  const type = normalizeShopType(shopType);
  const wanted = getShopTypePrintSeed(type).thermal.thankYouLine;
  const thermal = tpl.thermal && typeof tpl.thermal === 'object' ? { ...tpl.thermal } : {};
  const current = String(thermal.thankYouLine || '').trim();
  if (
    !current ||
    (type === 'pharmacy' && current === GENERAL_THANK) ||
    (type === 'general' && current === PHARMACY_THANK)
  ) {
    thermal.thankYouLine = wanted;
  }
  tpl.thermal = thermal;
  return tpl;
}

/** Always force the baked edition into template config. */
export function enforceEditionShopType(tpl, mode) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  const edition = normalizeShopTypeMode(mode);
  tpl.shopType = edition;
  if (edition === 'pharmacy') tpl.showBatchExpiry = true;
  return tpl;
}

/** Fill in shop-type defaults for any fields the client left unset. Never overrides an explicit value. */
export function applyShopTypeDefaults(tpl) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  const shopType = normalizeShopType(tpl.shopType);
  const defaults = getShopTypeDefaults(shopType);
  tpl.shopType = shopType;
  if (shopType === 'pharmacy') {
    tpl.showBatchExpiry = true;
  } else if (tpl.showBatchExpiry === undefined) {
    tpl.showBatchExpiry = defaults.showBatchExpiry;
  }
  if (typeof tpl.enableCustomers !== 'boolean') {
    tpl.enableCustomers = defaults.enableCustomers;
  }
  if (typeof tpl.enableSuppliers !== 'boolean') {
    tpl.enableSuppliers = defaults.enableSuppliers;
  }
  if (typeof tpl.enablePurchases !== 'boolean') {
    tpl.enablePurchases = defaults.enablePurchases;
  }
  if (typeof tpl.taxEnabled !== 'boolean') {
    tpl.taxEnabled = defaults.taxEnabled === true;
  }
  if (typeof tpl.taxLabel !== 'string' || !String(tpl.taxLabel).trim()) {
    tpl.taxLabel = defaults.taxLabel || 'VAT';
  }
  return tpl;
}
