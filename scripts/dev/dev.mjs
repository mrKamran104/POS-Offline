import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ensureDevPortFree } from './free-port.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const backendDir = path.join(root, 'backend');
const BACKEND_PORT = Number(process.env.PORT || 3001);

/** Load root `.env` so SHOP_TYPE / DB_PROVIDER reach the backend child. */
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

function run(command, args, cwd, label, env = {}) {
  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, PORT: String(BACKEND_PORT), ...env },
  });

  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[${label}] exited with code ${code}`);
      process.exit(code);
    }
  });

  return child;
}

async function waitForBackend(maxAttempts = 40) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetch(`http://localhost:${BACKEND_PORT}/api/health`);
      if (res.ok) return true;
    } catch {
      // backend still starting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

console.log(`Checking port ${BACKEND_PORT}…`);
try {
  ensureDevPortFree(BACKEND_PORT);
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}

console.log(
  `Starting backend (SHOP_TYPE=${process.env.SHOP_TYPE || 'pharmacy'})...`
);
const backend = run('npm', ['run', 'dev'], backendDir, 'backend');

process.on('SIGINT', () => {
  backend.kill('SIGINT');
  process.exit(0);
});

const ready = await waitForBackend();
if (!ready) {
  console.error(`Backend failed to start on http://localhost:${BACKEND_PORT}`);
  backend.kill();
  process.exit(1);
}

console.log('Backend ready. Starting frontend...');
run('npx', ['vite'], root, 'frontend', { NODE_ENV: 'development' });

console.log('\n✅ POS ready — open in browser: http://localhost:8080\n');
