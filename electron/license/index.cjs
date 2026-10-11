const http = require('http');
const https = require('https');
const { URL } = require('url');
const config = require('./config.cjs');
const { getOrCreateDeviceId } = require('./fingerprint.cjs');
const { loadLicense, saveLicense } = require('./storage.cjs');
const { verifyToken, evaluateLicense, tokenEpochOf } = require('./validator.cjs');
const { writeGateStatus } = require('./gateStatus.cjs');
const { buildTillProofHeaders } = require('./tillProof.cjs');

/** While online, re-check the license server so admin block/deactivate locks soon. */
const OPPORTUNISTIC_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const OPPORTUNISTIC_STARTUP_DELAY_MS = 20 * 1000;
/** Min gap between extra checks (focus / resume / online). */
const OPPORTUNISTIC_MIN_GAP_MS = 2 * 60 * 1000;

let opportunisticTimer = null;
let opportunisticStartupTimer = null;
let lastOpportunisticAt = 0;
let onStatusChange = null;

function isServerRevokeError(err) {
  if (!err) return false;
  if (err.code === 'LICENSE_BLOCKED' || err.code === 'LICENSE_DEVICE_REMOVED') return true;
  const msg = String(err.message || '');
  // Admin block/deactivate OR device removed from license on the server.
  if (
    !/(blocked|revoked|deactivat|disabled|suspended|not registered|activate first|device.*(removed|deleted)|removed from)/i.test(
      msg
    )
  ) {
    return false;
  }
  const status = Number(err.status || 0);
  return status === 401 || status === 403 || status === 402 || status === 0;
}

function revokeReasonFromError(err) {
  const msg = String(err?.message || '');
  if (/not registered|activate first|device.*(removed|deleted)|removed from/i.test(msg)) {
    return (
      msg ||
      'This device was removed from the license. Contact support or activate again if authorized.'
    );
  }
  return msg || 'License blocked by administrator.';
}

function buildFingerprintMeta(deviceInfo) {
  const os = require('os');
  const meta = deviceInfo?.fingerprintMeta || {};
  return {
    hostname: meta.hostname || os.hostname(),
    platform: meta.platform || process.platform,
    arch: meta.arch || os.arch(),
    fingerprintVersion: Number(meta.fingerprintVersion) || 2,
  };
}

/** Activate/validate bodies must not send JSON nulls — license API Zod rejects them as invalid. */
function buildActivatePayload(deviceInfo, licenseKey, deviceLabel) {
  const meta = buildFingerprintMeta(deviceInfo);
  const label = String(deviceLabel || 'This PC').trim() || 'This PC';
  return {
    licenseKey: String(licenseKey || '').trim().toUpperCase(),
    deviceId: deviceInfo.deviceId,
    fingerprintHash: deviceInfo.fingerprintHash,
    deviceLabel: label,
    hostname: meta.hostname,
    platform: meta.platform,
    appVersion: process.env.APP_VERSION || '1.0.0',
    fingerprintMeta: meta,
  };
}

function formatServerError(json, statusCode) {
  const base =
    (typeof json?.error === 'string' && json.error) ||
    (typeof json?.message === 'string' && json.message) ||
    `HTTP ${statusCode}`;
  const details = json?.details || json?.issues || json?.errors || json?.hint;
  if (!details) return base;
  try {
    const extra = typeof details === 'string' ? details : JSON.stringify(details);
    if (!extra || extra === '{}' || extra === '[]') return base;
    return `${base} (${extra})`;
  } catch {
    return base;
  }
}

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
              const err = new Error(formatServerError(json, res.statusCode));
              err.status = res.statusCode;
              if (json.requiresRenewal) err.code = 'REQUIRES_RENEWAL';
              else if (
                /not registered|activate first|device.*(removed|deleted)|removed from/i.test(
                  String(json.error || json.message || '')
                )
              ) {
                err.code = 'LICENSE_DEVICE_REMOVED';
              } else if (
                /(blocked|revoked|deactivat|disabled|suspended)/i.test(
                  String(json.error || json.message || '')
                )
              ) {
                err.code = 'LICENSE_BLOCKED';
              }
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

function publishGate(userDataDir, status, deviceInfo = null) {
  try {
    const deviceId =
      String(deviceInfo?.deviceId || status?.deviceId || '').trim() ||
      getOrCreateDeviceId(userDataDir)?.deviceId ||
      '';
    writeGateStatus(userDataDir, status, deviceId);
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
    maxDevices: response.maxTills ?? response.maxDevices ?? response.license?.maxDevices ?? base.maxDevices ?? null,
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

  const response = await httpRequest(
    apiUrl('/activate'),
    { method: 'POST' },
    buildActivatePayload(deviceInfo, trimmed, deviceLabel)
  );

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

  let response;
  try {
    response = await httpRequest(apiUrl('/validate'), { method: 'POST' }, {
      licenseKey: stored.licenseKey,
      deviceId: deviceInfo.deviceId,
      fingerprintHash: deviceInfo.fingerprintHash,
      appVersion: process.env.APP_VERSION || '1.0.0',
    });
  } catch (err) {
    if (isServerRevokeError(err)) {
      const revoked = await revokeLocalLicense(userDataDir, revokeReasonFromError(err));
      emitStatus(revoked);
      const locked = new Error(revoked.message || err.message || 'License locked');
      locked.status = err.status || 403;
      locked.code = err.code || 'LICENSE_BLOCKED';
      locked.licenseStatus = revoked;
      throw locked;
    }
    throw err;
  }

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
  return emitStatus(publishGate(userDataDir, status));
}

/**
 * User-facing / IPC-safe check: validate online.
 * Admin block / device remove → local revoke + lock.
 * Network failures fall back to local status (no throw).
 */
async function checkLicenseOnline(userDataDir) {
  if (config.skipLicenseCheck) {
    const status = await getLicenseStatus(userDataDir);
    return { source: 'local', status, message: 'License check disabled (dev)' };
  }

  try {
    const status = await validateLicenseOnline(userDataDir);
    return {
      source: 'online',
      status,
      message: status.message || 'License verified with the server.',
    };
  } catch (err) {
    if (err?.licenseStatus) {
      return {
        source: 'online',
        status: err.licenseStatus,
        message: err.message || err.licenseStatus.message,
      };
    }

    if (isServerRevokeError(err)) {
      try {
        const revoked = await revokeLocalLicense(userDataDir, revokeReasonFromError(err));
        return {
          source: 'online',
          status: emitStatus(revoked),
          message: revoked.message,
        };
      } catch {
        /* fall through */
      }
    }

    const status = await getLicenseStatus(userDataDir);
    return {
      source: 'local',
      status,
      message:
        err?.message ||
        'Could not reach the license server. Status below is from this computer.',
    };
  }
}

function emitStatus(status) {
  if (status && typeof onStatusChange === 'function') {
    try {
      onStatusChange(status);
    } catch (err) {
      console.error('[license] onStatusChange failed:', err.message || err);
    }
  }
  return status;
}

/**
 * If the network is up, refresh the token when the offline window is still open,
 * or when validation is already required (so a server-side renewal unlocks the app).
 * Network failures are ignored. Server block / device-remove responses revoke locally.
 */
async function tryOpportunisticValidate(userDataDir, options = {}) {
  if (config.skipLicenseCheck) return null;

  const force = Boolean(options.force);
  const now = Date.now();
  if (!force && lastOpportunisticAt && now - lastOpportunisticAt < OPPORTUNISTIC_MIN_GAP_MS) {
    return null;
  }
  lastOpportunisticAt = now;

  try {
    const status = await getLicenseStatus(userDataDir);
    const canRefresh =
      (status.valid && !status.locked && status.status === 'valid') ||
      status.status === 'validation_required' ||
      status.status === 'clock_tamper';
    if (!canRefresh) return null;
    const result = await checkLicenseOnline(userDataDir);
    return result?.status || null;
  } catch {
    return null;
  }
}

function startOpportunisticValidation(getUserDataDir, statusListener) {
  stopOpportunisticValidation();
  onStatusChange = typeof statusListener === 'function' ? statusListener : null;

  const run = async (force = false) => {
    try {
      await tryOpportunisticValidate(getUserDataDir(), { force });
    } catch {
      /* ignore */
    }
  };

  opportunisticStartupTimer = setTimeout(() => {
    opportunisticStartupTimer = null;
    void run(true);
  }, OPPORTUNISTIC_STARTUP_DELAY_MS);
  if (typeof opportunisticStartupTimer.unref === 'function') {
    opportunisticStartupTimer.unref();
  }

  opportunisticTimer = setInterval(() => {
    void run(true);
  }, OPPORTUNISTIC_INTERVAL_MS);
  if (typeof opportunisticTimer.unref === 'function') {
    opportunisticTimer.unref();
  }
}

function stopOpportunisticValidation() {
  if (opportunisticStartupTimer) {
    clearTimeout(opportunisticStartupTimer);
    opportunisticStartupTimer = null;
  }
  if (opportunisticTimer) {
    clearInterval(opportunisticTimer);
    opportunisticTimer = null;
  }
  onStatusChange = null;
}

function getDeviceInfo(userDataDir) {
  return getOrCreateDeviceId(userDataDir);
}

/** LAN request headers proving this till owns its deviceId + fingerprint. */
function getTillProofHeaders(userDataDir) {
  const deviceInfo = getOrCreateDeviceId(userDataDir);
  return buildTillProofHeaders(deviceInfo);
}

/** True when POS data APIs / privileged IPC should be allowed. */
function isLicenseUnlocked(status) {
  return Boolean(status?.valid) && !status?.locked;
}

module.exports = {
  getLicenseStatus,
  activateLicense,
  validateLicenseOnline,
  checkLicenseOnline,
  tryOpportunisticValidate,
  startOpportunisticValidation,
  stopOpportunisticValidation,
  revokeLocalLicense,
  getDeviceInfo,
  getTillProofHeaders,
  isLicenseUnlocked,
  config,
};
