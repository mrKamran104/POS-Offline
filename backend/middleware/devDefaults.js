/**
 * Dev-only default license pepper / gate suffix.
 * Encoded so plaintext is not grep-friendly in packaged sources.
 * Release builds must set LICENSE_APP_PEPPER (assert-release-license-env).
 */
export function defaultAppPepper() {
  return Buffer.from('cGF5aWxvLXBvcy12Mg==', 'base64').toString('utf8');
}

/** Includes leading colon — append to pepper for HMAC secret. */
export function licenseGateSecretSuffix() {
  return Buffer.from('OmxpY2Vuc2UtZ2F0ZS12MQ==', 'base64').toString('utf8');
}
