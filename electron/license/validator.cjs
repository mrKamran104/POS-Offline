const fs = require('fs');
const path = require('path');

const PUBLIC_KEY_PATH = path.join(__dirname, 'public.pem');

async function verifyToken(token) {
  if (!fs.existsSync(PUBLIC_KEY_PATH)) {
    throw new Error(
      'License public key missing. Run: npm run license:copy-public-key'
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

/** Signed start date from JWT — prevents client-side backdating */
function parseStartsAt(payload) {
  if (payload.startDate != null) {
    if (typeof payload.startDate === 'number') {
      return new Date(payload.startDate * 1000);
    }
    const d = new Date(payload.startDate);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (payload.nbf != null) {
    return new Date(payload.nbf * 1000);
  }
  if (payload.iat != null) {
    return new Date(payload.iat * 1000);
  }
  return null;
}

function ceilDaysBetween(from, to) {
  return Math.max(0, Math.ceil((to.getTime() - from.getTime()) / 86400000));
}

function formatDateEn(isoDate) {
  return new Date(isoDate).toLocaleDateString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildLicenseDetails(payload, stored) {
  const startsAtDate = parseStartsAt(payload);
  const expiresAt = new Date(payload.exp * 1000);
  const graceDays = payload.graceDays ?? 7;
  const graceEndsAt = new Date(expiresAt);
  graceEndsAt.setDate(graceEndsAt.getDate() + graceDays);
  const now = new Date();

  let daysRemaining = 0;
  let graceDaysRemaining = 0;
  if (startsAtDate && now < startsAtDate) {
    daysRemaining = ceilDaysBetween(startsAtDate, expiresAt);
  } else if (now <= expiresAt) {
    daysRemaining = ceilDaysBetween(now, expiresAt);
    graceDaysRemaining = graceDays;
  } else if (now <= graceEndsAt) {
    graceDaysRemaining = ceilDaysBetween(now, graceEndsAt);
  }

  return {
    startsAt:
      startsAtDate && !Number.isNaN(startsAtDate.getTime())
        ? startsAtDate.toISOString()
        : undefined,
    expiresAt: expiresAt.toISOString(),
    graceEndsAt: graceEndsAt.toISOString(),
    graceDays,
    daysRemaining,
    graceDaysRemaining,
    accountName: payload.accountName,
    deviceId: payload.deviceId,
    licenseId: payload.licenseId,
    activatedAt: stored?.activatedAt,
  };
}

function assertLicenseStarted(payload) {
  const startsAt = parseStartsAt(payload);
  if (!startsAt) return;
  const now = new Date();
  if (now < startsAt) {
    throw new Error(
      `License is not active yet. It starts on ${formatDateEn(startsAt.toISOString())}.`
    );
  }
}

/**
 * @returns {Promise<object>}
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

    const details = buildLicenseDetails(payload, stored);
    const startsAt = details.startsAt ? new Date(details.startsAt) : null;
    const expiresAt = new Date(details.expiresAt);
    const graceEndsAt = new Date(details.graceEndsAt);
    const now = new Date();

    if (startsAt && now < startsAt) {
      return {
        status: 'pending',
        valid: false,
        locked: true,
        message: `License starts on ${formatDateEn(details.startsAt)}`,
        ...details,
      };
    }

    if (now <= expiresAt) {
      return {
        status: 'valid',
        valid: true,
        locked: false,
        message: `${details.daysRemaining} day(s) remaining`,
        ...details,
      };
    }

    if (now <= graceEndsAt) {
      return {
        status: 'grace',
        valid: true,
        locked: false,
        message: `License expired — ${details.graceDaysRemaining} grace day(s) left`,
        ...details,
      };
    }

    return {
      status: 'expired',
      valid: false,
      locked: true,
      expiresAt: details.expiresAt,
      graceEndsAt: details.graceEndsAt,
      message: 'License expired. Renew to continue using Payilo POS.',
      ...details,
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

module.exports = {
  verifyToken,
  evaluateLicense,
  assertLicenseStarted,
  parseStartsAt,
  buildLicenseDetails,
};
