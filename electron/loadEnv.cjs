const fs = require('fs');
const path = require('path');

/** Keys that must never be loaded from writable userData (packaged bypass hardening). */
const USERDATA_DENY_KEYS = new Set(['LICENSE_SKIP']);

function parseEnvFile(filePath, options = {}) {
  if (!fs.existsSync(filePath)) return;
  const denyKeys = options.denyKeys || new Set();
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (denyKeys.has(key)) continue;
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
 *
 * When packaged, LICENSE_SKIP is never taken from userData and is cleared after load.
 */
function loadLicenseEnv(options = {}) {
  const projectRoot = path.join(__dirname, '..');
  const packaged = Boolean(options.packaged);

  parseEnvFile(path.join(projectRoot, '.env.license'));

  if (options.userDataDir) {
    parseEnvFile(path.join(options.userDataDir, '.env.license'), {
      denyKeys: packaged ? USERDATA_DENY_KEYS : new Set(),
    });
  }

  if (options.resourcesPath) {
    parseEnvFile(path.join(options.resourcesPath, '.env.license'));
  }

  if (packaged) {
    delete process.env.LICENSE_SKIP;
  }

  parseEnvFile(path.join(projectRoot, '.env'));
}

module.exports = { loadLicenseEnv, parseEnvFile };
