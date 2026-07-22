/**
 * Fail release if backend-dist is missing / looks like plain source.
 * Usage: node scripts/assert-backend-dist.cjs
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'backend-dist');
const serverJs = path.join(outDir, 'server.js');
const nodeModules = path.join(outDir, 'node_modules', 'better-sqlite3');
const DEFAULT_PEPPER = Buffer.from('cGF5aWxvLXBvcy12Mg==', 'base64').toString('utf8');

function fail(msg) {
  console.error(`\nERROR: ${msg}\n`);
  process.exit(1);
}

if (!fs.existsSync(serverJs)) {
  fail('backend-dist/server.js missing — run: npm run backend:obfuscate');
}

const code = fs.readFileSync(serverJs, 'utf8');
if (code.length < 20_000) {
  fail('backend-dist/server.js looks too small — obfuscate step may have failed');
}

// Plain source markers that should not survive bundling+obfuscation as readable blocks
const leaks = [
  'registerAbuzarRoutes',
  'createLicenseMiddleware',
  'createAuthMiddleware',
  'DEMO_PRODUCTS',
  'DEMO_DESC_MARKER',
  DEFAULT_PEPPER,
  'license-gate-v1',
  'function mapProduct',
  'app.post(\'/api/products\'',
];
for (const marker of leaks) {
  if (code.includes(marker)) {
    fail(
      `backend-dist/server.js still contains readable marker "${marker}" — obfuscation too weak or skipped`
    );
  }
}

if (fs.existsSync(path.join(outDir, 'server.js.map'))) {
  fail('backend-dist must not include source maps');
}

if (!fs.existsSync(nodeModules)) {
  fail('backend-dist/node_modules/better-sqlite3 missing');
}

// Must not ship multi-file plain backend layout
const forbiddenSiblings = ['migrate.js', 'permissions.js', 'abuzarRoutes.js', 'demoSeed.js'];
for (const name of forbiddenSiblings) {
  if (fs.existsSync(path.join(outDir, name))) {
    fail(`backend-dist must not contain plain source file ${name}`);
  }
}

console.log('OK: backend-dist looks packaged (bundled + obfuscated, phase-2).');
