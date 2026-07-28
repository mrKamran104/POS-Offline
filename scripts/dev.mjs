import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const backendDir = path.join(root, 'backend');

const EDITION_APP = {
  general: '@payilo/app-general',
  pharmacy: '@payilo/app-pharmacy',
  mobile: '@payilo/app-mobile',
};

const editionArg = process.argv.find((a) => a.startsWith('--edition='));
const shopEdition = (editionArg?.slice('--edition='.length) || process.env.VITE_SHOP_EDITION || 'general')
  .trim()
  .toLowerCase();

const appWorkspace = EDITION_APP[shopEdition] || EDITION_APP.general;
const appDir = path.join(root, 'apps', shopEdition in EDITION_APP ? shopEdition : 'general');

const editionEnv = {
  VITE_SHOP_EDITION: shopEdition,
  SHOP_EDITION: shopEdition,
};

function run(command, args, cwd, label, env = {}) {
  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, PORT: '3001', ...editionEnv, ...env },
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
      const res = await fetch('http://localhost:3001/api/health');
      if (res.ok) return true;
    } catch {
      // backend still starting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

console.log(`Starting backend (edition=${shopEdition})...`);
const backend = run('npm', ['run', 'dev'], backendDir, 'backend');

process.on('SIGINT', () => {
  backend.kill('SIGINT');
  process.exit(0);
});

const ready = await waitForBackend();
if (!ready) {
  console.error('Backend failed to start on http://localhost:3001');
  backend.kill();
  process.exit(1);
}

console.log(`Backend ready. Starting frontend (${appWorkspace})...`);
run('npx', ['vite'], appDir, 'frontend', { NODE_ENV: 'development' });

console.log(`\n✅ POS ready (${shopEdition}) — open in browser: http://localhost:8080\n`);
