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

function distContains(needle) {
  const stack = [distDir];
  while (stack.length) {
    const dir = stack.pop();
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!/\.(js|css|html)$/.test(name)) continue;
      const text = fs.readFileSync(full, 'utf8');
      if (text.includes(needle)) return path.relative(distDir, full);
    }
  }
  return null;
}

for (const marker of ['__brand-studio/export', 'Export shop pack']) {
  const hit = distContains(marker);
  if (hit) {
    fail(`Production dist must not include Brand Studio (${marker} in ${hit})`);
  }
}

console.log('OK: dist/ has no source maps.');
console.log('OK: dist/ has no Brand Studio / sign UI.');
