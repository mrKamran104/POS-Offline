import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePasswordStrength,
  normalizeEmail,
  MIN_PASSWORD_LENGTH,
} from '../src/utils/passwordPolicy.js';
import { parseMaxDevices, clampValidationPeriodDays } from '../src/services/licenseKey.js';

test('normalizeEmail trims and lowercases', () => {
  assert.equal(normalizeEmail('  Admin@Payilo.COM '), 'admin@payilo.com');
});

test('validatePasswordStrength rejects weak and short passwords', () => {
  assert.ok(validatePasswordStrength('short'));
  assert.ok(validatePasswordStrength('changeme123'));
  assert.equal(validatePasswordStrength('A-strong-pass-99'), null);
  assert.ok(MIN_PASSWORD_LENGTH >= 12);
});

test('parseMaxDevices rejects invalid values', () => {
  assert.throws(() => parseMaxDevices(0), /at least 1/i);
  assert.throws(() => parseMaxDevices(-1));
  assert.equal(parseMaxDevices(3), 3);
});

test('clampValidationPeriodDays stays in 1..365', () => {
  assert.equal(clampValidationPeriodDays(0), 1);
  assert.equal(clampValidationPeriodDays(400), 365);
  assert.equal(clampValidationPeriodDays(30), 30);
});
