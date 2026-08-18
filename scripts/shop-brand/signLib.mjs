/**
 * Sign Payilo shop-brand JWTs. Used by the CLI and the DEV-only Brand Studio
 * Vite plugin. Never imported by the POS backend or the packaged renderer.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { importPKCS8, SignJWT } from 'jose';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.join(__dirname, '..', '..');
export const EXPECTED_TYP = 'payilo-shop-brand-v1';
export const MAX_ICON_BYTES = 800 * 1024;
export const SHOP_ICON_FILE = 'branding-icon.png';
export const APP_ICON_FILE = 'branding-app-icon.png';

const log = {
  info: (msg) => console.log(msg),
  warn: (msg) => console.warn(msg),
};

export const SHOP_LIMITS = {
  name: 80,
  phone: 30,
  email: 60,
  address: 120,
  footerText: 500,
};

/** Sidebar / login / window title + Powered-by print line. */
export const APP_LIMITS = {
  name: 80,
  shortName: 24,
  tagline: 80,
  promoThermal: 80,
  promoA4: 80,
  promoReport: 80,
};

function asBool(v, fallback) {
  return typeof v === 'boolean' ? v : fallback;
}

function clampLabel(v, max, fallback) {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : fallback;
}

/** Receipt/A4 layout in the JWT. Printer name / tax / day-close stay out. */
export function sanitizePrint(raw, logger = log) {
  if (!raw || typeof raw !== 'object') {
    logger.info('print: omitted');
    return undefined;
  }
  const t = raw.thermal && typeof raw.thermal === 'object' ? raw.thermal : {};
  const a = raw.a4 && typeof raw.a4 === 'object' ? raw.a4 : {};
  const cashier = asBool(t.showCashierLine, asBool(t.showSalesman, true));
  const print = {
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
  logger.info('print: thermal + a4 included');
  return print;
}

export function readPrivateKeyPem() {
  const inline = process.env.SHOP_BRAND_PRIVATE_KEY || process.env.LICENSE_PRIVATE_KEY || '';
  if (inline.includes('BEGIN')) return inline.replace(/\\n/g, '\n');
  const keyPath =
    process.env.SHOP_BRAND_PRIVATE_KEY_PATH ||
    process.env.LICENSE_PRIVATE_KEY_PATH ||
    path.join(REPO_ROOT, 'shops', 'private.pem');
  const resolved = keyPath.startsWith('~')
    ? path.join(process.env.HOME || '', keyPath.slice(1))
    : path.resolve(keyPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(
      `Private key not found (${resolved}). Set SHOP_BRAND_PRIVATE_KEY_PATH or put shops/private.pem on this machine.`
    );
  }
  return fs.readFileSync(resolved, 'utf8');
}

function clamp(value, max) {
  return String(value || '').trim().slice(0, max);
}

function clampField(spec, key, logger = log) {
  const max = SHOP_LIMITS[key];
  const raw = String(spec[key] || '').trim();
  if (raw.length > max) logger.warn(`${key}: ${raw.length} chars → truncated to ${max}`);
  else logger.info(`${key}: ${raw.length} / ${max}`);
  return raw.slice(0, max);
}

function optionalField(spec, key, logger = log) {
  if (!Object.prototype.hasOwnProperty.call(spec, key) || !String(spec[key] || '').trim()) {
    logger.info(`${key}: omitted`);
    return undefined;
  }
  return clampField(spec, key, logger);
}

/** Nested `shop` block, or legacy flat JSON. */
export function shopFieldsFromSpec(spec) {
  return spec?.shop && typeof spec.shop === 'object' ? spec.shop : spec;
}

export function resolveShopIconPath(spec) {
  const shop = shopFieldsFromSpec(spec);
  return String(shop?.icon || spec?.icon || spec?.iconPath || '').trim();
}

export function resolveAppIconPath(spec) {
  const app = spec?.app && typeof spec.app === 'object' ? spec.app : null;
  return String(app?.icon || spec?.appIcon || '').trim();
}

export function buildShopFromSpec(spec, logger = log) {
  const src = shopFieldsFromSpec(spec);
  const shop = { name: clampField(src, 'name', logger) };
  for (const key of Object.keys(SHOP_LIMITS)) {
    if (key === 'name') continue;
    const value = optionalField(src, key, logger);
    if (value) shop[key] = value;
  }
  if (!shop.name) throw new Error('JSON must include shop.name');
  return shop;
}

export function buildAppFromSpec(spec, logger = log) {
  const raw = spec?.app && typeof spec.app === 'object' ? spec.app : null;
  if (!raw) {
    logger.info('app: omitted (Payilo chrome from branding.ts)');
    return undefined;
  }
  const name = clamp(raw.name, APP_LIMITS.name);
  if (!name) {
    logger.info('app: omitted (no name)');
    return undefined;
  }
  logger.info(`app.name: ${name.length} / ${APP_LIMITS.name}`);
  const app = { name };
  for (const key of Object.keys(APP_LIMITS)) {
    if (key === 'name') continue;
    const max = APP_LIMITS[key];
    const value = clamp(raw[key], max);
    if (value) {
      logger.info(`app.${key}: ${value.length} / ${max}`);
      app[key] = value;
    }
  }
  if (!app.promoThermal && !app.promoA4 && !app.promoReport && raw.promo) {
    const legacy = clamp(raw.promo, 80);
    app.promoThermal = app.promoA4 = app.promoReport = legacy;
  }
  return app;
}

export async function prepareIconBuffer(raw) {
  if (!raw || !raw.length) return { skip: 'no icon bytes' };
  if (raw.length > 4 * 1024 * 1024) return { skip: 'icon file larger than 4MB' };
  try {
    const meta = await sharp(raw).metadata();
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (w < 32 || h < 32) return { skip: `icon too small (${w}×${h})` };
    if (w > 2048 || h > 2048) return { skip: `icon too large (${w}×${h}, max 2048)` };
    const png = await sharp(raw)
      .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    if (png.length > MAX_ICON_BYTES) return { skip: 'processed icon still over 800KB' };
    return { png };
  } catch (err) {
    return { skip: `could not read icon (${err.message || err})` };
  }
}

export async function prepareIconFromPath(iconPath, baseDir) {
  if (!iconPath) return { skip: 'no icon path' };
  const resolved = iconPath.startsWith('~')
    ? path.join(process.env.HOME || '', iconPath.slice(1))
    : path.isAbsolute(iconPath)
      ? iconPath
      : path.resolve(baseDir, iconPath);
  if (!fs.existsSync(resolved)) return { skip: `icon not found: ${resolved}` };
  return prepareIconBuffer(fs.readFileSync(resolved));
}

export function dataUrlToBuffer(dataUrl) {
  const m = String(dataUrl || '').match(/^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/);
  if (!m) return null;
  return Buffer.from(m[1], 'base64');
}

export function sanitizeStem(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return s || 'shop';
}

export async function signPayload(payload) {
  const pem = readPrivateKeyPem();
  const key = await importPKCS8(pem, 'RS256');
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', typ: EXPECTED_TYP })
    .setIssuer('payilo-license-platform')
    .setAudience('payilo-pos')
    .setIssuedAt()
    .sign(key);
}

function attachIcon(payload, png, fileName, shaKey, fileKey, logger, label) {
  if (!png) return;
  const sha = crypto.createHash('sha256').update(png).digest('hex');
  payload[fileKey] = fileName;
  payload[shaKey] = sha;
  logger.info(`${label} OK → ${fileName} (${png.length} bytes)`);
}

/**
 * Write branding.jwt + shop/app icons + readable payload JSON.
 * Does not copy anything into a shop data folder.
 */
export async function writeShopPack({ spec, outDir, iconPng, appIconPng, logger = log }) {
  const shop = buildShopFromSpec(spec, logger);
  const payload = { typ: EXPECTED_TYP, shop };
  const app = buildAppFromSpec(spec, logger);
  if (app) payload.app = app;
  const print = sanitizePrint(spec.print || spec.shop?.print, logger);
  if (print) payload.print = print;
  fs.mkdirSync(outDir, { recursive: true });

  if (iconPng) {
    fs.writeFileSync(path.join(outDir, SHOP_ICON_FILE), iconPng);
    attachIcon(payload, iconPng, SHOP_ICON_FILE, 'iconSha256', 'iconFile', logger, 'Shop icon');
  }
  if (appIconPng) {
    fs.writeFileSync(path.join(outDir, APP_ICON_FILE), appIconPng);
    attachIcon(payload, appIconPng, APP_ICON_FILE, 'appIconSha256', 'appIconFile', logger, 'App icon');
  }

  const jwt = await signPayload(payload);
  fs.writeFileSync(path.join(outDir, 'branding.jwt'), `${jwt}\n`);
  fs.writeFileSync(path.join(outDir, 'branding.payload.json'), `${JSON.stringify(payload, null, 2)}\n`);
  logger.info(`Wrote ${outDir}/branding.jwt`);
  return { payload, jwt, files: fs.readdirSync(outDir) };
}
