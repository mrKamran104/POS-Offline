/**
 * Ensure backend/better-sqlite3 is compiled for Electron's Node ABI.
 * Skips rebuild when the module already loads under Electron.
 *
 * Uses a temp script file (not `electron -e`) so Windows spawn/quoting
 * cannot silently skip the load check.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const backendPath = path.join(root, 'backend');
const electronPath = require('electron');
const betterSqlite3Path = path.join(backendPath, 'node_modules', 'better-sqlite3');

function nativeModuleWorksWithElectron() {
  if (!fs.existsSync(betterSqlite3Path)) {
    console.warn('better-sqlite3 is not installed under backend/node_modules.');
    return false;
  }

  const scriptPath = path.join(os.tmpdir(), `payilo-sqlite-electron-check-${process.pid}.js`);
  const script = `
    try {
      require(${JSON.stringify(betterSqlite3Path)});
      process.exit(0);
    } catch (err) {
      if (err && err.code === 'ERR_DLOPEN_FAILED') {
        console.error(String(err.message || err));
        process.exit(2);
      }
      console.error(err);
      process.exit(1);
    }
  `;

  try {
    fs.writeFileSync(scriptPath, script, 'utf8');
    const result = spawnSync(electronPath, [scriptPath], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      windowsHide: true,
    });

    if (result.status === 0) return true;

    const detail = (result.stderr || result.stdout || '').trim();
    if (detail) console.warn(detail);
    if (result.error) console.warn(result.error.message);
    if (result.status == null) {
      console.warn('Electron native check did not return an exit code; will rebuild.');
    }
    return false;
  } finally {
    try {
      fs.unlinkSync(scriptPath);
    } catch {
      /* ignore */
    }
  }
}

function rebuildNative() {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-backend-native.cjs')], {
    cwd: root,
    stdio: 'inherit',
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (nativeModuleWorksWithElectron()) {
  console.log('better-sqlite3 already matches Electron.');
} else {
  console.log('better-sqlite3 needs a rebuild for Electron — rebuilding...');
  rebuildNative();

  if (!nativeModuleWorksWithElectron()) {
    console.error('better-sqlite3 still fails to load under Electron after rebuild.');
    process.exit(1);
  }
  console.log('better-sqlite3 rebuilt for Electron.');
}
