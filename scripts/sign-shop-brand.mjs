/**
 * Sign a locked shop brand JWT for a POS data folder.
 *
 * Usage:
 *   SHOP_BRAND_PRIVATE_KEY_PATH=~/keys/license-private.pem \
 *     node scripts/sign-shop-brand.mjs shops/example.json
 *
 * Optional icon in JSON ("icon": "/path/to/logo.png") — skipped if missing/invalid.
 * Output: shops/out/<stem>/branding.jwt  (+ branding-icon.png when icon is used)
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { importPKCS8, SignJWT } from 'jose';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const EXPECTED_TYP = 'payilo-shop-brand-v1';
const MAX_ICON_BYTES = 800 * 1024;

function readPrivateKeyPem() {
  const inline = process.env.SHOP_BRAND_PRIVATE_KEY || process.env.LICENSE_PRIVATE_KEY || '';
  if (inline.includes('BEGIN')) return inline.replace(/\\n/g, '\n');
  const keyPath =
    process.env.SHOP_BRAND_PRIVATE_KEY_PATH ||
    process.env.LICENSE_PRIVATE_KEY_PATH ||
    '';
  if (!keyPath) {
    throw new Error(
      'Set SHOP_BRAND_PRIVATE_KEY_PATH (or LICENSE_PRIVATE_KEY_PATH) to your PKCS8 PEM.'
    );
  }
  const resolved = keyPath.startsWith('~')
    ? path.join(process.env.HOME || '', keyPath.slice(1))
    : path.resolve(keyPath);
  if (!fs.existsSync(resolved)) throw new Error(`Private key not found: ${resolved}`);
  return fs.readFileSync(resolved, 'utf8');
}

function clamp(value, max) {
  return String(value || '').trim().slice(0, max);
}

async function prepareIcon(iconPath, baseDir) {
  if (!iconPath) return { skip: 'no icon path' };
  const resolved = iconPath.startsWith('~')
    ? path.join(process.env.HOME || '', iconPath.slice(1))
    : path.isAbsolute(iconPath)
      ? iconPath
      : path.resolve(baseDir, iconPath);
  if (!fs.existsSync(resolved)) return { skip: `icon not found: ${resolved}` };
  const raw = fs.readFileSync(resolved);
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

const inputArg = process.argv[2];
if (!inputArg) {
  console.error('Usage: node scripts/sign-shop-brand.mjs shops/example.json');
  process.exit(1);
}

const inputPath = path.resolve(inputArg);
if (!fs.existsSync(inputPath)) {
  console.error(`File not found: ${inputPath}`);
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const shop = {
  name: clamp(spec.name, 48),
  tagline: clamp(spec.tagline, 80),
  phone: clamp(spec.phone, 30),
  email: clamp(spec.email, 60),
  address: clamp(spec.address, 120),
  promo: clamp(spec.promo, 80),
};
if (!shop.name) {
  console.error('JSON must include "name"');
  process.exit(1);
}

const iconResult = await prepareIcon(String(spec.icon || spec.iconPath || '').trim(), path.dirname(inputPath));
const stem = path.basename(inputPath, path.extname(inputPath));
const outDir = path.join(root, 'shops', 'out', stem);
fs.mkdirSync(outDir, { recursive: true });

const payload = {
  typ: EXPECTED_TYP,
  shop,
};

if (iconResult.png) {
  const sha = crypto.createHash('sha256').update(iconResult.png).digest('hex');
  fs.writeFileSync(path.join(outDir, 'branding-icon.png'), iconResult.png);
  payload.iconFile = 'branding-icon.png';
  payload.iconSha256 = sha;
  console.log(`Icon OK → branding-icon.png (${iconResult.png.length} bytes)`);
} else if (iconResult.skip) {
  console.warn(`Icon skipped: ${iconResult.skip}`);
}

const pem = readPrivateKeyPem();
const key = await importPKCS8(pem, 'RS256');
const jwt = await new SignJWT(payload)
  .setProtectedHeader({ alg: 'RS256', typ: EXPECTED_TYP })
  .setIssuer('payilo-license-platform')
  .setAudience('payilo-pos')
  .setIssuedAt()
  .sign(key);

fs.writeFileSync(path.join(outDir, 'branding.jwt'), `${jwt}\n`);
console.log(`Wrote ${path.relative(root, outDir)}/branding.jwt`);
console.log('Copy branding.jwt (and branding-icon.png if present) into the shop data folder.');
console.log('See shops/README.md');
