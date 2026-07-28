/** Keep in sync with src/lib/shopType.ts */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const SHOP_TYPES = ['general', 'pharmacy', 'mobile', 'cafe'];
export const DEFAULT_SHOP_TYPE = 'general';

export function normalizeShopType(raw) {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'grocery') return 'general';
  return SHOP_TYPES.includes(v) ? v : DEFAULT_SHOP_TYPE;
}

function readEditionJsonNearServer() {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.join(here, 'edition.json'),
      path.join(here, '..', 'edition.json'),
      path.join(process.cwd(), 'edition.json'),
    ];
    for (const file of candidates) {
      if (!fs.existsSync(file)) continue;
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data?.edition) return normalizeShopType(data.edition);
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Edition locked at build / Electron start (`SHOP_EDITION` or edition.json).
 * Not changeable via Settings API.
 */
export function getBuiltEdition() {
  const fromEnv = process.env.SHOP_EDITION || process.env.VITE_SHOP_EDITION;
  if (fromEnv) return normalizeShopType(fromEnv);
  const fromFile = readEditionJsonNearServer();
  if (fromFile) return fromFile;
  return DEFAULT_SHOP_TYPE;
}

export function defaultShowBatchExpiry(shopType) {
  return normalizeShopType(shopType) === 'pharmacy';
}

export function getShopTypeDefaults(shopType = getBuiltEdition()) {
  const type = normalizeShopType(shopType);
  if (type === 'pharmacy') {
    return {
      shopType: 'pharmacy',
      showBatchExpiry: true,
      expiryWarnDays: 60,
      lowStockThreshold: 15,
      enableCustomers: false,
    };
  }
  if (type === 'mobile') {
    return {
      shopType: 'mobile',
      showBatchExpiry: false,
      expiryWarnDays: 30,
      lowStockThreshold: 5,
      enableCustomers: true,
    };
  }
  if (type === 'cafe') {
    return {
      shopType: 'cafe',
      showBatchExpiry: false,
      expiryWarnDays: 14,
      lowStockThreshold: 10,
      enableCustomers: true,
    };
  }
  return {
    shopType: 'general',
    showBatchExpiry: false,
    expiryWarnDays: 30,
    lowStockThreshold: 10,
    enableCustomers: true,
  };
}

/** Force template shopType (and pharmacy batch) to the built edition. */
export function applyBuiltEditionToTemplate(tpl) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  const edition = getBuiltEdition();
  const defaults = getShopTypeDefaults(edition);
  tpl.shopType = edition;
  if (edition === 'pharmacy') {
    tpl.showBatchExpiry = true;
  } else if (tpl.showBatchExpiry === undefined) {
    tpl.showBatchExpiry = defaults.showBatchExpiry;
  }
  if (typeof tpl.enableCustomers !== 'boolean') {
    tpl.enableCustomers = defaults.enableCustomers;
  }
  return tpl;
}
