/**
 * Till device proof: HMAC over deviceId + fingerprint + timestamp.
 * Stops casual X-Pos-Device-Id spoofing on the LAN without the app pepper + local fp.
 */
import crypto from 'crypto';
import { defaultAppPepper, licenseGateSecretSuffix } from './middleware/devDefaults.js';

const PROOF_HEADER = 'x-pos-device-proof';
const FP_HEADER = 'x-pos-device-fp';
const TS_HEADER = 'x-pos-device-ts';
const MAX_SKEW_SEC = 5 * 60;

function proofSecret(pepper = process.env.LICENSE_APP_PEPPER) {
  const p = String(pepper || defaultAppPepper());
  return `${p}${licenseGateSecretSuffix()}:till-v1`;
}

export function normalizeFingerprint(raw) {
  const fp = String(raw || '')
    .trim()
    .toLowerCase();
  if (!fp || fp.length < 16 || fp.length > 128) return '';
  if (!/^[a-f0-9]+$/.test(fp)) return '';
  return fp;
}

export function createTillProof(deviceId, fingerprintHash, tsSec, pepper) {
  const id = String(deviceId || '').trim();
  const fp = normalizeFingerprint(fingerprintHash);
  const ts = Math.floor(Number(tsSec) || 0);
  if (!id || !fp || !(ts > 0)) return '';
  const body = `${id}|${fp}|${ts}`;
  return crypto.createHmac('sha256', proofSecret(pepper)).update(body).digest('hex');
}

/**
 * @returns {{ ok: true, fingerprintHash: string, ts: number } | { ok: false, reason: string }}
 */
export function verifyTillProofHeaders(headers, deviceId, { pepper, nowSec } = {}) {
  const id = String(deviceId || '').trim();
  if (!id) return { ok: false, reason: 'missing_device' };

  const h = headers || {};
  const fp = normalizeFingerprint(h[FP_HEADER] || h['X-Pos-Device-Fp']);
  const proof = String(h[PROOF_HEADER] || h['X-Pos-Device-Proof'] || '')
    .trim()
    .toLowerCase();
  const ts = Math.floor(Number(h[TS_HEADER] || h['X-Pos-Device-Ts']) || 0);
  if (!fp) return { ok: false, reason: 'missing_fingerprint' };
  if (!proof || !/^[a-f0-9]{64}$/.test(proof)) return { ok: false, reason: 'missing_proof' };
  if (!(ts > 0)) return { ok: false, reason: 'missing_ts' };

  const now = Math.floor(Number(nowSec) || Date.now() / 1000);
  if (Math.abs(now - ts) > MAX_SKEW_SEC) return { ok: false, reason: 'stale_proof' };

  const expected = createTillProof(id, fp, ts, pepper);
  const a = Buffer.from(proof, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'bad_proof' };
  }
  return { ok: true, fingerprintHash: fp, ts };
}

/** Packaged desktop builds must require till proofs on LAN. */
export function tillProofRequired() {
  return process.env.IS_DESKTOP === '1' && process.env.ELECTRON_IS_PACKAGED === '1';
}

export const TILL_PROOF_HEADERS = {
  proof: PROOF_HEADER,
  fingerprint: FP_HEADER,
  ts: TS_HEADER,
};
