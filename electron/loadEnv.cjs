const fs = require('fs');
const path = require('path');

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    const existing = process.env[key];
    if (existing === undefined || existing === '') {
      process.env[key] = value;
    }
  }
}

/**
 * Load `.env.license` from project root, user data, and packaged resources.
 * Also loads `.env` from project root (dev only).
 */
function loadLicenseEnv(options = {}) {
  const roots = [path.join(__dirname, '..')];

  if (options.userDataDir) {
    roots.push(options.userDataDir);
  }
  if (options.resourcesPath) {
    roots.push(options.resourcesPath);
  }

  for (const root of roots) {
    parseEnvFile(path.join(root, '.env.license'));
  }

  parseEnvFile(path.join(roots[0], '.env'));
}

module.exports = { loadLicenseEnv, parseEnvFile };
