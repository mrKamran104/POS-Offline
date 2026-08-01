/**
 * Fail release builds if LICENSE_SKIP=1 is set in env or .env.license.
 * Usage: node scripts/electron/assert-no-license-skip.cjs
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const envFile = path.join(root, '.env.license');

function readLicenseSkipFromFile() {
  if (!fs.existsSync(envFile)) return null;
  const lines = fs.readFileSync(envFile, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key !== 'LICENSE_SKIP') continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return null;
}

const fromEnv = process.env.LICENSE_SKIP;
const fromFile = readLicenseSkipFromFile();

if (fromEnv === '1' || fromFile === '1') {
  console.error(
    [
      '',
      'ERROR: LICENSE_SKIP=1 must not be enabled for release builds.',
      fromEnv === '1' ? '  - Found LICENSE_SKIP=1 in process environment' : null,
      fromFile === '1' ? '  - Found LICENSE_SKIP=1 in .env.license' : null,
      'Remove it (or comment it out) and rebuild.',
      '',
    ]
      .filter(Boolean)
      .join('\n')
  );
  process.exit(1);
}

console.log('OK: LICENSE_SKIP is not enabled for release.');
