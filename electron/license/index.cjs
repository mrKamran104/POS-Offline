const http = require('http');
const https = require('https');
const { URL } = require('url');
const config = require('./config.cjs');
const { getOrCreateDeviceId } = require('./fingerprint.cjs');
const { loadLicense, saveLicense } = require('./storage.cjs');
const { verifyToken, evaluateLicense, tokenEpochOf } = require('./validator.cjs');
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
              err.status = res.statusCode;
              if (json.requiresRenewal) err.code = 'REQUIRES_RENEWAL';
              else if (/blocked/i.test(String(json.error || ''))) err.code = 'LICENSE_BLOCKED';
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

function persistVerifiedToken(userDataDir, deviceInfo, base, response, payload) {
  const epoch = tokenEpochOf(payload) ?? 1;
  const prevMin = Number(base.minTokenEpoch || 0);
  saveLicense(userDataDir, deviceInfo.fingerprintHash, {
    ...base,
    token: response.token,
    licenseKey: base.licenseKey,
    deviceId: deviceInfo.deviceId,
    customerName: base.customerName || response.license?.customerName || null,
    planName: response.planName || response.license?.planName || base.planName || null,
    maxDevices: response.maxDevices ?? response.license?.maxDevices ?? base.maxDevices ?? null,
    activatedAt: base.activatedAt || new Date().toISOString(),
    lastTrustedTime: new Date().toISOString(),
    nextValidationAt: response.nextValidationAt,
    tokenEpoch: epoch,
    minTokenEpoch: Math.max(prevMin, epoch),
    revoked: false,
    revokeReason: null,
  });
}

async function revokeLocalLicense(userDataDir, reason) {
  const deviceInfo = getOrCreateDeviceId(userDataDir);
  const stored = loadLicense(userDataDir, deviceInfo.fingerprintHash);
  if (!stored) {
    return publishGate(userDataDir, {
      status: 'invalid',
      valid: false,
      locked: true,
      message: reason,
    });
  }

  const epoch = Number(stored.tokenEpoch || 1);
  saveLicense(userDataDir, deviceInfo.fingerprintHash, {
    ...stored,
    revoked: true,
    revokeReason: reason,
    minTokenEpoch: Math.max(Number(stored.minTokenEpoch || 0), epoch + 1),
  });

  const status = await evaluateLicense(
    userDataDir,
    deviceInfo,
    loadLicense(userDataDir, deviceInfo.fingerprintHash)
  );
  return publishGate(userDataDir, status);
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

  const payload = await verifyToken(response.token);
  persistVerifiedToken(
    userDataDir,
    deviceInfo,
    { licenseKey: trimmed },
    response,
    payload
  );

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

  const payload = await verifyToken(response.token);
  persistVerifiedToken(userDataDir, deviceInfo, stored, response, payload);

  const status = await evaluateLicense(
    userDataDir,
    deviceInfo,
    loadLicense(userDataDir, deviceInfo.fingerprintHash)
  );
  return publishGate(userDataDir, status);
}

/**
 * If the network is up, refresh the token when the offline window is still open,
 * or when validation is already required (so a server-side renewal unlocks the app).
 * Network failures are ignored. Server "blocked" responses revoke the local license.
 */
async function tryOpportunisticValidate(userDataDir) {
  if (config.skipLicenseCheck) return null;

  try {
    const status = await getLicenseStatus(userDataDir);
    const canRefresh =
      (status.valid && !status.locked && status.status === 'valid') ||
      status.status === 'validation_required' ||
      status.status === 'clock_tamper';
    if (!canRefresh) return null;
    return await validateLicenseOnline(userDataDir);
  } catch (err) {
    if (err?.code === 'LICENSE_BLOCKED' || (err?.status === 403 && /blocked/i.test(err.message || ''))) {
      try {
        await revokeLocalLicense(
          userDataDir,
          err.message || 'License blocked by administrator.'
        );
      } catch {
        /* ignore */
      }
    }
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
  revokeLocalLicense,
  getDeviceInfo,
  isLicenseUnlocked,
  config,
};
