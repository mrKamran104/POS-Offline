/**
 * Keep product names in sync with src/lib/branding.ts EDITION_BRANDS.
 * Electron/CJS cannot import the TS module directly.
 */
const DEFAULT_EDITION = 'pharmacy';

const EDITION_BRANDS = {
  pharmacy: {
    name: 'Payilo Pharmacy',
    tagline: 'Smart Billing for Pharmacies',
  },
  general: {
    name: 'Payilo Retail',
    tagline: 'Smart billing for every shop',
  },
};

function normalizeEdition(raw) {
  const v = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (v === 'general' || v === 'retail' || v === 'grocery' || v === 'kiryana') return 'general';
  if (v === 'pharmacy' || v === 'medical') return 'pharmacy';
  return DEFAULT_EDITION;
}

function getEditionBrand(edition) {
  return EDITION_BRANDS[normalizeEdition(edition)];
}

function getEditionProductName(edition) {
  return getEditionBrand(edition).name;
}

/** Browser / Electron window title: `Payilo Pharmacy | Smart Billing for Pharmacies` */
function getEditionWindowTitle(edition) {
  const b = getEditionBrand(edition);
  return `${b.name} | ${b.tagline}`;
}

function readBuiltEdition(metaPath) {
  try {
    const fs = require('fs');
    if (!fs.existsSync(metaPath)) return DEFAULT_EDITION;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    return normalizeEdition(meta.shopTypeMode ?? meta.shopType);
  } catch {
    return DEFAULT_EDITION;
  }
}

module.exports = {
  DEFAULT_EDITION,
  normalizeEdition,
  getEditionProductName,
  getEditionWindowTitle,
  readBuiltEdition,
};
