/**
 * Sign generic Payilo JWTs into electron/branding/{pharmacy,general}/
 * for extraResources. Run on the laptop that has shops/private.pem.
 *
 *   SHOP_BRAND_PRIVATE_KEY_PATH=shops/private.pem npm run shop-brand:bundle
 */
import fs from 'fs';
import path from 'path';
import {
  prepareIconFromPath,
  REPO_ROOT,
  writeShopPack,
} from './signLib.mjs';

const EDITIONS = [
  { id: 'pharmacy', json: 'shops/bundled-pharmacy.json' },
  { id: 'general', json: 'shops/bundled-retail.json' },
];

for (const edition of EDITIONS) {
  const inputPath = path.join(REPO_ROOT, edition.json);
  const spec = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const iconResult = await prepareIconFromPath(
    String(spec.icon || '').trim(),
    path.dirname(inputPath)
  );
  if (iconResult.skip) console.warn(`[${edition.id}] Icon skipped: ${iconResult.skip}`);
  const outDir = path.join(REPO_ROOT, 'electron', 'branding', edition.id);
  await writeShopPack({ spec, outDir, iconPng: iconResult.png });
  const payloadCopy = path.join(outDir, 'branding.payload.json');
  if (fs.existsSync(payloadCopy)) fs.unlinkSync(payloadCopy);
  console.log(`[${edition.id}] bundled brand → ${path.relative(REPO_ROOT, outDir)}`);
}
