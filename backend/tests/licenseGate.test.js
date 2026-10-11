import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { signGatePayload, verifyGateEnvelope, isDefaultAppPepper } from '../licenseGate.js';
import { defaultAppPepper } from '../middleware/devDefaults.js';

describe('licenseGate HMAC + device bind', () => {
  const prev = {};

  beforeEach(() => {
    for (const k of ['IS_DESKTOP', 'ELECTRON_IS_PACKAGED', 'LICENSE_APP_PEPPER', 'POS_DEVICE_ID']) {
      prev[k] = process.env[k];
    }
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  function validGate(overrides = {}) {
    const payload = {
      valid: true,
      locked: false,
      status: 'active',
      nextValidationAt: new Date(Date.now() + 86400000).toISOString(),
      checkedAt: new Date().toISOString(),
      maxTills: 2,
      deviceId: 'payilo-abc123',
      ...overrides,
    };
    return { ...payload, sig: signGatePayload(payload, { pepper: process.env.LICENSE_APP_PEPPER }) };
  }

  it('detects the default pepper', () => {
    expect(isDefaultAppPepper(defaultAppPepper())).toBe(true);
    expect(isDefaultAppPepper('custom-release-pepper-32chars!!')).toBe(false);
  });

  it('accepts a device-bound gate on packaged desktop with custom pepper', () => {
    process.env.IS_DESKTOP = '1';
    process.env.ELECTRON_IS_PACKAGED = '1';
    process.env.LICENSE_APP_PEPPER = 'custom-release-pepper-32chars!!';
    process.env.POS_DEVICE_ID = 'payilo-abc123';
    const gate = validGate();
    expect(verifyGateEnvelope(gate).ok).toBe(true);
  });

  it('rejects forged gate signed with wrong pepper', () => {
    process.env.IS_DESKTOP = '1';
    process.env.ELECTRON_IS_PACKAGED = '1';
    process.env.LICENSE_APP_PEPPER = 'custom-release-pepper-32chars!!';
    process.env.POS_DEVICE_ID = 'payilo-abc123';
    const gate = validGate();
    gate.sig = signGatePayload(gate, { pepper: 'attacker-pepper-xxxxxxxx' });
    expect(verifyGateEnvelope(gate).reason).toBe('bad_signature');
  });

  it('rejects packaged builds still using the default pepper (anti-forge)', () => {
    process.env.IS_DESKTOP = '1';
    process.env.ELECTRON_IS_PACKAGED = '1';
    process.env.LICENSE_APP_PEPPER = defaultAppPepper();
    process.env.POS_DEVICE_ID = 'payilo-abc123';
    const gate = validGate();
    expect(verifyGateEnvelope(gate).reason).toBe('pepper_insecure');
  });

  it('rejects a gate copied onto another PC (device mismatch)', () => {
    process.env.IS_DESKTOP = '1';
    process.env.ELECTRON_IS_PACKAGED = '1';
    process.env.LICENSE_APP_PEPPER = 'custom-release-pepper-32chars!!';
    process.env.POS_DEVICE_ID = 'payilo-other-pc';
    const gate = validGate({ deviceId: 'payilo-abc123' });
    expect(verifyGateEnvelope(gate).reason).toBe('device_mismatch');
  });

  it('still accepts legacy (no deviceId) gates when unpackaged', () => {
    process.env.IS_DESKTOP = '1';
    process.env.ELECTRON_IS_PACKAGED = '0';
    process.env.LICENSE_APP_PEPPER = 'custom-release-pepper-32chars!!';
    delete process.env.POS_DEVICE_ID;
    const payload = {
      valid: true,
      locked: false,
      status: 'active',
      nextValidationAt: new Date(Date.now() + 86400000).toISOString(),
      checkedAt: new Date().toISOString(),
      maxTills: 1,
    };
    const gate = {
      ...payload,
      sig: signGatePayload(payload, { legacy: true, pepper: process.env.LICENSE_APP_PEPPER }),
    };
    expect(verifyGateEnvelope(gate).ok).toBe(true);
  });
});
