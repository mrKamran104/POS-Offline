const fs = require('fs');
const path = require('path');
const { hashFingerprint } = require('./fingerprint.cjs');

const PUBLIC_KEY_PATH = path.join(__dirname, 'public.pem');
const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;
/** Warn in UI this many days before online validation is required (no post-expiry grace). */
const VALIDATION_WARNING_DAYS = 7;
const EXPECTED_TYP = 'payilo-license-v2';

async function verifyToken(token) {
  if (!fs.existsSync(PUBLIC_KEY_PATH)) {
    throw new Error('License public key missing. Run: npm run license:copy-public-key');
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

function checkClockRollback(stored) {
  if (!stored?.lastTrustedTime) return null;
  const lastTrusted = new Date(stored.lastTrustedTime).getTime();
  if (Date.now() + CLOCK_TOLERANCE_MS < lastTrusted) {
    return {
      status: 'clock_tamper',
      valid: false,
      locked: true,
      requiresOnline: true,
      message: 'System clock appears incorrect. Connect to the internet to validate license.',
    };
  }
  return null;
}

function tokenEpochOf(payload) {
  const n = Number(payload?.tokenEpoch ?? payload?.token_epoch);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function evaluateLicense(_userDataDir, deviceInfo, stored) {
  if (!stored?.token) {
    return {
      status: 'missing',
      valid: false,
      locked: true,
      requiresOnline: true,
      message: 'Enter your license key to activate Payilo POS.',
    };
  }

  if (stored.revoked) {
    return {
      status: 'invalid',
      valid: false,
      locked: true,
      requiresOnline: true,
      message: stored.revokeReason || 'License was revoked. Contact support.',
    };
  }

  const clockIssue = checkClockRollback(stored);
  if (clockIssue) return clockIssue;

  try {
    const payload = await verifyToken(stored.token);

    if (payload.typ && payload.typ !== EXPECTED_TYP) {
      return {
        status: 'invalid',
        valid: false,
        locked: true,
        message: 'Unsupported license token type.',
      };
    }

    const epoch = tokenEpochOf(payload);
    const minEpoch = Number(stored.minTokenEpoch || 0);
    if (epoch != null && minEpoch > 0 && epoch < minEpoch) {
      return {
        status: 'invalid',
        valid: false,
        locked: true,
        requiresOnline: true,
        message: 'License was revoked. Contact support or re-validate online.',
      };
    }

    if (payload.deviceId && payload.deviceId !== deviceInfo.deviceId) {
      return {
        status: 'invalid',
        valid: false,
        locked: true,
        message: 'License is bound to another device.',
      };
    }

    const tokenFingerprint = payload.fingerprintHash;
    const localFingerprint = hashFingerprint(deviceInfo.fingerprintHash);
    if (
      tokenFingerprint &&
      tokenFingerprint !== localFingerprint &&
      tokenFingerprint !== deviceInfo.fingerprintHash
    ) {
      return {
        status: 'invalid',
        valid: false,
        locked: true,
        message: 'Hardware fingerprint mismatch. Contact support for device transfer.',
      };
    }

    const nextValidationAt = payload.nextValidationAt || new Date(payload.exp * 1000).toISOString();
    const nextDate = new Date(nextValidationAt);
    const now = new Date();
    const daysRemaining = Math.max(0, Math.ceil((nextDate - now) / 86400000));
    const validationWarning =
      now <= nextDate && daysRemaining <= VALIDATION_WARNING_DAYS;

    if (now <= nextDate) {
      let message = `${daysRemaining} day(s) until online validation required`;
      if (validationWarning) {
        message =
          daysRemaining === 0
            ? 'Online validation due today. Connect to the internet soon — the app will lock after expiry.'
            : daysRemaining === 1
              ? '1 day left until online validation. Connect to the internet before the app locks.'
              : `${daysRemaining} days left until online validation. Connect to the internet before the app locks.`;
      }

      return {
        status: 'valid',
        valid: true,
        locked: false,
        requiresOnline: false,
        validationWarning,
        message,
        licenseKey: payload.licenseKey || stored.licenseKey,
        planName: payload.planName || stored.planName,
        maxDevices: payload.maxDevices ?? stored.maxDevices,
        customerName: payload.customerName || payload.accountName || stored.customerName,
        deviceId: payload.deviceId,
        nextValidationAt,
        daysRemaining,
        activatedAt: stored.activatedAt,
        tokenEpoch: epoch ?? stored.tokenEpoch,
      };
    }

    // No grace after expiry — lock immediately
    return {
      status: 'validation_required',
      valid: false,
      locked: true,
      requiresOnline: true,
      validationWarning: false,
      message: 'Offline validation period ended. Connect to the internet to continue.',
      licenseKey: payload.licenseKey || stored.licenseKey,
      nextValidationAt,
      planName: payload.planName || stored.planName,
      maxDevices: payload.maxDevices ?? stored.maxDevices,
      customerName: payload.customerName || payload.accountName || stored.customerName,
      deviceId: payload.deviceId,
      tokenEpoch: epoch ?? stored.tokenEpoch,
    };
  } catch (err) {
    return {
      status: 'invalid',
      valid: false,
      locked: true,
      requiresOnline: true,
      message: err.message || 'Invalid or tampered license.',
    };
  }
}

module.exports = {
  verifyToken,
  evaluateLicense,
  checkClockRollback,
  tokenEpochOf,
  VALIDATION_WARNING_DAYS,
  EXPECTED_TYP,
};
