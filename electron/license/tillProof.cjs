const crypto = require('crypto');
const config = require('./config.cjs');
const { licenseGateSecretSuffix } = require('./devDefaults.cjs');

function proofSecret() {
  return `${config.appPepper}${licenseGateSecretSuffix()}:till-v1`;
}

function normalizeFingerprint(raw) {
  const fp = String(raw || '')
    .trim()
    .toLowerCase();
  if (!fp || fp.length < 16 || fp.length > 128) return '';
  if (!/^[a-f0-9]+$/.test(fp)) return '';
  return fp;
}

function createTillProof(deviceId, fingerprintHash, tsSec) {
  const id = String(deviceId || '').trim();
  const fp = normalizeFingerprint(fingerprintHash);
  const ts = Math.floor(Number(tsSec) || 0);
  if (!id || !fp || !(ts > 0)) return '';
  const body = `${id}|${fp}|${ts}`;
  return crypto.createHmac('sha256', proofSecret()).update(body).digest('hex');
}

/** Headers for LAN API calls from this till (renderer must not see the pepper). */
function buildTillProofHeaders(deviceInfo) {
  const deviceId = String(deviceInfo?.deviceId || '').trim();
  const fingerprintHash = normalizeFingerprint(deviceInfo?.fingerprintHash);
  if (!deviceId || !fingerprintHash || deviceInfo?.fingerprintMismatch) {
    return null;
  }
  const ts = Math.floor(Date.now() / 1000);
  const proof = createTillProof(deviceId, fingerprintHash, ts);
  if (!proof) return null;
  return {
    'X-Pos-Device-Id': deviceId,
    'X-Pos-Device-Fp': fingerprintHash,
    'X-Pos-Device-Ts': String(ts),
    'X-Pos-Device-Proof': proof,
    'X-Pos-Device-Label': String(deviceInfo?.fingerprintMeta?.hostname || '').slice(0, 80),
  };
}

module.exports = {
  createTillProof,
  buildTillProofHeaders,
  normalizeFingerprint,
};
