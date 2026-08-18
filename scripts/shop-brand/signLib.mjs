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

const log = {
  info: (msg) => console.log(msg),
  warn: (msg) => console.warn(msg),
};

export const SHOP_LIMITS = {
  name: 80,
  shortName: 24,
  tagline: 80,
  shortTagline: 40,
  phone: 30,
  email: 60,
  address: 120,
  promoThermal: 80,
  promoA4: 80,
  promoReport: 80,
  footerText: 500,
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

export function buildShopFromSpec(spec, logger = log) {
  const shop = { name: clampField(spec, 'name', logger) };
  for (const key of Object.keys(SHOP_LIMITS)) {
    if (key === 'name') continue;
    const value = optionalField(spec, key, logger);
    if (value) shop[key] = value;
  }
  if (!shop.promoThermal && !shop.promoA4 && !shop.promoReport && spec.promo) {
    const legacy = clamp(spec.promo, 80);
    shop.promoThermal = shop.promoA4 = shop.promoReport = legacy;
  }
  if (!shop.name) throw new Error('JSON must include "name"');
  return shop;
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

/**
 * Write branding.jwt + optional icon + readable payload JSON.
 * Does not copy anything into a shop data folder.
 */
export async function writeShopPack({ spec, outDir, iconPng, logger = log }) {
  const shop = buildShopFromSpec(spec, logger);
  const payload = { typ: EXPECTED_TYP, shop };
  const print = sanitizePrint(spec.print, logger);
  if (print) payload.print = print;
  fs.mkdirSync(outDir, { recursive: true });

  if (iconPng) {
    const sha = crypto.createHash('sha256').update(iconPng).digest('hex');
    fs.writeFileSync(path.join(outDir, 'branding-icon.png'), iconPng);
    payload.iconFile = 'branding-icon.png';
    payload.iconSha256 = sha;
    logger.info(`Icon OK → branding-icon.png (${iconPng.length} bytes)`);
  }

  const jwt = await signPayload(payload);
  fs.writeFileSync(path.join(outDir, 'branding.jwt'), `${jwt}\n`);
  fs.writeFileSync(path.join(outDir, 'branding.payload.json'), `${JSON.stringify(payload, null, 2)}\n`);
  logger.info(`Wrote ${outDir}/branding.jwt`);
  return { payload, jwt, files: fs.readdirSync(outDir) };
}
