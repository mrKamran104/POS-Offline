/**
 * Sign a locked shop brand JWT for a POS data folder.
 *
 * Usage:
 *   SHOP_BRAND_PRIVATE_KEY_PATH=shops/private.pem \
 *     node scripts/sign-shop-brand.mjs shops/ali-medical.json
 *
 * Output: shops/out/<stem>/branding.jwt (+ icon + branding.payload.json)
 */
import fs from 'fs';
import path from 'path';
import {
  prepareIconFromPath,
  REPO_ROOT,
  sanitizeStem,
  writeShopPack,
} from './shop-brand/signLib.mjs';

const inputArg = process.argv[2];
if (!inputArg) {
  console.error('Usage: node scripts/sign-shop-brand.mjs shops/bundled-pharmacy.json');
  process.exit(1);
}

const inputPath = path.resolve(inputArg);
if (!fs.existsSync(inputPath)) {
  console.error(`File not found: ${inputPath}`);
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const iconResult = await prepareIconFromPath(
  String(spec.icon || spec.iconPath || '').trim(),
  path.dirname(inputPath)
);
if (iconResult.skip) console.warn(`Icon skipped: ${iconResult.skip}`);

const stem = sanitizeStem(path.basename(inputPath, path.extname(inputPath)));
const outDir = path.join(REPO_ROOT, 'shops', 'out', stem);
await writeShopPack({ spec, outDir, iconPng: iconResult.png });
fs.writeFileSync(path.join(outDir, `${stem}.json`), `${JSON.stringify(spec, null, 2)}\n`);
console.log('Copy branding.jwt (and branding-icon.png if present) into the shop data folder.');
console.log('See shops/README.md');
