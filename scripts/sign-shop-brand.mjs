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
  resolveAppIconPath,
  resolveShopIconPath,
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
const baseDir = path.dirname(inputPath);
const iconResult = await prepareIconFromPath(resolveShopIconPath(spec), baseDir);
if (iconResult.skip) console.warn(`Shop icon skipped: ${iconResult.skip}`);
const appIconResult = await prepareIconFromPath(resolveAppIconPath(spec), baseDir);
if (appIconResult.skip) console.warn(`App icon skipped: ${appIconResult.skip}`);

const stem = sanitizeStem(path.basename(inputPath, path.extname(inputPath)));
const outDir = path.join(REPO_ROOT, 'shops', 'out', stem);
await writeShopPack({
  spec,
  outDir,
  iconPng: iconResult.png,
  appIconPng: appIconResult.png,
});
fs.writeFileSync(path.join(outDir, `${stem}.json`), `${JSON.stringify(spec, null, 2)}\n`);
console.log('Copy branding.jwt, branding-icon.png, and branding-app-icon.png (if present) into the shop data folder.');
console.log('See shops/README.md');
