import { getEditionProductName } from '../shopType.js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { defaultAppPepper, licenseGateSecretSuffix } from './devDefaults.js';
import { isLoopbackRequest } from '../lanAccess.js';

const GATE_FILENAME = 'license-gate.json';
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Paths that stay open so Electron can boot and show the license screen.
 * Relative to the `/api` mount (Express strips the mount prefix from req.path).
 */
const OPEN_PATHS = new Set(['/health', '/app/info']);

function signingSecret() {
  const pepper = process.env.LICENSE_APP_PEPPER || defaultAppPepper();
  return `${pepper}${licenseGateSecretSuffix()}`;
}

function signPayload(payload) {
  const maxTills = Number(payload.maxTills ?? payload.maxDevices) || 0;
  const body = [
    payload.valid ? '1' : '0',
    payload.locked ? '1' : '0',
    payload.status || '',
    payload.nextValidationAt || '',
    payload.checkedAt || '',
    String(maxTills),
  ].join('|');
  return crypto.createHmac('sha256', signingSecret()).update(body).digest('hex');
}

function verifyGate(envelope) {
  if (!envelope || typeof envelope !== 'object') {
    return { ok: false, reason: 'missing' };
  }
  const expected = signPayload(envelope);
  if (!envelope.sig || envelope.sig !== expected) {
    return { ok: false, reason: 'bad_signature' };
  }
  const checkedAt = new Date(envelope.checkedAt).getTime();
  if (!Number.isFinite(checkedAt) || Date.now() - checkedAt > MAX_AGE_MS) {
    return { ok: false, reason: 'stale' };
  }
  if (envelope.nextValidationAt) {
    const until = new Date(envelope.nextValidationAt).getTime();
    if (Number.isFinite(until) && Date.now() > until && envelope.status !== 'skipped') {
      return { ok: false, reason: 'expired' };
    }
  }
  if (!envelope.valid || envelope.locked) {
    return { ok: false, reason: 'locked' };
  }
  return { ok: true };
}

export function readGateFile(dataDir) {
  const file = path.join(dataDir, GATE_FILENAME);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Desktop-only license gate. Web/dev backend (IS_DESKTOP !== '1') is unchanged.
 */
export function createLicenseMiddleware(dataDir) {
  return function requireDesktopLicense(req, res, next) {
    if (process.env.IS_DESKTOP !== '1') {
      return next();
    }

    const pathname = req.path || req.url?.split('?')[0] || '';
    if (OPEN_PATHS.has(pathname)) {
      return next();
    }
    // Main-PC Electron backup posts to loopback only — never from another till.
    if (
      (pathname === '/system/backup-sqlite' || pathname === '/system/backup-postgres') &&
      isLoopbackRequest(req)
    ) {
      return next();
    }

    // Skip only for unpackaged Electron (`electron:dev`). Stolen backend-dist
    // without ELECTRON_IS_PACKAGED=0 must not honor LICENSE_SKIP.
    if (process.env.ELECTRON_IS_PACKAGED === '1') {
      // fall through to gate check
    } else if (
      process.env.LICENSE_SKIP === '1' &&
      process.env.ELECTRON_IS_PACKAGED === '0'
    ) {
      return next();
    }

    const gate = readGateFile(dataDir);
    const check = verifyGate(gate);
    if (check.ok) {
      return next();
    }

    return res.status(402).json({
      error: 'License required',
      code: 'LICENSE_REQUIRED',
      reason: check.reason,
      message:
        check.reason === 'expired'
          ? 'License validation period ended. Connect to the internet to validate.'
          : `Activate or validate your license to use ${getEditionProductName()}.`,
    });
  };
}
