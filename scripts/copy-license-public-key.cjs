const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '../license-platform/server/keys/public.pem');
const dest = path.join(__dirname, '../electron/license/public.pem');

if (!fs.existsSync(src)) {
  console.error('Public key not found. Run first:');
  console.error('  cd license-platform/server && npm install && npm run keys:generate');
  process.exit(1);
}

fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.copyFileSync(src, dest);
console.log('Copied public.pem → electron/license/public.pem');
