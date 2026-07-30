/**
 * Fail release if backend-dist is missing / looks like plain source.
 * Usage: node scripts/assert-backend-dist.cjs
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'backend-dist');
const serverJs = path.join(outDir, 'server.js');
const prismaClient = path.join(outDir, 'node_modules', '@prisma', 'client');
const prismaGeneratedClient = path.join(outDir, 'node_modules', '.prisma', 'client');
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

if (!fs.existsSync(prismaClient) || !fs.existsSync(prismaGeneratedClient)) {
  fail('backend-dist Prisma client missing — run npm install in backend/ and rebuild backend-dist');
}

const prismaEngineNames = fs
  .readdirSync(prismaGeneratedClient)
  .filter((name) => /^(lib)?query_engine|query_engine-/.test(name) || name.endsWith('.node'));
if (prismaEngineNames.length === 0) {
  fail('backend-dist Prisma query engines missing — run npm run backend:prisma:generate');
}

const forbiddenSiblings = ['migrate.js', 'permissions.js', 'abuzarRoutes.js', 'demoSeed.js'];
for (const name of forbiddenSiblings) {
  if (fs.existsSync(path.join(outDir, name))) {
    fail(`backend-dist must not contain plain source file ${name}`);
  }
}

console.log('OK: backend-dist looks packaged (bundled + obfuscated, phase-2).');
