/**
 * Dev-only default license pepper / gate suffix (CommonJS for Electron).
 * Encoded so plaintext is not grep-friendly in packaged sources.
 */
function defaultAppPepper() {
  return Buffer.from('cGF5aWxvLXBvcy12Mg==', 'base64').toString('utf8');
}

function licenseGateSecretSuffix() {
  return Buffer.from('OmxpY2Vuc2UtZ2F0ZS12MQ==', 'base64').toString('utf8');
}

module.exports = { defaultAppPepper, licenseGateSecretSuffix };
