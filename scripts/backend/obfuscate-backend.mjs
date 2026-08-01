/**
 * Phase 1–2: Bundle backend app JS → obfuscate → backend-dist/
 * node_modules copied as-is (Prisma query engines must stay real).
 *
 * Usage: node scripts/backend/obfuscate-backend.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';
import JavaScriptObfuscator from 'javascript-obfuscator';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const srcDir = path.join(root, 'backend');
const outDir = path.join(root, 'backend-dist');
const entry = path.join(srcDir, 'server.js');
const rawOut = path.join(outDir, 'server.raw.js');
const finalOut = path.join(outDir, 'server.js');

function fail(msg) {
  console.error(`\nERROR: ${msg}\n`);
  process.exit(1);
}

if (!fs.existsSync(entry)) fail(`Backend entry not found: ${entry}`);
if (!fs.existsSync(path.join(srcDir, 'node_modules'))) {
  fail('backend/node_modules missing — run npm install in backend/ first');
}

console.log('Cleaning backend-dist …');
for (let attempt = 1; attempt <= 5; attempt++) {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
    break;
  } catch (err) {
    if (attempt === 5) throw err;
    // macOS can briefly leave node_modules directories non-empty while FS settles.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200 * attempt);
  }
}
fs.mkdirSync(outDir, { recursive: true });

console.log('Bundling backend (esbuild, packages external) …');
await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: rawOut,
  legalComments: 'none',
  minify: true,
  sourcemap: false,
  logLevel: 'warning',
});

const rawCode = fs.readFileSync(rawOut, 'utf8');
if (rawCode.length < 10_000) fail('Bundle unexpectedly small — aborting');

console.log(`Obfuscating bundle (${(rawCode.length / 1024).toFixed(0)} KB, phase-2) …`);
const obfuscated = JavaScriptObfuscator.obfuscate(rawCode, {
  compact: true,
  target: 'node',
  // Keep Node-safe: no selfDefending / debugProtection (break under Electron fork)
  selfDefending: false,
  debugProtection: false,
  disableConsoleOutput: false,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.75,
  deadCodeInjection: false,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  numbersToExpressions: true,
  splitStrings: true,
  splitStringsChunkLength: 5,
  stringArray: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 0.85,
  stringArrayEncoding: ['rc4'],
  stringArrayIndexShift: true,
  stringArrayCallsTransform: true,
  stringArrayWrappersCount: 2,
  stringArrayWrappersChainedCalls: true,
  stringArrayWrappersType: 'function',
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
}).getObfuscatedCode();

fs.writeFileSync(finalOut, obfuscated, 'utf8');
fs.unlinkSync(rawOut);

fs.writeFileSync(
  path.join(outDir, 'package.json'),
  `${JSON.stringify(
    {
      name: 'pos-backend',
      version: '1.0.0',
      private: true,
      type: 'module',
      main: 'server.js',
    },
    null,
    2
  )}\n`,
  'utf8'
);

const metadataSrc = path.join(srcDir, 'build-metadata.json');
if (fs.existsSync(metadataSrc)) {
  fs.copyFileSync(metadataSrc, path.join(outDir, 'build-metadata.json'));
} else {
  fail('backend/build-metadata.json missing — run npm run backend:prisma:generate first');
}

console.log('Copying backend/node_modules …');
fs.cpSync(path.join(srcDir, 'node_modules'), path.join(outDir, 'node_modules'), {
  recursive: true,
  dereference: true,
});

// Strip obvious junk from packaged node_modules (maps / docs / tests)
function pruneJunk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    let st;
    try {
      st = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      const lower = name.toLowerCase();
      if (
        lower === 'test' ||
        lower === 'tests' ||
        lower === '__tests__' ||
        lower === 'docs' ||
        lower === 'doc' ||
        lower === 'example' ||
        lower === 'examples' ||
        lower === 'powered-test'
      ) {
        fs.rmSync(full, { recursive: true, force: true });
        continue;
      }
      pruneJunk(full);
      continue;
    }
    if (/\.(md|markdown|ts|map)$/i.test(name) || /^(readme|changelog|history)/i.test(name)) {
      fs.rmSync(full, { force: true });
    }
  }
}
pruneJunk(path.join(outDir, 'node_modules'));

const finalSize = fs.statSync(finalOut).size;
console.log(`OK: backend-dist/server.js (${(finalSize / 1024).toFixed(0)} KB) + node_modules`);
