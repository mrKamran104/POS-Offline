/**
 * Fail release if Vite dist looks unsafe (source maps / missing build).
 * Usage: node scripts/electron/assert-frontend-dist.cjs
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const distDir = path.join(root, 'dist');

function fail(msg) {
  console.error(`\nERROR: ${msg}\n`);
  process.exit(1);
}

if (!fs.existsSync(distDir)) {
  fail('dist/ missing — run: npm run build');
}

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  fail('dist/index.html missing — frontend build incomplete');
}

function findMaps(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) findMaps(full, out);
    else if (name.endsWith('.map')) out.push(path.relative(distDir, full));
  }
  return out;
}

const maps = findMaps(distDir);
if (maps.length) {
  fail(`dist/ must not include source maps:\n  - ${maps.slice(0, 10).join('\n  - ')}`);
}

console.log('OK: dist/ has no source maps.');
