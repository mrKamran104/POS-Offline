import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { ensureDevPortFree } from './free-port.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const BACKEND_PORT = Number(process.env.POS_BACKEND_PORT || process.env.PORT || 3001);

require('../../electron/loadEnv.cjs').loadLicenseEnv();

console.log(`Checking port ${BACKEND_PORT}…`);
try {
  ensureDevPortFree(BACKEND_PORT);
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}

function run(command, args, label, envOverrides = {}, cwd = root) {
  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...envOverrides },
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

console.log('Starting Vite (frontend)...');
// Force development so Vite prebundles react-jsx-dev-runtime with jsxDEV
// (NODE_ENV=production makes jsxDEV undefined → blank white screen).
// Keep backend/proxy on BACKEND_PORT so Electron → Vite → /api login works.
run(
  'npx',
  ['vite'],
  'vite',
  {
    NODE_ENV: 'development',
    POS_BACKEND_PORT: String(BACKEND_PORT),
    VITE_API_PROXY_TARGET: `http://127.0.0.1:${BACKEND_PORT}`,
  },
  root
);

await waitForUrl('http://localhost:8080');

console.log('Starting Electron (backend starts automatically)...');
run('npx', ['electron', '.'], 'electron', {
  POS_BACKEND_PORT: String(BACKEND_PORT),
  PORT: String(BACKEND_PORT),
});
