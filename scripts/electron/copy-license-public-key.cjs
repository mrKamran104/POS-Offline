const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const root = path.join(__dirname, '..', '..');
const dest = path.join(root, 'electron/license/public.pem');
const DEFAULT_SERVER = 'https://pos-offline.onrender.com';

function readLicenseServerUrl() {
  if (process.env.LICENSE_SERVER_URL) {
    return process.env.LICENSE_SERVER_URL.replace(/\/$/, '');
  }
  const envFile = path.join(root, '.env.license');
  if (!fs.existsSync(envFile)) return DEFAULT_SERVER;

  const lines = fs.readFileSync(envFile, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key !== 'LICENSE_SERVER_URL') continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value) return value.replace(/\/$/, '');
  }
  return DEFAULT_SERVER;
}

function readPosRegistrationKey() {
  if (process.env.POS_REGISTRATION_KEY) {
    return process.env.POS_REGISTRATION_KEY.split(',')[0].trim();
  }

  const envFile = path.join(root, '.env.license');
  if (!fs.existsSync(envFile)) return '';

  const lines = fs.readFileSync(envFile, 'utf8').split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;

    const key = trimmed.slice(0, eq).trim();
    if (key !== 'POS_REGISTRATION_KEY') continue;

    let value = trimmed.slice(eq + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    return value.split(',')[0].trim();
  }

  return '';
}

function fetchPublicKey(url, registrationKey) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    lib
      .get(url, { headers: { 'x-pos-api-key': registrationKey } }, (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          if (res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode} from ${url}`));
            return;
          }
          resolve(raw.trim());
        });
      })
      .on('error', reject);
  });
}

async function main() {
  fs.mkdirSync(path.dirname(dest), { recursive: true });

  const base = readLicenseServerUrl();
  const registrationKey = readPosRegistrationKey();
  const url = `${base}/api/v1/public-key`;
  console.log(`Fetching public key from ${url} …`);
  const pem = await fetchPublicKey(url, registrationKey);
  if (!pem.includes('BEGIN PUBLIC KEY')) {
    throw new Error('License server did not return a valid PEM public key');
  }
  fs.writeFileSync(dest, `${pem}\n`);
  console.log('Saved public.pem → electron/license/public.pem');
}

main().catch((err) => {
  console.error('Failed to fetch license public key:', err.message);
  console.error('Check LICENSE_SERVER_URL in .env.license (default: https://pos-offline.onrender.com)');
  process.exit(1);
});
