import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

require('../electron/loadEnv.cjs').loadLicenseEnv();

const EDITION_APP = {
  general: '@payilo/app-general',
  pharmacy: '@payilo/app-pharmacy',
  mobile: '@payilo/app-mobile',
};

const editionArg = process.argv.find((a) => a.startsWith('--edition='));
const shopEdition = (editionArg?.slice('--edition='.length) || process.env.VITE_SHOP_EDITION || 'general')
  .trim()
  .toLowerCase();

const appDir = path.join(root, 'apps', shopEdition in EDITION_APP ? shopEdition : 'general');

const editionEnv = {
  VITE_SHOP_EDITION: shopEdition,
  SHOP_EDITION: shopEdition,
};

function run(command, args, label, envOverrides = {}, cwd = root) {
  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...editionEnv, ...envOverrides },
  });
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[${label}] exited with code ${code}`);
      process.exit(code);
    }
  });
  return child;
}

async function waitForUrl(url, maxAttempts = 60) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

console.log(`Starting Vite (frontend, edition=${shopEdition}, app=${path.relative(root, appDir)})...`);
// Force development so Vite prebundles react-jsx-dev-runtime with jsxDEV
// (NODE_ENV=production makes jsxDEV undefined → blank white screen).
// Keep backend/proxy on 3001 so Electron → Vite → /api login works.
run(
  'npx',
  ['vite'],
  'vite',
  {
    NODE_ENV: 'development',
    POS_BACKEND_PORT: '3001',
    VITE_API_PROXY_TARGET: 'http://127.0.0.1:3001',
  },
  appDir
);

await waitForUrl('http://localhost:8080');

console.log('Checking native backend modules for Electron...');
require('./ensure-backend-native.cjs');

console.log('Starting Electron (backend starts automatically)...');
run('npx', ['electron', '.'], 'electron', {
  POS_BACKEND_PORT: '3001',
  PORT: '3001',
});
