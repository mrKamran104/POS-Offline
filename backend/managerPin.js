import crypto from 'crypto';

const SCRYPT_KEYLEN = 32;

function readPinSecrets(tpl) {
  const hash = tpl?.managerPinHash;
  const salt = tpl?.managerPinSalt;
  if (!hash || !salt) return null;
  return { hash: String(hash), salt: String(salt) };
}

export function isManagerPinConfigured(db, readTemplateConfig) {
  const tpl = readTemplateConfig(db);
  return Boolean(readPinSecrets(tpl));
}

export function hashManagerPin(pin) {
  const normalized = String(pin || '').trim();
  if (!normalized || normalized.length < 4 || normalized.length > 12) {
    throw new Error('Manager PIN must be 4–12 digits');
  }
  if (!/^\d+$/.test(normalized)) {
    throw new Error('Manager PIN must contain digits only');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(normalized, salt, SCRYPT_KEYLEN).toString('hex');
  return { hash, salt };
}

export function verifyManagerPin(db, readTemplateConfig, pin) {
  const secrets = readPinSecrets(readTemplateConfig(db));
  if (!secrets) return false;
  const candidate = String(pin || '').trim();
  if (!candidate) return false;
  try {
    const derived = crypto.scryptSync(candidate, secrets.salt, SCRYPT_KEYLEN);
    const stored = Buffer.from(secrets.hash, 'hex');
    if (stored.length !== derived.length) return false;
    return crypto.timingSafeEqual(stored, derived);
  } catch {
    return false;
  }
}

/** Strip secrets from template sent to clients; expose configured flag only. */
export function publicTemplateConfig(tpl) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  const out = { ...tpl };
  delete out.managerPinHash;
  delete out.managerPinSalt;
  delete out.managerPin;
  delete out.clearManagerPin;
  out.managerPinConfigured = Boolean(readPinSecrets(tpl));
  return out;
}

export function applyManagerPinToTemplate(existingTpl, { managerPin, clearManagerPin }) {
  const next = { ...(existingTpl || {}) };
  if (clearManagerPin) {
    delete next.managerPinHash;
    delete next.managerPinSalt;
  }
  if (managerPin != null && String(managerPin).trim() !== '') {
    const { hash, salt } = hashManagerPin(managerPin);
    next.managerPinHash = hash;
    next.managerPinSalt = salt;
  }
  delete next.managerPin;
  delete next.clearManagerPin;
  return next;
}
