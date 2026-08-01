/**
 * Ensure electron-builder ships obfuscated backend-dist (not plain backend/).
 * Usage: node scripts/assert-packaging-config.cjs
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkgPath = path.join(root, 'package.json');

function fail(msg) {
  console.error(`\nERROR: ${msg}\n`);
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const resources = pkg.build?.extraResources;
if (!Array.isArray(resources)) {
  fail('package.json build.extraResources missing');
}

const backendRes = resources.find((r) => r && r.to === 'backend');
if (!backendRes) {
  fail('extraResources must include an entry with "to": "backend"');
}
if (backendRes.from !== 'backend-dist') {
  fail(
    `Installer backend must come from "backend-dist" (got "${backendRes.from}") — plain backend/ must not ship`
  );
}

const distRes = resources.find((r) => r && r.to === 'dist');
if (distRes?.filter && !JSON.stringify(distRes.filter).includes('*.map')) {
  // soft: filter should exclude maps when present
  console.warn('WARN: dist extraResources filter should exclude **/*.map');
}

if (pkg.build?.electronFuses) {
  fail(
    'package.json build.electronFuses is not supported by electron-builder 25.1.x — use afterPack ./scripts/after-pack-fuses.cjs'
  );
}

const afterPack = pkg.build?.afterPack;
if (afterPack !== './scripts/after-pack-fuses.cjs') {
  fail(
    `build.afterPack must be "./scripts/after-pack-fuses.cjs" (got ${JSON.stringify(afterPack)})`
  );
}

const fusesHook = path.join(root, 'scripts', 'after-pack-fuses.cjs');
if (!fs.existsSync(fusesHook)) {
  fail('scripts/after-pack-fuses.cjs missing — Phase 0 fuse harden required');
}

console.log('OK: packaging config uses backend-dist (not plain backend/).');
console.log('OK: afterPack fuses hook configured for release.');
