const http = require('http');
const https = require('https');
const { URL } = require('url');
const config = require('./config.cjs');
const { getOrCreateDeviceId } = require('./deviceId.cjs');
const { loadLicense, saveLicense } = require('./storage.cjs');
const { verifyToken, evaluateLicense, assertLicenseStarted } = require('./validator.cjs');

function httpRequest(url, options, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const lib = parsed.protocol === 'https:' ? https : http;
    const data = body ? JSON.stringify(body) : null;

    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: options.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          'x-pos-api-key': config.registrationKey,
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          ...options.headers,
        },
        timeout: 15000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const json = raw ? JSON.parse(raw) : {};
            if (res.statusCode >= 400) {
              reject(new Error(json.error || `HTTP ${res.statusCode}`));
            } else {
              resolve(json);
            }
          } catch (e) {
            reject(e);
          }
        });
      }
    );

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('License server timeout'));
    });

    if (data) req.write(data);
    req.end();
  });
}

async function getLicenseStatus(userDataDir) {
  if (config.skipLicenseCheck) {
    return { status: 'skipped', valid: true, locked: false, message: 'License check disabled (dev)' };
  }

  const { deviceId } = getOrCreateDeviceId(userDataDir);
  return evaluateLicense(userDataDir, deviceId);
}

async function activateLicense(userDataDir, token) {
  const trimmed = (token || '').trim();
  if (!trimmed) throw new Error('License token is required');

  const { deviceId } = getOrCreateDeviceId(userDataDir);
  const payload = await verifyToken(trimmed);

  if (payload.deviceId && payload.deviceId !== deviceId) {
    throw new Error('This license is for a different device');
  }

  assertLicenseStarted(payload);

  saveLicense(userDataDir, {
    token: trimmed,
    deviceId,
    activatedAt: new Date().toISOString(),
  });

  return evaluateLicense(userDataDir, deviceId);
}

async function registerDeviceOnline(userDataDir, appVersion, shopName) {
  if (!config.registrationKey) {
    throw new Error('POS_REGISTRATION_KEY is not set. Add it to .env.license (same value as Render).');
  }
  const { deviceId, fingerprintMeta } = getOrCreateDeviceId(userDataDir);
  const base = config.licenseServerUrl.replace(/\/$/, '');
  const url = `${base}/api/v1/devices/register`;

  return httpRequest(url, { method: 'POST' }, {
    deviceId,
    shopName: shopName || 'Payilo POS Shop',
    hostname: fingerprintMeta?.hostname,
    platform: fingerprintMeta?.platform,
    appVersion,
    fingerprintMeta,
  });
}

function getDeviceInfo(userDataDir) {
  return getOrCreateDeviceId(userDataDir);
}

module.exports = {
  getLicenseStatus,
  activateLicense,
  registerDeviceOnline,
  getDeviceInfo,
  config,
};
