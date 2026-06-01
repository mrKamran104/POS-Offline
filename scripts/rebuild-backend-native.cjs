/**
 * Rebuild better-sqlite3 for Electron (required for packaged .app backend).
 */
const path = require('path');
const { rebuild } = require('@electron/rebuild');

async function main() {
  const backendPath = path.join(__dirname, '..', 'backend');
  const electronVersion = require('electron/package.json').version;

  console.log(`Rebuilding native modules in backend for Electron ${electronVersion}...`);

  await rebuild({
    buildPath: backendPath,
    electronVersion,
    force: true,
    onlyModules: ['better-sqlite3'],
  });

  console.log('Native rebuild complete.');
}

main().catch((err) => {
  console.error('Native rebuild failed:', err);
  process.exit(1);
});
