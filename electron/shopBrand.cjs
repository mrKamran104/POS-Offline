const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PUBLIC_KEY_PATH = path.join(__dirname, 'license', 'public.pem');
const TOKEN_FILE = 'branding.jwt';
const ICON_FILE = 'branding-icon.png';
const APP_ICON_FILE = 'branding-app-icon.png';
const EXPECTED_TYP = 'payilo-shop-brand-v1';
const MAX_ICON_BYTES = 800 * 1024;

function brandingTokenPath(userDataDir) {
  return path.join(userDataDir, TOKEN_FILE);
}

function brandingIconPath(userDataDir) {
  return path.join(userDataDir, ICON_FILE);
}

function asBool(v, fallback) {
  return typeof v === 'boolean' ? v : fallback;
}

function clampLabel(v, max, fallback) {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : fallback;
}

function normalizePrint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw.thermal && typeof raw.thermal === 'object' ? raw.thermal : {};
  const a = raw.a4 && typeof raw.a4 === 'object' ? raw.a4 : {};
  const cashier = asBool(t.showCashierLine, asBool(t.showSalesman, true));
  return {
    thermal: {
      paperWidth: t.paperWidth === '58mm' ? '58mm' : '80mm',
      receiptLabel: clampLabel(t.receiptLabel, 40, 'SALE RECEIPT'),
      showLogo: asBool(t.showLogo, false),
      showAddress: asBool(t.showAddress, true),
      showPhone: asBool(t.showPhone, true),
      showEmail: asBool(t.showEmail, false),
      showCustomer: asBool(t.showCustomer, true),
      showCashierLine: cashier,
      showPayment: asBool(t.showPayment, true),
      showSalesman: cashier,
      showBatchExpiry: asBool(t.showBatchExpiry, false),
    },
    a4: {
      invoiceTitle: clampLabel(a.invoiceTitle, 40, 'SALE INVOICE'),
      showLogo: asBool(a.showLogo, true),
      showAddress: asBool(a.showAddress, true),
      showPhone: asBool(a.showPhone, true),
      showEmail: asBool(a.showEmail, true),
      showCustomer: asBool(a.showCustomer, true),
      showPayment: asBool(a.showPayment, true),
      showSalesman: asBool(a.showSalesman, true),
      showBatchExpiry: asBool(a.showBatchExpiry, false),
    },
  };
}

function emptyBrand(error = null) {
  return {
    locked: false,
    shop: null,
    iconDataUrl: null,
    app: null,
    appIconDataUrl: null,
    error,
    source: null,
    print: null,
  };
}

function clamp(value, max) {
  const s = String(value || '').trim();
  return s.slice(0, max);
}

function optionalClamp(raw, key, max, fallback = '') {
  if (!Object.prototype.hasOwnProperty.call(raw, key)) return fallback;
  return clamp(raw[key], max);
}

function normalizeShop(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = clamp(raw.name, 80);
  if (!name) return null;
  return {
    name,
    phone: optionalClamp(raw, 'phone', 30),
    email: optionalClamp(raw, 'email', 60),
    address: optionalClamp(raw, 'address', 120),
    footerText: optionalClamp(raw, 'footerText', 500),
    promoThermal: optionalClamp(raw, 'promoThermal', 80),
    promoA4: optionalClamp(raw, 'promoA4', 80),
    promoReport: optionalClamp(raw, 'promoReport', 80),
  };
}

function normalizeApp(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = clamp(raw.name, 80);
  if (!name) return null;
  const legacyPromo = typeof raw.promo === 'string' ? clamp(raw.promo, 80) : '';
  return {
    name,
    shortName: optionalClamp(raw, 'shortName', 24),
    tagline: optionalClamp(raw, 'tagline', 80),
    promoThermal: optionalClamp(raw, 'promoThermal', 80) || legacyPromo,
    promoA4: optionalClamp(raw, 'promoA4', 80) || legacyPromo,
    promoReport: optionalClamp(raw, 'promoReport', 80) || legacyPromo,
  };
}

function readIconDataUrl(iconDir, expectedSha, iconFileName) {
  if (!expectedSha) return null;
  const file = path.join(iconDir, iconFileName || ICON_FILE);
  if (!fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  if (!buf.length || buf.length > MAX_ICON_BYTES) return null;
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  if (sha !== String(expectedSha).toLowerCase()) return null;
  const mime = buf[0] === 0x89 && buf[1] === 0x50 ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

async function verifyBrandingToken(token) {
  if (!fs.existsSync(PUBLIC_KEY_PATH)) {
    throw new Error('License public key missing. Run: npm run license:copy-public-key');
  }
  const { importSPKI, jwtVerify } = await import('jose');
  const pem = fs.readFileSync(PUBLIC_KEY_PATH, 'utf8');
  const key = await importSPKI(pem, 'RS256');
  const { payload, protectedHeader } = await jwtVerify(token, key, {
    issuer: 'payilo-license-platform',
    audience: 'payilo-pos',
    clockTolerance: 300,
  });
  const typ = String(protectedHeader.typ || payload.typ || '');
  if (typ !== EXPECTED_TYP) {
    throw new Error(`Unexpected branding token type "${typ}"`);
  }
  return payload;
}

async function loadTokenFromDir(dir, source) {
  const file = path.join(dir, TOKEN_FILE);
  if (!fs.existsSync(file)) return null;
  const token = fs.readFileSync(file, 'utf8').trim();
  if (!token) return null;
  const payload = await verifyBrandingToken(token);
  const shop = normalizeShop(payload.shop);
  if (!shop) {
    throw new Error('Branding token has no shop.name');
  }
  const iconDataUrl = readIconDataUrl(dir, payload.iconSha256, payload.iconFile);
  const app = normalizeApp(payload.app);
  const appIconDataUrl = readIconDataUrl(dir, payload.appIconSha256, payload.appIconFile || APP_ICON_FILE);
  return {
    locked: true,
    shop,
    iconDataUrl,
    app,
    appIconDataUrl,
    error: null,
    source,
    print: normalizePrint(payload.print),
  };
}

function bundledBrandDir(resourcesRoot, editionId) {
  const id = editionId === 'general' ? 'general' : 'pharmacy';
  return path.join(resourcesRoot, 'branding', id);
}

/**
 * Data-folder JWT wins (shop pack). Never copied/overwritten by the installer.
 * If missing or invalid, use the generic Payilo JWT shipped in extraResources.
 */
async function loadShopBrand(userDataDir, options = {}) {
  const bundledDir = options.bundledDir;
  try {
    const userBrand = await loadTokenFromDir(userDataDir, 'user');
    if (userBrand) return userBrand;
  } catch (err) {
    if (!bundledDir) {
      return emptyBrand(err?.message || 'Invalid branding.jwt');
    }
  }

  if (bundledDir) {
    try {
      const bundled = await loadTokenFromDir(bundledDir, 'bundled');
      if (bundled) return bundled;
    } catch (err) {
      return emptyBrand(err?.message || 'Invalid bundled branding.jwt');
    }
  }

  return emptyBrand();
}

module.exports = {
  TOKEN_FILE,
  ICON_FILE,
  APP_ICON_FILE,
  EXPECTED_TYP,
  loadShopBrand,
  brandingTokenPath,
  brandingIconPath,
  bundledBrandDir,
};
