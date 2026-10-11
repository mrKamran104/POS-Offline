import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  createTillProof,
  verifyTillProofHeaders,
  tillProofRequired,
  TILL_PROOF_HEADERS,
} from '../tillProof.js';

describe('tillProof HMAC identity', () => {
  const pepper = 'custom-release-pepper-32chars!!';
  const deviceId = 'payilo-till-aaaa';
  const fp = 'a'.repeat(64);
  const prev = {};

  beforeEach(() => {
    for (const k of ['IS_DESKTOP', 'ELECTRON_IS_PACKAGED', 'LICENSE_APP_PEPPER']) {
      prev[k] = process.env[k];
    }
    process.env.LICENSE_APP_PEPPER = pepper;
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('round-trips a valid proof', () => {
    const ts = Math.floor(Date.now() / 1000);
    const proof = createTillProof(deviceId, fp, ts, pepper);
    expect(proof).toMatch(/^[a-f0-9]{64}$/);
    const headers = {
      [TILL_PROOF_HEADERS.fingerprint]: fp,
      [TILL_PROOF_HEADERS.ts]: String(ts),
      [TILL_PROOF_HEADERS.proof]: proof,
    };
    const check = verifyTillProofHeaders(headers, deviceId, { pepper, nowSec: ts });
    expect(check.ok).toBe(true);
    expect(check.fingerprintHash).toBe(fp);
  });

  it('rejects tampered proof and stale timestamps', () => {
    const ts = Math.floor(Date.now() / 1000);
    const proof = createTillProof(deviceId, fp, ts, pepper);
    expect(
      verifyTillProofHeaders(
        {
          [TILL_PROOF_HEADERS.fingerprint]: fp,
          [TILL_PROOF_HEADERS.ts]: String(ts),
          [TILL_PROOF_HEADERS.proof]: '0'.repeat(64),
        },
        deviceId,
        { pepper, nowSec: ts }
      ).reason
    ).toBe('bad_proof');

    expect(
      verifyTillProofHeaders(
        {
          [TILL_PROOF_HEADERS.fingerprint]: fp,
          [TILL_PROOF_HEADERS.ts]: String(ts - 10_000),
          [TILL_PROOF_HEADERS.proof]: createTillProof(deviceId, fp, ts - 10_000, pepper),
        },
        deviceId,
        { pepper, nowSec: ts }
      ).reason
    ).toBe('stale_proof');

    // Proof for a different device id must not verify.
    expect(
      verifyTillProofHeaders(
        {
          [TILL_PROOF_HEADERS.fingerprint]: fp,
          [TILL_PROOF_HEADERS.ts]: String(ts),
          [TILL_PROOF_HEADERS.proof]: proof,
        },
        'payilo-other',
        { pepper, nowSec: ts }
      ).reason
    ).toBe('bad_proof');
  });

  it('requires proof only on packaged desktop', () => {
    process.env.IS_DESKTOP = '1';
    process.env.ELECTRON_IS_PACKAGED = '1';
    expect(tillProofRequired()).toBe(true);
    process.env.ELECTRON_IS_PACKAGED = '0';
    expect(tillProofRequired()).toBe(false);
  });
});
