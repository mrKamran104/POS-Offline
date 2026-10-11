const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config.cjs');
const { licenseGateSecretSuffix } = require('./devDefaults.cjs');

const GATE_FILENAME = 'license-gate.json';
/** Backend rejects gate files older than this even if HMAC is valid. */
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function gatePath(userDataDir) {
  return path.join(userDataDir, GATE_FILENAME);
}

function signingSecret() {
  return `${config.appPepper}${licenseGateSecretSuffix()}`;
}

function signPayload(payload, { legacy = false } = {}) {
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
  return crypto.createHmac('sha256', signingSecret()).update(parts.join('|')).digest('hex');
}

/**
 * Publish license gate status for the local Express backend to enforce.
 * @param {string} userDataDir
 * @param {object} status
 * @param {string} [deviceId] bound into HMAC so gate files cannot be copied across PCs
 */
function writeGateStatus(userDataDir, status, deviceId) {
  const checkedAt = new Date().toISOString();
  const payload = {
    valid: Boolean(status?.valid) && !status?.locked,
    locked: Boolean(status?.locked),
    status: status?.status || 'missing',
    nextValidationAt: status?.nextValidationAt || null,
    checkedAt,
    maxDevices: Number(status?.maxDevices) > 0 ? Math.floor(Number(status.maxDevices)) : 1,
    maxTills: Number(status?.maxTills || status?.maxDevices) > 0
      ? Math.floor(Number(status.maxTills || status.maxDevices))
      : 1,
    deviceId: String(deviceId || status?.deviceId || '').trim(),
  };
  payload.sig = signPayload(payload);

  const file = gatePath(userDataDir);
  fs.writeFileSync(file, JSON.stringify(payload), 'utf8');
  return payload;
}

function readGateStatus(userDataDir) {
  const file = gatePath(userDataDir);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Verify a gate file (used by backend; duplicated logic kept in backend middleware
 * so the child process does not require Electron modules).
 */
function verifyGateStatus(envelope) {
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

module.exports = {
  GATE_FILENAME,
  MAX_AGE_MS,
  writeGateStatus,
  readGateStatus,
  verifyGateStatus,
  signPayload,
  gatePath,
};
