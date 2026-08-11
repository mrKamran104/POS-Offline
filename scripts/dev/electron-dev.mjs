import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { ensureDevPortFree, FRONTEND_PORT } from './free-port.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const backendDir = path.join(root, 'backend');
const BACKEND_PORT = Number(process.env.POS_BACKEND_PORT || process.env.PORT || 3001);
const electronBin = path.join(root, 'node_modules', 'electron', 'cli.js');

const { getEditionProductName, normalizeEdition, readBuiltEdition } = require(
  '../../electron/editionBrand.cjs'
);

require('../../electron/loadEnv.cjs').loadLicenseEnv();

function loadRootEnv() {
  const filePath = path.join(root, '.env');
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!key) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = value;
    }
  }
}

loadRootEnv();

function resolveEditionId() {
  const metaPath = path.join(backendDir, 'build-metadata.json');
  const fromEnv = process.env.SHOP_TYPE;
  if (fromEnv != null && String(fromEnv).trim() !== '') {
    return normalizeEdition(fromEnv);
  }
  return readBuiltEdition(metaPath);
}

function resolveUserDataDir(productName) {
  if (process.env.POS_DATA_DIR) return process.env.POS_DATA_DIR;
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library/Application Support', productName);
  }
  if (process.platform === 'win32') {
    return path.join(
      process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
      productName
    );
  }
  return path.join(os.homedir(), '.config', productName);
}

const EDITION_ID = resolveEditionId();
const PRODUCT_NAME = getEditionProductName(EDITION_ID);
const POS_DATA_DIR = resolveUserDataDir(PRODUCT_NAME);

console.log(`Checking port ${BACKEND_PORT}…`);
try {
  ensureDevPortFree(BACKEND_PORT);
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}

console.log(`Checking frontend port ${FRONTEND_PORT}…`);
try {
  ensureDevPortFree(FRONTEND_PORT);
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}

/** @type {import('child_process').ChildProcess[]} */
const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed && child.pid) {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
    }
  }
  setTimeout(() => process.exit(code), 300);
}

function run(command, args, label, envOverrides = {}, cwd = root) {
  const env = { ...process.env, ...envOverrides };
  delete env.ELECTRON_RUN_AS_NODE;

  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    shell: true,
    env,
  });
  children.push(child);

  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    const reason =
      signal != null
        ? `signal ${signal}`
        : code === 0 || code == null
          ? 'ok'
          : `code ${code}`;
    console.error(`[${label}] exited (${reason}) — stopping dev stack`);
    shutdown(typeof code === 'number' && code !== 0 ? code : 0);
  });

  return child;
}

async function waitForUrl(url, maxAttempts = 80) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log(
  `Starting backend first (${PRODUCT_NAME})…\n  data: ${POS_DATA_DIR}`
);
run(
  'node',
  ['--watch', 'server.js'],
  'backend',
  {
    PORT: String(BACKEND_PORT),
    POS_BACKEND_PORT: String(BACKEND_PORT),
    POS_DATA_DIR,
    IS_DESKTOP: '1',
    ELECTRON_IS_PACKAGED: '0',
    SHOP_TYPE: EDITION_ID,
    // Allow auth before Electron rewrites the license gate on boot.
    LICENSE_SKIP: process.env.LICENSE_SKIP || '1',
  },
  backendDir
);

try {
  await waitForUrl(`http://127.0.0.1:${BACKEND_PORT}/api/health`);
  console.log(`Backend ready on http://127.0.0.1:${BACKEND_PORT}`);
} catch (err) {
  console.error(err.message || err);
  console.error('Backend failed to start — shutting down.');
  shutdown(1);
}

console.log('Starting Vite (frontend)...');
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

const viteUrl = `http://127.0.0.1:${FRONTEND_PORT}`;
try {
  await waitForUrl(viteUrl);
  console.log(`Vite ready on ${viteUrl}`);
} catch (err) {
  console.error(err.message || err);
  console.error('Vite failed to start — shutting down.');
  shutdown(1);
}

console.log('Starting Electron (using external backend)...');
run('node', [electronBin, '.'], 'electron', {
  POS_BACKEND_PORT: String(BACKEND_PORT),
  PORT: String(BACKEND_PORT),
  POS_EXTERNAL_BACKEND: '1',
  POS_DATA_DIR,
  SHOP_TYPE: EDITION_ID,
  // Prefer IPv4 — Electron/Chromium can resolve localhost to ::1.
  VITE_DEV_SERVER_URL: viteUrl,
});
