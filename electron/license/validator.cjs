const fs = require('fs');
const path = require('path');

const PUBLIC_KEY_PATH = path.join(__dirname, 'public.pem');

async function verifyToken(token) {
  if (!fs.existsSync(PUBLIC_KEY_PATH)) {
    throw new Error(
      'License public key missing. Run: npm run license:copy-public-key (after keys:generate on license server)'
    );
  }

  const { importSPKI, jwtVerify } = await import('jose');
  const pem = fs.readFileSync(PUBLIC_KEY_PATH, 'utf8');
  const key = await importSPKI(pem, 'RS256');
  const { payload } = await jwtVerify(token, key, {
    issuer: 'payilo-license-platform',
    audience: 'payilo-pos',
  });
  return payload;
}

/**
 * @returns {{ status: string, valid: boolean, locked: boolean, expiresAt?: string, graceEndsAt?: string, accountName?: string, deviceId?: string, message?: string }}
 */
async function evaluateLicense(userDataDir, expectedDeviceId) {
  const { loadLicense } = require('./storage.cjs');
  const stored = loadLicense(userDataDir);

  if (!stored?.token) {
    return { status: 'missing', valid: false, locked: true, message: 'No license activated' };
  }

  try {
    const payload = await verifyToken(stored.token);

    if (payload.deviceId && payload.deviceId !== expectedDeviceId) {
      return {
        status: 'invalid',
        valid: false,
        locked: true,
        message: 'License is bound to another device',
      };
    }

    const expSec = payload.exp;
    const expiresAt = new Date(expSec * 1000);
    const graceDays = payload.graceDays ?? 7;
    const graceEndsAt = new Date(expiresAt);
    graceEndsAt.setDate(graceEndsAt.getDate() + graceDays);

    const now = new Date();

    if (now <= expiresAt) {
      return {
        status: 'valid',
        valid: true,
        locked: false,
        expiresAt: expiresAt.toISOString(),
        graceEndsAt: graceEndsAt.toISOString(),
        accountName: payload.accountName,
        deviceId: payload.deviceId,
        licenseId: payload.licenseId,
      };
    }

    if (now <= graceEndsAt) {
      return {
        status: 'grace',
        valid: true,
        locked: false,
        expiresAt: expiresAt.toISOString(),
        graceEndsAt: graceEndsAt.toISOString(),
        accountName: payload.accountName,
        deviceId: payload.deviceId,
        message: `License expired — ${graceDays} day grace period active`,
      };
    }

    return {
      status: 'expired',
      valid: false,
      locked: true,
      expiresAt: expiresAt.toISOString(),
      graceEndsAt: graceEndsAt.toISOString(),
      message: 'License expired. Renew to continue using Payilo POS.',
    };
  } catch (err) {
    return {
      status: 'invalid',
      valid: false,
      locked: true,
      message: err.message || 'Invalid license token',
    };
  }
}

module.exports = { verifyToken, evaluateLicense };
