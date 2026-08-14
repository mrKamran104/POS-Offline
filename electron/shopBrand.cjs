const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PUBLIC_KEY_PATH = path.join(__dirname, 'license', 'public.pem');
const TOKEN_FILE = 'branding.jwt';
const ICON_FILE = 'branding-icon.png';
const EXPECTED_TYP = 'payilo-shop-brand-v1';
const MAX_ICON_BYTES = 800 * 1024;

function brandingTokenPath(userDataDir) {
  return path.join(userDataDir, TOKEN_FILE);
}

function brandingIconPath(userDataDir) {
  return path.join(userDataDir, ICON_FILE);
}

function emptyBrand() {
  return { locked: false, shop: null, iconDataUrl: null, error: null };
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
  const legacyPromo = typeof raw.promo === 'string' ? clamp(raw.promo, 80) : '';
  return {
    name,
    shortName: optionalClamp(raw, 'shortName', 24),
    tagline: optionalClamp(raw, 'tagline', 80),
    shortTagline: optionalClamp(raw, 'shortTagline', 40),
    phone: optionalClamp(raw, 'phone', 30),
    email: optionalClamp(raw, 'email', 60),
    address: optionalClamp(raw, 'address', 120),
    promoThermal: optionalClamp(raw, 'promoThermal', 80) || legacyPromo,
    promoA4: optionalClamp(raw, 'promoA4', 80) || legacyPromo,
    promoReport: optionalClamp(raw, 'promoReport', 80) || legacyPromo,
  };
}

function readIconDataUrl(userDataDir, expectedSha) {
  if (!expectedSha) return null;
  const file = brandingIconPath(userDataDir);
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

async function loadShopBrand(userDataDir) {
  const file = brandingTokenPath(userDataDir);
  if (!fs.existsSync(file)) return emptyBrand();
  try {
    const token = fs.readFileSync(file, 'utf8').trim();
    if (!token) return emptyBrand();
    const payload = await verifyBrandingToken(token);
    const shop = normalizeShop(payload.shop);
    if (!shop) {
      return { locked: false, shop: null, iconDataUrl: null, error: 'Branding token has no shop.name' };
    }
    const iconDataUrl = readIconDataUrl(userDataDir, payload.iconSha256);
    return { locked: true, shop, iconDataUrl, error: null };
  } catch (err) {
    return {
      locked: false,
      shop: null,
      iconDataUrl: null,
      error: err?.message || 'Invalid branding.jwt',
    };
  }
}

module.exports = {
  TOKEN_FILE,
  ICON_FILE,
  EXPECTED_TYP,
  loadShopBrand,
  brandingTokenPath,
  brandingIconPath,
};
