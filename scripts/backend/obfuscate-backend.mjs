/**
 * Bundle backend app JS → obfuscate → slim backend-dist/ for Electron.
 *
 * - Bundles express/cors/uuid (etc.) into server.js
 * - Ships only @prisma/client + generated .prisma client
 * - Keeps query engines for POS_PACK_TARGETS only (default: host OS/arch)
 * - Drops prisma CLI, vitest, wasm engines, maps, docs
 *
 * Usage:
 *   node scripts/backend/obfuscate-backend.mjs
 *   POS_PACK_TARGETS=windows node scripts/backend/obfuscate-backend.mjs
 *   POS_PACK_TARGETS=darwin,darwin-arm64,windows node scripts/backend/obfuscate-backend.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';
import JavaScriptObfuscator from 'javascript-obfuscator';
import { ENGINE_BY_TARGET, resolvePackTargets } from './pack-targets.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const srcDir = path.join(root, 'backend');
const outDir = path.join(root, 'backend-dist');
const entry = path.join(srcDir, 'server.js');
const rawOut = path.join(outDir, 'server.raw.js');
const finalOut = path.join(outDir, 'server.js');
const srcNodeModules = path.join(srcDir, 'node_modules');

function fail(msg) {
  console.error(`\nERROR: ${msg}\n`);
  process.exit(1);
}

function dirSizeBytes(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else {
        try {
          total += fs.statSync(full).size;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return total;
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function rmRetry(target) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
      return;
    } catch (err) {
      if (attempt === 5) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200 * attempt);
    }
  }
}

function allowedEngineNames(targets) {
  const names = new Set();
  for (const t of targets) {
    for (const f of ENGINE_BY_TARGET[t] || []) names.add(f);
  }
  return names;
}

function copyDirFiltered(src, dest, { shouldSkip } = {}) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const from = path.join(src, name);
    const to = path.join(dest, name);
    let st;
    try {
      st = fs.lstatSync(from);
    } catch {
      continue;
    }
    if (shouldSkip?.(from, name, st)) continue;
    if (st.isSymbolicLink()) {
      try {
        fs.symlinkSync(fs.readlinkSync(from), to);
      } catch {
        /* skip broken links */
      }
      continue;
    }
    if (st.isDirectory()) {
      copyDirFiltered(from, to, { shouldSkip });
      continue;
    }
    fs.copyFileSync(from, to);
  }
}

function prunePrismaClientRuntime(runtimeDir, dbProvider) {
  if (!fs.existsSync(runtimeDir)) return;
  const keepProvider =
    dbProvider === 'postgresql' ? 'postgresql' : dbProvider === 'sqlite' ? 'sqlite' : null;

  for (const name of fs.readdirSync(runtimeDir)) {
    const full = path.join(runtimeDir, name);
    const lower = name.toLowerCase();

    // Maps / types never needed at runtime
    if (/\.(map|d\.ts|d\.mts)$/i.test(name)) {
      fs.rmSync(full, { force: true });
      continue;
    }

    // Drop wasm / edge / browser / react-native / unused DB engines
    if (
      lower.includes('wasm') ||
      lower.includes('edge') ||
      lower.includes('react-native') ||
      lower.includes('index-browser') ||
      lower.includes('query_engine_bg') ||
      lower.includes('query_compiler_bg')
    ) {
      // Keep library/binary/client runtimes for Node
      if (
        lower.startsWith('library.') ||
        lower.startsWith('binary.') ||
        lower.startsWith('client.')
      ) {
        continue;
      }
      fs.rmSync(full, { recursive: true, force: true });
      continue;
    }

    // Provider-specific leftovers in filename
    if (keepProvider && /^(query_engine_bg|query_compiler_bg)\./i.test(name)) {
      if (!lower.includes(keepProvider)) {
        fs.rmSync(full, { force: true });
      }
    }
  }
}

function pruneGeneratedClient(clientDir, targets, dbProvider) {
  const allowed = allowedEngineNames(targets);
  if (!fs.existsSync(clientDir)) fail('backend-dist/.prisma/client missing after copy');

  for (const name of fs.readdirSync(clientDir)) {
    const full = path.join(clientDir, name);
    const st = fs.lstatSync(full);
    if (st.isDirectory()) {
      if (name === 'runtime') {
        prunePrismaClientRuntime(full, dbProvider);
      }
      continue;
    }

    // Query engines: keep only selected targets
    if (
      /^(lib)?query_engine/i.test(name) ||
      name.endsWith('.node') ||
      name.endsWith('.dll.node')
    ) {
      if (!allowed.has(name)) {
        fs.rmSync(full, { force: true });
      }
      continue;
    }

    // Drop wasm / browser / types / maps
    if (
      /\.(map|d\.ts|d\.mts|wasm)$/i.test(name) ||
      /^(wasm|index-browser)/i.test(name) ||
      name === 'query_engine_bg.js' ||
      name === 'query_engine_bg.wasm'
    ) {
      fs.rmSync(full, { force: true });
    }
  }

  const remainingEngines = fs
    .readdirSync(clientDir)
    .filter((n) => /^(lib)?query_engine/i.test(n) || n.endsWith('.node'));
  if (remainingEngines.length === 0) {
    fail(
      `No Prisma query engines left for targets [${targets.join(', ')}]. ` +
        `Run: npm run backend:prisma:generate (binaryTargets must include those platforms)`
    );
  }
  console.log(`  Engines kept: ${remainingEngines.join(', ')}`);
}

function prunePrismaNpmPackage(clientPkgDir, dbProvider) {
  // Drop generator / docs / unused entrypoints
  for (const name of ['generator-build', 'scripts', 'docs', 'examples']) {
    rmRetry(path.join(clientPkgDir, name));
  }
  prunePrismaClientRuntime(path.join(clientPkgDir, 'runtime'), dbProvider);

  for (const name of fs.readdirSync(clientPkgDir)) {
    const full = path.join(clientPkgDir, name);
    if (!fs.statSync(full).isFile()) continue;
    if (/\.(map|d\.ts|d\.mts|md)$/i.test(name)) {
      fs.rmSync(full, { force: true });
      continue;
    }
    if (
      /^(wasm|react-native|edge|index-browser|sql)\./i.test(name) ||
      name === 'LICENSE'
    ) {
      // Keep package.json, default.js, index.js, runtime stubs needed by package exports
      if (name === 'default.js' || name === 'index.js' || name === 'package.json') continue;
      if (/^(wasm|react-native|edge|index-browser)\./i.test(name)) {
        fs.rmSync(full, { force: true });
      }
    }
  }
}

function readBuiltProvider() {
  const metadataSrc = path.join(srcDir, 'build-metadata.json');
  if (!fs.existsSync(metadataSrc)) {
    fail('backend/build-metadata.json missing — run npm run backend:prisma:generate first');
  }
  fs.copyFileSync(metadataSrc, path.join(outDir, 'build-metadata.json'));
  try {
    const meta = JSON.parse(fs.readFileSync(metadataSrc, 'utf8'));
    const key = String(meta.dbProvider || 'sqlite').toLowerCase();
    if (key === 'postgres') return 'postgresql';
    return key === 'postgresql' ? 'postgresql' : 'sqlite';
  } catch {
    return 'sqlite';
  }
}

// --- main ---
if (!fs.existsSync(entry)) fail(`Backend entry not found: ${entry}`);
if (!fs.existsSync(srcNodeModules)) {
  fail('backend/node_modules missing — run npm install in backend/ first');
}
const prismaGenerated = path.join(srcNodeModules, '.prisma', 'client');
const prismaClientPkg = path.join(srcNodeModules, '@prisma', 'client');
if (!fs.existsSync(prismaGenerated) || !fs.existsSync(prismaClientPkg)) {
  fail('Prisma client missing — run npm run backend:prisma:generate first');
}

let packTargets;
try {
  packTargets = resolvePackTargets();
} catch (err) {
  fail(err.message || String(err));
}
console.log(`Pack targets: ${packTargets.join(', ')}`);

console.log('Cleaning backend-dist …');
rmRetry(outDir);
fs.mkdirSync(outDir, { recursive: true });

console.log('Bundling backend (esbuild ESM; @prisma/client external) …');
const reportHbs = fs.readFileSync(path.join(srcDir, 'reports', 'templates', 'table-report.hbs'), 'utf8');
const reportBaseCss = fs.readFileSync(path.join(srcDir, 'reports', 'reportBase.css'), 'utf8');
const reportTableCss = fs.readFileSync(path.join(srcDir, 'reports', 'reportTable.css'), 'utf8');
await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: rawOut,
  legalComments: 'none',
  minify: true,
  sourcemap: false,
  logLevel: 'warning',
  // Packaged Node/Electron has no free `require` in ESM — without this, esbuild's
  // dynamic-require shim throws: Dynamic require of "path" is not supported.
  banner: {
    js: [
      'import{createRequire as __payiloCreateRequire}from"node:module";',
      'import{fileURLToPath as __payiloFileURLToPath}from"node:url";',
      'import{dirname as __payiloDirname}from"node:path";',
      'const require=__payiloCreateRequire(import.meta.url);',
      'const __filename=__payiloFileURLToPath(import.meta.url);',
      'const __dirname=__payiloDirname(__filename);',
      `globalThis.__PAYILO_REPORT_TABLE_HBS__=${JSON.stringify(reportHbs)};`,
      `globalThis.__PAYILO_REPORT_BASE_CSS__=${JSON.stringify(reportBaseCss)};`,
      `globalThis.__PAYILO_REPORT_TABLE_CSS__=${JSON.stringify(reportTableCss)};`,
    ].join(''),
  },
  // Prisma + jsreport must load from node_modules at runtime (workers, chrome-pdf).
  external: [
    '@prisma/client',
    '@prisma/client/*',
    '.prisma/client',
    '.prisma/client/*',
    '@jsreport/*',
    'puppeteer',
    'puppeteer/*',
    'handlebars',
  ],
});

const rawCode = fs.readFileSync(rawOut, 'utf8');
if (rawCode.length < 10_000) fail('Bundle unexpectedly small — aborting');

console.log(`Obfuscating bundle (${(rawCode.length / 1024).toFixed(0)} KB) …`);
const obfuscated = JavaScriptObfuscator.obfuscate(rawCode, {
  compact: true,
  target: 'node',
  selfDefending: false,
  debugProtection: false,
  disableConsoleOutput: false,
  // Keep require / ESM banner bindings intact (dynamic require shim depends on them).
  reservedNames: [
    'require',
    '__payiloCreateRequire',
    '__payiloFileURLToPath',
    '__payiloDirname',
    '__filename',
    '__dirname',
    '__PAYILO_REPORT_TABLE_HBS__',
    '__PAYILO_REPORT_BASE_CSS__',
    '__PAYILO_REPORT_TABLE_CSS__',
  ],
  reservedStrings: ['node:module', 'node:url', 'node:path'],
  // Slightly lighter than before — still breaks readable markers for assert-backend-dist
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.5,
  deadCodeInjection: false,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  numbersToExpressions: false,
  splitStrings: true,
  splitStringsChunkLength: 8,
  stringArray: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 0.75,
  stringArrayEncoding: ['base64'],
  stringArrayIndexShift: true,
  stringArrayCallsTransform: true,
  stringArrayWrappersCount: 1,
  stringArrayWrappersChainedCalls: true,
  stringArrayWrappersType: 'function',
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
}).getObfuscatedCode();

fs.writeFileSync(finalOut, obfuscated, 'utf8');
fs.unlinkSync(rawOut);

const backendPkg = JSON.parse(fs.readFileSync(path.join(srcDir, 'package.json'), 'utf8'));
const prismaClientVersion =
  backendPkg.dependencies?.['@prisma/client'] ||
  backendPkg.devDependencies?.['@prisma/client'] ||
  '6.19.3';

fs.writeFileSync(
  path.join(outDir, 'package.json'),
  `${JSON.stringify(
    {
      name: 'pos-backend',
      version: backendPkg.version || '1.0.0',
      private: true,
      type: 'module',
      main: 'server.js',
      dependencies: {
        '@prisma/client': prismaClientVersion,
        '@jsreport/jsreport-core': backendPkg.dependencies?.['@jsreport/jsreport-core'] || '4.11.1',
        '@jsreport/jsreport-handlebars':
          backendPkg.dependencies?.['@jsreport/jsreport-handlebars'] || '4.1.1',
        '@jsreport/jsreport-chrome-pdf':
          backendPkg.dependencies?.['@jsreport/jsreport-chrome-pdf'] || '4.4.1',
        handlebars: backendPkg.dependencies?.handlebars || '4.7.9',
        puppeteer: backendPkg.dependencies?.puppeteer || '25.4.0',
      },
    },
    null,
    2
  )}\n`,
  'utf8'
);

const dbProvider = readBuiltProvider();

console.log('Copying slim Prisma runtime …');
const outPrismaClient = path.join(outDir, 'node_modules', '@prisma', 'client');
const outGenerated = path.join(outDir, 'node_modules', '.prisma', 'client');
fs.mkdirSync(path.join(outDir, 'node_modules', '@prisma'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'node_modules', '.prisma'), { recursive: true });

copyDirFiltered(prismaClientPkg, outPrismaClient, {
  shouldSkip: (_full, name) =>
    name === 'generator-build' ||
    name === 'scripts' ||
    /\.(map|md)$/i.test(name),
});
copyDirFiltered(prismaGenerated, outGenerated, {
  shouldSkip: (_full, name) => /\.(map|d\.ts|d\.mts)$/i.test(name),
});

prunePrismaNpmPackage(outPrismaClient, dbProvider);
pruneGeneratedClient(outGenerated, packTargets, dbProvider);

console.log('Copying jsreport templates + slim runtime …');
const reportsSrc = path.join(srcDir, 'reports');
if (fs.existsSync(reportsSrc)) {
  copyDirFiltered(reportsSrc, path.join(outDir, 'reports'));
}
const jsreportRuntimePkgs = ['@jsreport', 'puppeteer', 'puppeteer-core', '@puppeteer', 'handlebars'];
for (const name of jsreportRuntimePkgs) {
  const src = path.join(srcNodeModules, name);
  if (!fs.existsSync(src)) continue;
  copyDirFiltered(src, path.join(outDir, 'node_modules', name));
}

// Ensure no accidental CLI / dev tooling
for (const forbidden of ['prisma', 'vitest', 'vite', '@rolldown', 'express', 'cors', 'uuid']) {
  const p = path.join(outDir, 'node_modules', forbidden);
  if (fs.existsSync(p)) rmRetry(p);
}

const serverSize = fs.statSync(finalOut).size;
const nmSize = dirSizeBytes(path.join(outDir, 'node_modules'));
const totalSize = dirSizeBytes(outDir);
console.log(
  `OK: backend-dist/server.js (${(serverSize / 1024).toFixed(0)} KB) + node_modules ${formatMb(nmSize)} (total ${formatMb(totalSize)})`
);
console.log(`  DB provider: ${dbProvider}; pack targets: ${packTargets.join(', ')}`);
