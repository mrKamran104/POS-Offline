import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const keysDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'keys');
const privatePath = path.join(keysDir, 'private.pem');
const publicPath = path.join(keysDir, 'public.pem');

if (!fs.existsSync(privatePath) || !fs.existsSync(publicPath)) {
  console.error('Run npm run keys:generate first.');
  process.exit(1);
}

function toEnvLine(name, pem) {
  const escaped = pem.trim().replace(/\n/g, '\\n');
  console.log(`${name}="${escaped}"\n`);
}

toEnvLine('RSA_PRIVATE_KEY', fs.readFileSync(privatePath, 'utf8'));
toEnvLine('RSA_PUBLIC_KEY', fs.readFileSync(publicPath, 'utf8'));
console.log('Paste the lines above into Render → Environment (or license-platform/.env).');
