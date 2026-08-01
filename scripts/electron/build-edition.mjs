/**
 * Build the Payilo Electron installer for the active SHOP_TYPE edition
 * (pharmacy → Payilo Pharmacy, general → Payilo Retail).
 *
 * Usage:
 *   SHOP_TYPE=pharmacy node scripts/electron/build-edition.mjs
 *   SHOP_TYPE=general node scripts/electron/build-edition.mjs --dir
 *   node scripts/electron/build-edition.mjs --publish
 *
 * Patches package.json productName / appId / artifact names for the edition,
 * then restores the previous package.json after the build.
 */
import { createRequire } from 'module';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { packTargetsFromElectronBuilderArgs } from '../backend/pack-targets.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
require('../../electron/loadEnv.cjs').loadLicenseEnv();

/** Keep in sync with src/lib/branding.ts EDITION_BRANDS */
const EDITIONS = {
  pharmacy: {
    id: 'pharmacy',
    releaseFolder: 'pharmacy',
    productName: 'Payilo Pharmacy',
    appId: 'com.payilo.pharmacy',
    artifactStem: 'PayiloPharmacy',
    tagline: 'Smart Billing for Pharmacies',
    shortName: 'Payilo',
    description: 'Medical store billing and inventory',
  },
  general: {
    id: 'general',
    releaseFolder: 'retail',
    productName: 'Payilo Retail',
    appId: 'com.payilo.retail',
    artifactStem: 'PayiloRetail',
    tagline: 'Smart billing for every shop',
    shortName: 'Payilo',
    description: 'Smart billing and sales management for shops',
  },
};

function resolveEdition() {
  const raw = String(process.env.SHOP_TYPE || 'pharmacy')
    .trim()
    .toLowerCase();
  if (raw === 'general' || raw === 'retail') return EDITIONS.general;
  if (raw === 'choose' || raw === 'ask' || raw === 'select' || !raw) return EDITIONS.pharmacy;
  if (raw === 'pharmacy' || raw === 'medical') return EDITIONS.pharmacy;
  throw new Error(`Invalid SHOP_TYPE "${process.env.SHOP_TYPE}". Use pharmacy or general.`);
}

function run(cmd) {
  console.log(`\n> ${cmd}\n`);
  execSync(cmd, { stdio: 'inherit', cwd: root, env: process.env });
}

function writeWebManifest(edition) {
  const manifestPath = path.join(root, 'public', 'site.webmanifest');
  const manifest = {
    name: edition.productName,
    short_name: edition.shortName,
    description: edition.description,
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0f766e',
    icons: [
      {
        src: '/apple-touch-icon.png',
        sizes: '180x180',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/favicon.ico',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any maskable',
      },
      {
        src: '/PayiloLogo_1.png',
        sizes: '288x256',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

const edition = resolveEdition();
const pkgPath = path.join(root, 'package.json');
const pkgBackup = fs.readFileSync(pkgPath, 'utf8');
const pkg = JSON.parse(pkgBackup);

pkg.productName = edition.productName;
pkg.description = edition.description;
pkg.build = pkg.build || {};
pkg.build.directories = {
  ...(pkg.build.directories || {}),
  output: path.join('release', edition.releaseFolder),
};
pkg.build.appId = edition.appId;
pkg.build.productName = edition.productName;
pkg.build.win = { ...(pkg.build.win || {}), artifactName: `${edition.artifactStem}-Setup-\${version}.\${ext}` };
pkg.build.mac = {
  ...(pkg.build.mac || {}),
  artifactName: `${edition.artifactStem}-\${version}-\${arch}.\${ext}`,
};
pkg.build.linux = {
  ...(pkg.build.linux || {}),
  artifactName: `${edition.artifactStem}-\${version}.\${ext}`,
};

process.env.SHOP_TYPE = edition.id;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
writeWebManifest(edition);

console.log(`\nBuilding edition: ${edition.productName} (${edition.id})`);
console.log(`Output folder: release/${edition.releaseFolder}/\n`);

let buildError = null;
try {
  run('npm run license:assert-release-env');
  run('npm run packaging:assert');
  run('npm run icons:prepare');
  run('npm run build');
  run('npm run frontend:assert-dist');
  run('npm run license:copy-public-key');
  run('npm run backend:prisma:generate');

  // Keep only the Prisma engines needed for this electron-builder target set.
  const packTargets = packTargetsFromElectronBuilderArgs(argv);
  process.env.POS_PACK_TARGETS = packTargets.join(',');
  console.log(`POS_PACK_TARGETS=${process.env.POS_PACK_TARGETS}`);

  run('npm run backend:obfuscate');
  run('npm run backend:assert-dist');

  const ebArgs = [
    'electron-builder',
    flags.has('--dir') ? '--dir' : '',
    flags.has('--mac') ? '--mac' : '',
    flags.has('--win') ? '--win' : '',
    flags.has('--linux') ? '--linux' : '',
    flags.has('--x64') ? '--x64' : '',
    flags.has('--arm64') ? '--arm64' : '',
    flags.has('--publish') ? '--publish always' : '',
  ]
    .filter(Boolean)
    .join(' ');

  run(`npx ${ebArgs}`);
} catch (err) {
  buildError = err;
} finally {
  fs.writeFileSync(pkgPath, pkgBackup);
}

if (buildError) {
  console.error(`\nFAILED: ${edition.productName} build.\n`);
  process.exit(1);
}

console.log(`\nOK: ${edition.productName} build finished → release/${edition.releaseFolder}/\n`);
