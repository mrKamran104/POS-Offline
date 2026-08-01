/**
 * Fail release builds if license hardening env is missing or unsafe.
 * - LICENSE_SKIP must not be 1
 * - LICENSE_APP_PEPPER must be set to a non-default value (min 16 chars)
 * - POS_REGISTRATION_KEY must be set
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const envFile = path.join(root, '.env.license');
const DEFAULT_PEPPER = Buffer.from('cGF5aWxvLXBvcy12Mg==', 'base64').toString('utf8');

function parseEnvFile() {
  const map = {};
  if (!fs.existsSync(envFile)) return map;
  const lines = fs.readFileSync(envFile, 'utf8').split('\n');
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
    map[key] = value;
  }
  return map;
}

function resolve(key, fileMap) {
  const fromEnv = process.env[key];
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  return fileMap[key];
}

const fileMap = parseEnvFile();
const errors = [];

const skip = resolve('LICENSE_SKIP', fileMap);
if (skip === '1') {
  errors.push('LICENSE_SKIP=1 must not be enabled for release builds.');
}

const pepper = resolve('LICENSE_APP_PEPPER', fileMap);
if (!pepper) {
  errors.push('LICENSE_APP_PEPPER is required for release builds (set in .env.license).');
} else if (pepper === DEFAULT_PEPPER) {
  errors.push(`LICENSE_APP_PEPPER must not be the default "${DEFAULT_PEPPER}".`);
} else if (pepper.length < 16) {
  errors.push('LICENSE_APP_PEPPER must be at least 16 characters.');
}

const regKey = resolve('POS_REGISTRATION_KEY', fileMap);
if (!regKey || regKey.includes('change-this')) {
  errors.push('POS_REGISTRATION_KEY must be set to a real registration key for release builds.');
}

if (errors.length) {
  console.error(['', 'ERROR: Release license env check failed:', ...errors.map((e) => `  - ${e}`), ''].join('\n'));
  process.exit(1);
}

console.log('OK: Release license env looks safe.');
