/**
 * Build a single-edition Electron installer.
 *
 * Usage:
 *   node scripts/build-edition.mjs general
 *   node scripts/build-edition.mjs pharmacy
 *   node scripts/build-edition.mjs pharmacy --dir   (unpacked, no NSIS)
 *   node scripts/build-edition.mjs pharmacy --publish
 */
import { createRequire } from 'module';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

const EDITIONS = {
  general: {
    productName: 'Payilo General',
    appId: 'com.payilo.pos.general',
    artifactPrefix: 'Payilo-General-Setup',
  },
  pharmacy: {
    productName: 'Payilo Pharmacy',
    appId: 'com.payilo.pos.pharmacy',
    artifactPrefix: 'Payilo-Pharmacy-Setup',
  },
  mobile: {
    productName: 'Payilo Mobile',
    appId: 'com.payilo.pos.mobile',
    artifactPrefix: 'Payilo-Mobile-Setup',
  },
  cafe: {
    productName: 'Payilo Cafe',
    appId: 'com.payilo.pos.cafe',
    artifactPrefix: 'Payilo-Cafe-Setup',
  },
};

const BUILDABLE = new Set(['general', 'pharmacy', 'mobile']);

const EDITION_APP = {
  general: '@payilo/app-general',
  pharmacy: '@payilo/app-pharmacy',
  mobile: '@payilo/app-mobile',
};

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')));
const edition = (args[0] || '').trim().toLowerCase();

if (!edition || !EDITIONS[edition]) {
  console.error(`Usage: node scripts/build-edition.mjs <${Object.keys(EDITIONS).join('|')}> [--dir] [--publish]`);
  process.exit(1);
}

if (!BUILDABLE.has(edition) && !flags.has('--allow-stub')) {
  console.error(
    `Edition "${edition}" is not release-ready yet. Use general|pharmacy|mobile, or pass --allow-stub to force.`
  );
  process.exit(1);
}

const meta = EDITIONS[edition];
const appWorkspace = EDITION_APP[edition];
require('../electron/loadEnv.cjs').loadLicenseEnv();

const env = {
  ...process.env,
  VITE_SHOP_EDITION: edition,
  SHOP_EDITION: edition,
};

function run(cmd) {
  console.log(`\n> ${cmd}\n`);
  execSync(cmd, { stdio: 'inherit', env, cwd: root });
}

function writeEditionJson(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'edition.json');
  fs.writeFileSync(file, JSON.stringify({ edition, productName: meta.productName }, null, 2) + '\n');
  console.log(`Wrote ${path.relative(root, file)}`);
}

// Same pipeline as electron:build, with edition app Vite build
run('npm run license:assert-release-env');
run('npm run packaging:assert');
run('npm run icons:prepare');
run(`npm run build -w ${appWorkspace}`);
run('npm run frontend:assert-dist');
writeEditionJson(path.join(root, 'dist'));
run('npm run license:copy-public-key');
run('npm run electron:rebuild-native');
run('npm run backend:obfuscate');
run('npm run backend:assert-dist');
writeEditionJson(path.join(root, 'backend-dist'));

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const baseBuild = pkg.build || {};
const overridePath = path.join(root, 'build', `electron-builder.${edition}.json`);
fs.mkdirSync(path.dirname(overridePath), { recursive: true });
const merged = {
  ...baseBuild,
  appId: meta.appId,
  productName: meta.productName,
  win: {
    ...(baseBuild.win || {}),
    artifactName: `${meta.artifactPrefix}-\${version}.\${ext}`,
  },
  mac: {
    ...(baseBuild.mac || {}),
    artifactName: `${meta.artifactPrefix.replace('-Setup', '')}-\${version}-\${arch}.\${ext}`,
  },
  linux: {
    ...(baseBuild.linux || {}),
    artifactName: `${meta.artifactPrefix.replace('-Setup', '')}-\${version}.\${ext}`,
  },
};
fs.writeFileSync(overridePath, JSON.stringify(merged, null, 2) + '\n');
console.log(`Wrote ${path.relative(root, overridePath)}`);

const ebArgs = [
  'electron-builder',
  flags.has('--dir') ? '--dir' : '',
  flags.has('--publish') ? '--publish always' : '',
  `--config=${overridePath}`,
]
  .filter(Boolean)
  .join(' ');

run(`npx ${ebArgs}`);
run('npm run electron:restore-node-native');

console.log(`\nOK: ${meta.productName} (${edition}) build finished.\n`);
