/**
 * Desktop license-gate.json HMAC (shared algorithm with electron/license/gateStatus.cjs).
 * Bound to deviceId so a copied gate file fails on another PC.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { defaultAppPepper, licenseGateSecretSuffix } from './middleware/devDefaults.js';

export const GATE_FILENAME = 'license-gate.json';
export const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export function isDefaultAppPepper(pepper = process.env.LICENSE_APP_PEPPER) {
  const p = String(pepper || defaultAppPepper());
  return p === defaultAppPepper();
}

export function isPackagedDesktop() {
  return process.env.IS_DESKTOP === '1' && process.env.ELECTRON_IS_PACKAGED === '1';
}

function signingSecret(pepper) {
  const p = String(pepper || process.env.LICENSE_APP_PEPPER || defaultAppPepper());
  return `${p}${licenseGateSecretSuffix()}`;
}

function payloadParts(payload, { legacy = false } = {}) {
  const maxTills = Number(payload.maxTills ?? payload.maxDevices) || 0;
  const parts = [
    payload.valid ? '1' : '0',
    payload.locked ? '1' : '0',
    payload.status || '',
    payload.nextValidationAt || '',
    payload.checkedAt || '',
    String(maxTills),
  ];
  if (!legacy) {
    parts.push(String(payload.deviceId || '').trim());
  }
  return parts.join('|');
}

export function signGatePayload(payload, { legacy = false, pepper } = {}) {
  return crypto
    .createHmac('sha256', signingSecret(pepper))
    .update(payloadParts(payload, { legacy }))
    .digest('hex');
}

/**
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function verifyGateEnvelope(envelope, { pepper, expectedDeviceId } = {}) {
  if (!envelope || typeof envelope !== 'object') {
    return { ok: false, reason: 'missing' };
  }

  if (isPackagedDesktop() && isDefaultAppPepper(pepper || process.env.LICENSE_APP_PEPPER)) {
    return { ok: false, reason: 'pepper_insecure' };
  }

  const deviceId = String(envelope.deviceId || '').trim();
  const expected = String(expectedDeviceId || process.env.POS_DEVICE_ID || '').trim();

  const sig = String(envelope.sig || '');
  const modern = signGatePayload(envelope, { legacy: false, pepper });
  let sigOk = Boolean(sig) && sig === modern;

  // Unpackaged / web-dev only: accept pre-deviceId gates until Electron rewrites them.
  if (!sigOk && !isPackagedDesktop()) {
    const legacy = signGatePayload(envelope, { legacy: true, pepper });
    sigOk = Boolean(sig) && sig === legacy;
  }

  if (!sigOk) {
    return { ok: false, reason: 'bad_signature' };
  }

  if (isPackagedDesktop()) {
    if (!deviceId) return { ok: false, reason: 'missing_device' };
    if (expected && deviceId !== expected) {
      return { ok: false, reason: 'device_mismatch' };
    }
  } else if (expected && deviceId && deviceId !== expected) {
    return { ok: false, reason: 'device_mismatch' };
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
