const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

function deviceIdPath(userDataDir) {
  return path.join(userDataDir, 'device-id.json');
}

function getWindowsMachineGuid() {
  if (process.platform !== 'win32') return null;
  try {
    const out = execSync(
      'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
      { encoding: 'utf8', timeout: 5000, windowsHide: true }
    );
    const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

/** Stable Mac hardware UUID — survives RAM/CPU reporting changes. */
function getMacHardwareUuid() {
  if (process.platform !== 'darwin') return null;
  try {
    const out = execSync(
      'ioreg -rd1 -c IOPlatformExpertDevice',
      { encoding: 'utf8', timeout: 5000 }
    );
    const match = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

function hardwareId() {
  return getWindowsMachineGuid() || getMacHardwareUuid() || 'no-hw-id';
}

/**
 * Stable fingerprint material (Win + Mac).
 * Omits totalmem / CPU model — those change and false-lock licenses.
 */
function buildFingerprintMaterial(stableSalt) {
  const parts = [
    os.hostname(),
    os.platform(),
    os.arch(),
    hardwareId(),
    stableSalt,
  ];
  return parts.join('|');
}

/** Pre-v2 material (included CPU + RAM) — used only to migrate existing devices. */
function buildLegacyFingerprintMaterial(stableSalt) {
  const parts = [
    os.hostname(),
    os.platform(),
    os.arch(),
    os.cpus()[0]?.model || 'cpu',
    String(os.totalmem()),
    getWindowsMachineGuid() || 'no-win-guid',
    stableSalt,
  ];
  return parts.join('|');
}

function computeFingerprintHash(material) {
  return crypto.createHash('sha256').update(material).digest('hex');
}

/** Must match server licenseKey.js — JWT carries this form, not the raw client hash. */
function hashFingerprint(fingerprintHash) {
  return crypto.createHash('sha256').update(String(fingerprintHash)).digest('hex');
}

function getOrCreateDeviceId(userDataDir) {
  const file = deviceIdPath(userDataDir);
  let stableSalt = crypto.randomBytes(16).toString('hex');

  if (fs.existsSync(file)) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data.deviceId && data.stableSalt) {
        const material = buildFingerprintMaterial(data.stableSalt);
        const fingerprintHash = computeFingerprintHash(material);

        if (data.fingerprintHash && data.fingerprintHash !== fingerprintHash) {
          const legacyHash = computeFingerprintHash(
            buildLegacyFingerprintMaterial(data.stableSalt)
          );
          // Migrate old CPU/RAM-bound fingerprints without locking the shop.
          if (data.fingerprintHash === legacyHash) {
            const migrated = {
              ...data,
              fingerprintHash,
              fingerprintMeta: {
                hostname: os.hostname(),
                platform: process.platform,
                arch: os.arch(),
                hasWindowsGuid: Boolean(getWindowsMachineGuid()),
                hasMacUuid: Boolean(getMacHardwareUuid()),
                fingerprintVersion: 2,
              },
            };
            fs.writeFileSync(file, JSON.stringify(migrated, null, 2), 'utf8');
            return migrated;
          }
          return {
            ...data,
            fingerprintMismatch: true,
            currentFingerprintHash: fingerprintHash,
          };
        }
        return {
          ...data,
          fingerprintHash,
          fingerprintMeta: data.fingerprintMeta || {
            hostname: os.hostname(),
            platform: process.platform,
            arch: os.arch(),
            fingerprintVersion: 2,
          },
        };
      }
      if (data.stableSalt) stableSalt = data.stableSalt;
    } catch {
      /* regenerate */
    }
  }

  const material = buildFingerprintMaterial(stableSalt);
  const fingerprintHash = computeFingerprintHash(material);
  const deviceHash = crypto.createHash('sha256').update(`${material}:device`).digest('hex');
  const deviceId = `payilo-${deviceHash.slice(0, 40)}`;

  const payload = {
    deviceId,
    stableSalt,
    fingerprintHash,
    createdAt: new Date().toISOString(),
    fingerprintMeta: {
      hostname: os.hostname(),
      platform: process.platform,
      arch: os.arch(),
      hasWindowsGuid: Boolean(getWindowsMachineGuid()),
      hasMacUuid: Boolean(getMacHardwareUuid()),
      fingerprintVersion: 2,
    },
  };

  fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

module.exports = {
  getOrCreateDeviceId,
  computeFingerprintHash,
  buildFingerprintMaterial,
  hashFingerprint,
};
