/**
 * Fail release if backend-dist is missing / looks like plain source.
 * Usage: node scripts/electron/assert-backend-dist.cjs
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const outDir = path.join(root, 'backend-dist');
const serverJs = path.join(outDir, 'server.js');
const prismaClient = path.join(outDir, 'node_modules', '@prisma', 'client');
const prismaGeneratedClient = path.join(outDir, 'node_modules', '.prisma', 'client');
const buildMetadataPath = path.join(outDir, 'build-metadata.json');
const DEFAULT_PEPPER = Buffer.from('cGF5aWxvLXBvcy12Mg==', 'base64').toString('utf8');

function fail(msg) {
  console.error(`\nERROR: ${msg}\n`);
  process.exit(1);
}

function normalizeProvider(raw) {
  const key = String(raw || 'sqlite').trim().toLowerCase();
  if (key === 'postgres') return 'postgresql';
  if (key === 'sqlite' || key === 'postgresql') return key;
  return null;
}

if (!fs.existsSync(serverJs)) {
  fail('backend-dist/server.js missing — run: npm run backend:obfuscate');
}

const code = fs.readFileSync(serverJs, 'utf8');
if (code.length < 20_000) {
  fail('backend-dist/server.js looks too small — obfuscate step may have failed');
}

// ESM banner must expose createRequire so esbuild's dynamic-require shim can work.
if (!code.includes('createRequire') && !code.includes('__payiloCreateRequire')) {
  fail(
    'backend-dist/server.js missing createRequire banner — re-run: npm run backend:obfuscate'
  );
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

// Slim packaging: CLI / test tooling / bundled deps must not ship.
const forbiddenPackages = ['prisma', 'vitest', 'vite', 'express', 'cors', 'uuid'];
for (const name of forbiddenPackages) {
  if (fs.existsSync(path.join(outDir, 'node_modules', name))) {
    fail(
      `backend-dist must not include node_modules/${name} — re-run npm run backend:obfuscate (slim pack)`
    );
  }
}

if (!fs.existsSync(buildMetadataPath)) {
  fail('backend-dist/build-metadata.json missing — run npm run backend:prisma:generate before obfuscate');
}

let builtProvider = 'sqlite';
try {
  const meta = JSON.parse(fs.readFileSync(buildMetadataPath, 'utf8'));
  builtProvider = normalizeProvider(meta.dbProvider) || 'sqlite';
} catch {
  fail('backend-dist/build-metadata.json is invalid JSON');
}

const envProvider = normalizeProvider(process.env.DB_PROVIDER);
if (envProvider && envProvider !== builtProvider) {
  fail(
    `DB_PROVIDER=${envProvider} but backend-dist was built for ${builtProvider}. Regenerate with matching DB_PROVIDER.`
  );
}

const engineFiles = fs.readdirSync(prismaGeneratedClient);
const prismaEngineNames = engineFiles.filter(
  (name) => /^(lib)?query_engine|query_engine-/.test(name) || name.endsWith('.node')
);
if (prismaEngineNames.length === 0) {
  fail('backend-dist Prisma query engines missing — run npm run backend:prisma:generate');
}

// Cross-platform engines bloat installers — expect a slim set unless POS_PACK_TARGETS=all.
const packTargets = String(process.env.POS_PACK_TARGETS || '')
  .trim()
  .toLowerCase();
if (packTargets !== 'all' && prismaEngineNames.length > 2) {
  fail(
    `backend-dist has ${prismaEngineNames.length} Prisma engines (${prismaEngineNames.join(', ')}). ` +
      `Expected ≤2 for a single-platform pack. Re-run obfuscate with POS_PACK_TARGETS set.`
  );
}

if (builtProvider === 'postgresql') {
  const hasPgEngine = engineFiles.some((name) => /postgresql|postgres/.test(name));
  if (!hasPgEngine && !engineFiles.some((name) => name.includes('query_engine'))) {
    fail('PostgreSQL build missing PostgreSQL query engine in backend-dist');
  }
}

const forbiddenSiblings = ['migrate.js', 'permissions.js', 'abuzarRoutes.js', 'demoSeed.js'];
for (const name of forbiddenSiblings) {
  if (fs.existsSync(path.join(outDir, name))) {
    fail(`backend-dist must not contain plain source file ${name}`);
  }
}

if (!fs.existsSync(path.join(outDir, 'reports', 'templates', 'table-report.hbs'))) {
  fail('backend-dist/reports/templates/table-report.hbs missing — obfuscate must copy backend/reports');
}
