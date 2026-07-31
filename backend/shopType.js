/** Keep in sync with src/lib/shopType.ts */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const SHOP_TYPES = ['general', 'pharmacy'];
export const DEFAULT_SHOP_TYPE = 'general';

/** Build-time mode: choose = show setup picker; pharmacy|general = locked edition. */
export const SHOP_TYPE_MODES = ['choose', 'general', 'pharmacy'];
export const DEFAULT_SHOP_TYPE_MODE = 'choose';

export function normalizeShopType(raw) {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return SHOP_TYPES.includes(v) ? v : DEFAULT_SHOP_TYPE;
}

/**
 * Normalize SHOP_TYPE env / build metadata.
 * @returns {'choose' | 'general' | 'pharmacy'}
 */
export function normalizeShopTypeMode(raw) {
  const key = String(raw ?? DEFAULT_SHOP_TYPE_MODE)
    .trim()
    .toLowerCase();
  if (!key || key === 'choose' || key === 'ask' || key === 'select') return 'choose';
  if (key === 'pharmacy' || key === 'general') return key;
  throw new Error(
    `Invalid SHOP_TYPE "${raw}". Use choose (setup picker), pharmacy, or general.`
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
      // Legacy metadata without shopTypeMode = universal setup picker.
      if (meta?.shopType != null) return normalizeShopTypeMode(meta.shopType);
    } catch {
      /* fall through */
    }
  }
  return DEFAULT_SHOP_TYPE_MODE;
}

/**
 * Runtime mode. Unlike DB_PROVIDER, shop type does not affect any generated
 * artifact, so SHOP_TYPE needs no regenerate to take effect during development.
 * Packaged builds ignore the env var so a shipped edition cannot be flipped by
 * whoever launches the app.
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

export function isShopTypeLocked(mode = readBuiltShopTypeMode()) {
  return mode === 'pharmacy' || mode === 'general';
}

/** Effective shop type for first-run setup (ignores client when build is locked). */
export function resolveSetupShopType(mode, clientShopType) {
  if (isShopTypeLocked(mode)) return mode;
  return normalizeShopType(clientShopType);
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
  };
}

/** Seed company / footer copy for first-run invoice settings. */
export function getShopTypeSeedIdentity(shopType = DEFAULT_SHOP_TYPE) {
  if (normalizeShopType(shopType) === 'pharmacy') {
    return {
      companyName: 'My Pharmacy',
      footerText: 'Thank you for trusting us with your health!',
    };
  }
  return {
    companyName: 'My Shop',
    footerText: 'Thank you for your business!',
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
        invoiceTitle: 'TAX INVOICE',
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
      invoiceTitle: 'TAX INVOICE',
      reportTitle: 'SALES REPORT',
    },
  };
}

const GENERAL_FOOTER = getShopTypeSeedIdentity('general').footerText;
const PHARMACY_FOOTER = getShopTypeSeedIdentity('pharmacy').footerText;
const GENERAL_THANK = getShopTypePrintSeed('general').thermal.thankYouLine;
const PHARMACY_THANK = getShopTypePrintSeed('pharmacy').thermal.thankYouLine;

/**
 * If footer is empty or still the other edition's default, swap to this edition's copy.
 * Custom shop footers are left alone.
 */
export function resolveEditionFooterText(shopType, currentFooter) {
  const type = normalizeShopType(shopType);
  const wanted = getShopTypeSeedIdentity(type).footerText;
  const raw = String(currentFooter || '').trim();
  if (!raw) return wanted;
  if (type === 'pharmacy' && raw === GENERAL_FOOTER) return wanted;
  if (type === 'general' && raw === PHARMACY_FOOTER) return wanted;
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
  // Titles stay shared — never force pharmacy-specific receipt/invoice/report names.
  tpl.thermal = thermal;
  return tpl;
}

/** Locked builds always use the baked edition — never trust client/DB drift. */
export function enforceEditionShopType(tpl, mode) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  if (!isShopTypeLocked(mode)) return tpl;
  tpl.shopType = mode;
  if (mode === 'pharmacy') tpl.showBatchExpiry = true;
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
  return tpl;
}
