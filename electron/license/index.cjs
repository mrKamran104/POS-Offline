const http = require('http');
const https = require('https');
const { URL } = require('url');
const config = require('./config.cjs');
const { getOrCreateDeviceId } = require('./fingerprint.cjs');
const { loadLicense, saveLicense } = require('./storage.cjs');
const { verifyToken, evaluateLicense } = require('./validator.cjs');
const { writeGateStatus } = require('./gateStatus.cjs');

const OPPORTUNISTIC_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const OPPORTUNISTIC_STARTUP_DELAY_MS = 45 * 1000;

let opportunisticTimer = null;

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
        timeout: 20000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const json = raw ? JSON.parse(raw) : {};
            if (res.statusCode >= 400) {
              const err = new Error(json.error || `HTTP ${res.statusCode}`);
              err.code = json.requiresRenewal ? 'REQUIRES_RENEWAL' : undefined;
              reject(err);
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

function apiUrl(path) {
  return `${config.licenseServerUrl.replace(/\/$/, '')}/api/v1${path}`;
}

function publishGate(userDataDir, status) {
  try {
    writeGateStatus(userDataDir, status);
  } catch (err) {
    console.error('[license] failed to write gate status:', err.message || err);
  }
  return status;
}

async function getLicenseStatus(userDataDir) {
  if (config.skipLicenseCheck) {
    return publishGate(userDataDir, {
      status: 'skipped',
      valid: true,
      locked: false,
      message: 'License check disabled (dev)',
    });
  }

  const deviceInfo = getOrCreateDeviceId(userDataDir);
  if (deviceInfo.fingerprintMismatch) {
    return publishGate(userDataDir, {
      status: 'invalid',
      valid: false,
      locked: true,
      message: 'Hardware changed significantly. Contact support for device transfer.',
    });
  }

  const stored = loadLicense(userDataDir, deviceInfo.fingerprintHash);
  const status = await evaluateLicense(userDataDir, deviceInfo, stored);
  return publishGate(userDataDir, status);
}

async function activateLicense(userDataDir, licenseKey, deviceLabel) {
  const trimmed = (licenseKey || '').trim().toUpperCase();
  if (!trimmed) throw new Error('License key is required');

  if (!config.registrationKey) {
    throw new Error('POS_REGISTRATION_KEY is not set. Add it to .env.license.');
  }

  const deviceInfo = getOrCreateDeviceId(userDataDir);
  if (deviceInfo.fingerprintMismatch) {
    throw new Error('Hardware fingerprint changed. Request a device transfer from support.');
  }

  const response = await httpRequest(apiUrl('/activate'), { method: 'POST' }, {
    licenseKey: trimmed,
    deviceId: deviceInfo.deviceId,
    fingerprintHash: deviceInfo.fingerprintHash,
    deviceLabel: deviceLabel || null,
    hostname: deviceInfo.fingerprintMeta?.hostname,
    platform: deviceInfo.fingerprintMeta?.platform,
    appVersion: process.env.APP_VERSION || '1.0.0',
    fingerprintMeta: deviceInfo.fingerprintMeta,
  });

  await verifyToken(response.token);

  saveLicense(userDataDir, deviceInfo.fingerprintHash, {
    token: response.token,
    licenseKey: trimmed,
    deviceId: deviceInfo.deviceId,
    customerName: response.license?.customerName || null,
    planName: response.license?.planName || response.planName || null,
    maxDevices: response.maxDevices ?? response.license?.maxDevices ?? null,
    activatedAt: new Date().toISOString(),
    lastTrustedTime: new Date().toISOString(),
    nextValidationAt: response.nextValidationAt,
  });

  const status = await evaluateLicense(
    userDataDir,
    deviceInfo,
    loadLicense(userDataDir, deviceInfo.fingerprintHash)
  );
  return publishGate(userDataDir, status);
}

async function validateLicenseOnline(userDataDir) {
  const deviceInfo = getOrCreateDeviceId(userDataDir);
  const stored = loadLicense(userDataDir, deviceInfo.fingerprintHash);

  if (!stored?.licenseKey) {
    throw new Error('No license activated');
  }

  const response = await httpRequest(apiUrl('/validate'), { method: 'POST' }, {
    licenseKey: stored.licenseKey,
    deviceId: deviceInfo.deviceId,
    fingerprintHash: deviceInfo.fingerprintHash,
    appVersion: process.env.APP_VERSION || '1.0.0',
  });

  if (!response.token) {
    throw new Error('License server returned no token');
  }

  await verifyToken(response.token);

  saveLicense(userDataDir, deviceInfo.fingerprintHash, {
    ...stored,
    token: response.token,
    customerName: stored.customerName || response.license?.customerName || null,
    planName: response.planName || stored.planName || null,
    maxDevices: response.maxDevices ?? stored.maxDevices ?? null,
    lastTrustedTime: new Date().toISOString(),
    nextValidationAt: response.nextValidationAt,
  });

  const status = await evaluateLicense(
    userDataDir,
    deviceInfo,
    loadLicense(userDataDir, deviceInfo.fingerprintHash)
  );
  return publishGate(userDataDir, status);
}

/**
 * If the local license is still within its offline window and the network is up,
 * refresh the token in the background. Failures (offline / server errors) are ignored
 * so the app keeps running until nextValidationAt.
 */
async function tryOpportunisticValidate(userDataDir) {
  if (config.skipLicenseCheck) return null;

  try {
    const status = await getLicenseStatus(userDataDir);
    if (!status.valid || status.locked || status.status !== 'valid') {
      return null;
    }
    return await validateLicenseOnline(userDataDir);
  } catch {
    return null;
  }
}

function startOpportunisticValidation(getUserDataDir) {
  stopOpportunisticValidation();

  const run = async () => {
    try {
      await tryOpportunisticValidate(getUserDataDir());
    } catch {
      /* ignore */
    }
  };

  setTimeout(run, OPPORTUNISTIC_STARTUP_DELAY_MS);
  opportunisticTimer = setInterval(run, OPPORTUNISTIC_INTERVAL_MS);
  if (typeof opportunisticTimer.unref === 'function') {
    opportunisticTimer.unref();
  }
}

function stopOpportunisticValidation() {
  if (opportunisticTimer) {
    clearInterval(opportunisticTimer);
    opportunisticTimer = null;
  }
}

function getDeviceInfo(userDataDir) {
  return getOrCreateDeviceId(userDataDir);
}

/** True when POS data APIs / privileged IPC should be allowed. */
function isLicenseUnlocked(status) {
  return Boolean(status?.valid) && !status?.locked;
}

module.exports = {
  getLicenseStatus,
  activateLicense,
  validateLicenseOnline,
  tryOpportunisticValidate,
  startOpportunisticValidation,
  stopOpportunisticValidation,
  getDeviceInfo,
  isLicenseUnlocked,
  config,
};
