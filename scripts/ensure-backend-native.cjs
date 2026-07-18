/**
 * Ensure backend/better-sqlite3 is compiled for Electron's Node ABI.
 * Skips rebuild when the module already loads under Electron.
 */
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const backendPath = path.join(root, 'backend');
const electronPath = require('electron');
const betterSqlite3Path = path.join(backendPath, 'node_modules', 'better-sqlite3');

function nativeModuleWorksWithElectron() {
  const script = `
    try {
      require(${JSON.stringify(betterSqlite3Path)});
      process.exit(0);
    } catch (err) {
      if (err && err.code === 'ERR_DLOPEN_FAILED') process.exit(2);
      console.error(err);
      process.exit(1);
    }
  `;

  const result = spawnSync(electronPath, ['-e', script], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'pipe',
  });

  return result.status === 0;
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

if (!nativeModuleWorksWithElectron()) {
  console.log('better-sqlite3 needs a rebuild for Electron — rebuilding...');
  rebuildNative();

  if (!nativeModuleWorksWithElectron()) {
    console.error('better-sqlite3 still fails to load under Electron after rebuild.');
    process.exit(1);
  }
}
