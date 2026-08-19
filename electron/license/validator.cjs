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
    clockTolerance: Math.floor(CLOCK_TOLERANCE_MS / 1000),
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
      licenseKey: stored.licenseKey,
      planName: stored.planName,
      maxDevices: stored.maxDevices,
      customerName: stored.customerName,
      nextValidationAt: stored.nextValidationAt,
    };
  }
  return null;
}

function tokenEpochOf(payload) {
  const n = Number(payload?.tokenEpoch ?? payload?.token_epoch);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function storedLicenseFields(stored) {
  if (!stored) return {};
  return {
    licenseKey: stored.licenseKey || undefined,
    planName: stored.planName || undefined,
    maxDevices: stored.maxDevices ?? undefined,
    customerName: stored.customerName || undefined,
    nextValidationAt: stored.nextValidationAt || undefined,
    activatedAt: stored.activatedAt || undefined,
    tokenEpoch: stored.tokenEpoch || undefined,
  };
}

/** Map jose / JWT verify failures to actionable POS status (never dump raw claim errors). */
function statusFromVerifyError(err, stored) {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '');
  const lower = msg.toLowerCase();
  const base = {
    valid: false,
    locked: true,
    requiresOnline: true,
    ...storedLicenseFields(stored),
  };

  const expired =
    code === 'ERR_JWT_EXPIRED' ||
    lower.includes('"exp" claim') ||
    lower.includes('exp claim timestamp') ||
    (lower.includes('exp') && lower.includes('timestamp check failed'));

  if (expired) {
    return {
      ...base,
      status: 'validation_required',
      message:
        'Offline validation period ended. Connect to the internet and tap Validate. If you already renewed on the server, Validate will unlock the app.',
    };
  }

  if (lower.includes('"nbf" claim') || lower.includes('nbf claim timestamp')) {
    return {
      ...base,
      status: 'clock_tamper',
      message:
        'System date/time looks wrong (license not valid yet). Turn on automatic time, then Validate online.',
    };
  }

  return {
    ...base,
    status: 'invalid',
    message:
      'License token could not be verified. Re-activate with your license key, or contact support.',
  };
}

async function evaluateLicense(_userDataDir, deviceInfo, stored) {
  if (!stored?.token) {
    return {
      status: 'missing',
      valid: false,
      locked: true,
      requiresOnline: true,
      message: `Enter your license key to activate ${require('../editionBrand.cjs').getEditionProductName(process.env.SHOP_TYPE)}.`,
    };
  }

  if (stored.revoked) {
    return {
      status: 'invalid',
      valid: false,
      locked: true,
      requiresOnline: true,
      message: stored.revokeReason || 'License was revoked. Contact support.',
      ...storedLicenseFields(stored),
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
        ...storedLicenseFields(stored),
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
        ...storedLicenseFields(stored),
      };
    }

    if (payload.deviceId && payload.deviceId !== deviceInfo.deviceId) {
      return {
        status: 'invalid',
        valid: false,
        locked: true,
        message: 'License is bound to another device.',
        ...storedLicenseFields(stored),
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
        ...storedLicenseFields(stored),
      };
    }

    const nextValidationAt = payload.nextValidationAt || new Date(payload.exp * 1000).toISOString();
    const nextDate = new Date(nextValidationAt);
    const now = new Date();
    const daysRemaining = Math.max(0, Math.ceil((nextDate - now) / 86400000));
    const validationWarning =
      now <= nextDate && daysRemaining <= VALIDATION_WARNING_DAYS;

    if (now <= nextDate) {
      let message = `${daysRemaining} day(s) until offline check-in`;
      if (validationWarning) {
        message =
          daysRemaining === 0
            ? 'Check-in due today. Go online if license is active. Renewal: contact developer.'
            : daysRemaining === 1
              ? 'Check-in in 1 day. Go online if license is active. Renewal: contact developer.'
              : `Check-in in ${daysRemaining} days. Go online if license is active. Renewal: contact developer.`;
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
        maxDevices: payload.maxTills ?? payload.maxDevices ?? stored.maxDevices,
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
      message: 'Check-in overdue. Validate online if license is active, or contact developer.',
      licenseKey: payload.licenseKey || stored.licenseKey,
      nextValidationAt,
      planName: payload.planName || stored.planName,
      maxDevices: payload.maxTills ?? payload.maxDevices ?? stored.maxDevices,
      customerName: payload.customerName || payload.accountName || stored.customerName,
      deviceId: payload.deviceId,
      tokenEpoch: epoch ?? stored.tokenEpoch,
    };
  } catch (err) {
    return statusFromVerifyError(err, stored);
  }
}

module.exports = {
  verifyToken,
  evaluateLicense,
  checkClockRollback,
  tokenEpochOf,
  statusFromVerifyError,
  VALIDATION_WARNING_DAYS,
  EXPECTED_TYP,
};
