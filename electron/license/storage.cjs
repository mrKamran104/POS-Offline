const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config.cjs');

function licensePath(userDataDir) {
  return path.join(userDataDir, 'license.enc');
}

function deriveKey(fingerprintHash) {
  return crypto.scryptSync(`${config.appPepper}:${fingerprintHash}`, 'payilo-license-salt', 32);
}

function encryptPayload(fingerprintHash, data) {
  const key = deriveKey(fingerprintHash);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const json = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { iv: iv.toString('base64'), tag: tag.toString('base64'), data: encrypted.toString('base64') };
}

function decryptPayload(fingerprintHash, envelope) {
  const key = deriveKey(fingerprintHash);
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const data = Buffer.from(envelope.data, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

function loadLicense(userDataDir, fingerprintHash) {
  const file = licensePath(userDataDir);
  if (!fs.existsSync(file)) {
    const legacy = path.join(userDataDir, 'license.json');
    if (fs.existsSync(legacy)) {
      try {
        fs.unlinkSync(legacy);
      } catch {
        /* ignore */
      }
    }
    return null;
  }
  try {
    const envelope = JSON.parse(fs.readFileSync(file, 'utf8'));
    return decryptPayload(fingerprintHash, envelope);
  } catch {
    return null;
  }
}

function saveLicense(userDataDir, fingerprintHash, data) {
  const file = licensePath(userDataDir);
  const envelope = encryptPayload(fingerprintHash, {
    ...data,
    updatedAt: new Date().toISOString(),
  });
  fs.writeFileSync(file, JSON.stringify(envelope), 'utf8');
}

function clearLicense(userDataDir) {
  const file = licensePath(userDataDir);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

module.exports = { loadLicense, saveLicense, clearLicense };
