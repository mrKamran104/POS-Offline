/**
 * Build the Payilo POS Electron installer (single build — shop type is
 * chosen at first-run setup, not baked into the installer).
 *
 * Usage:
 *   node scripts/build-edition.mjs
 *   node scripts/build-edition.mjs --dir       (unpacked, no NSIS)
 *   node scripts/build-edition.mjs --publish
 */
import { createRequire } from 'module';
import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')));
require('../electron/loadEnv.cjs').loadLicenseEnv();

function run(cmd) {
  console.log(`\n> ${cmd}\n`);
  execSync(cmd, { stdio: 'inherit', cwd: root });
}

run('npm run license:assert-release-env');
run('npm run packaging:assert');
run('npm run icons:prepare');
run('npm run build');
run('npm run frontend:assert-dist');
run('npm run license:copy-public-key');
run('npm run electron:rebuild-native');
run('npm run backend:obfuscate');
run('npm run backend:assert-dist');

const ebArgs = [
  'electron-builder',
  flags.has('--dir') ? '--dir' : '',
  flags.has('--publish') ? '--publish always' : '',
]
  .filter(Boolean)
  .join(' ');

run(`npx ${ebArgs}`);
run('npm run electron:restore-node-native');

console.log('\nOK: Payilo POS build finished.\n');
