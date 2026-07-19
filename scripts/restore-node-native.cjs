/**
 * Rebuild backend better-sqlite3 for system Node (after Electron rebuild).
 * Prefer a clean reinstall when the binary is locked or Electron node-gyp hijacks rebuild.
 */
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const backend = path.join(root, 'backend');

function run(cmd, args, env = {}) {
  const result = spawnSync(cmd, args, {
    cwd: backend,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      ...env,
      npm_config_runtime: 'node',
    },
  });
  return result.status === 0;
}

function worksWithNode() {
  const script = `
    try {
      require('better-sqlite3');
      process.exit(0);
    } catch {
      process.exit(1);
    }
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: backend,
    stdio: 'ignore',
  });
  return result.status === 0;
}

if (worksWithNode()) {
  console.log('better-sqlite3 already matches system Node.');
  process.exit(0);
}

console.log('Restoring better-sqlite3 for system Node...');
const ok =
  run('npm', ['rebuild', 'better-sqlite3']) ||
  (run('npm', ['uninstall', 'better-sqlite3']) && run('npm', ['install', 'better-sqlite3']));

if (!ok || !worksWithNode()) {
  console.error('Failed to restore better-sqlite3 for Node. Close the app and retry.');
  process.exit(1);
}

console.log('better-sqlite3 restored for system Node.');
