import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const SCRYPT_KEYLEN = 32;

/**
 * In-memory fail tracker shared by verify endpoint + invoice/checkout override (P6).
 * Active locks are also written to manager-pin-lock.json under POS_DATA_DIR so a
 * backend restart mid-lock does not clear the cooldown (audit already logs lock/fail).
 */
const managerPinAttempts = new Map();
const MANAGER_PIN_MAX_FAILS = 5;
const MANAGER_PIN_LOCK_MS = 5 * 60 * 1000;

let lockFilePath = path.join(process.env.POS_DATA_DIR || '.', 'manager-pin-lock.json');

export function initManagerPinLockPersist(dataDir) {
  if (dataDir) {
    lockFilePath = path.join(dataDir, 'manager-pin-lock.json');
  }
  loadManagerPinLocks();
}

function loadManagerPinLocks() {
  try {
    if (!fs.existsSync(lockFilePath)) return;
    const raw = JSON.parse(fs.readFileSync(lockFilePath, 'utf8'));
    if (!raw || typeof raw !== 'object') return;
    const now = Date.now();
    for (const [userId, state] of Object.entries(raw)) {
      const lockedUntil = Number(state?.lockedUntil) || 0;
      if (lockedUntil > now) {
        managerPinAttempts.set(userId, {
          count: Number(state?.count) || 0,
          lockedUntil,
        });
      }
    }
  } catch {
    // Missing/corrupt — start fresh (fail counts already reset on restart historically).
  }
}

function persistManagerPinLocks() {
  try {
    const now = Date.now();
    const out = {};
    for (const [userId, state] of managerPinAttempts.entries()) {
      const lockedUntil = Number(state?.lockedUntil) || 0;
      if (lockedUntil > now) {
        out[userId] = { count: Number(state?.count) || 0, lockedUntil };
      }
    }
    fs.writeFileSync(lockFilePath, JSON.stringify(out));
  } catch (err) {
    console.warn('Failed to persist manager PIN lock:', err?.message || err);
  }
}

function readPinSecrets(tpl) {
  const hash = tpl?.managerPinHash;
  const salt = tpl?.managerPinSalt;
  if (!hash || !salt) return null;
  return { hash: String(hash), salt: String(salt) };
}

export function isManagerPinConfigured(tpl) {
  return Boolean(readPinSecrets(tpl));
}

export function hashManagerPin(pin) {
  return hashDigitsPin(pin, 'Manager PIN');
}

/** 4–6 digit PIN hash for manager override or per-user bill confirm. */
export function hashDigitsPin(pin, label = 'PIN') {
  const normalized = String(pin || '').trim();
  if (!normalized || normalized.length < 4 || normalized.length > 6) {
    throw new Error(`${label} must be 4–6 digits`);
  }
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`${label} must contain digits only`);
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(normalized, salt, SCRYPT_KEYLEN).toString('hex');
  return { hash, salt };
}

export function verifyDigitsPin(storedHash, storedSalt, pin) {
  if (!storedHash || !storedSalt) return false;
  const candidate = String(pin || '').trim();
  if (!candidate) return false;
  try {
    const derived = crypto.scryptSync(candidate, String(storedSalt), SCRYPT_KEYLEN);
    const stored = Buffer.from(String(storedHash), 'hex');
    if (stored.length !== derived.length) return false;
    return crypto.timingSafeEqual(stored, derived);
  } catch {
    return false;
  }
}

export function verifyManagerPin(tpl, pin) {
  const secrets = readPinSecrets(tpl);
  if (!secrets) return false;
  return verifyDigitsPin(secrets.hash, secrets.salt, pin);
}

/**
 * Shared lockout + verify for manager PIN.
 * On fail increments; on lock returns 429; on success clears attempts.
 * @returns {{ ok: true } | { ok: false, status: number, error: string, locked?: boolean, fails?: number }}
 */
export function attemptManagerPin(tpl, pin, userId) {
  // Scoped globally (not per-user): there is a single shared manager PIN for the
  // whole shop, so per-user keying would let each cashier account run its own
  // independent 5-attempt budget against the same PIN — defeating the lockout.
  void userId;
  const uid = 'manager-pin';
  const now = Date.now();
  const state = managerPinAttempts.get(uid);
  if (state?.lockedUntil && now < state.lockedUntil) {
    const secs = Math.ceil((state.lockedUntil - now) / 1000);
    return {
      ok: false,
      status: 429,
      error: `Too many failed PIN attempts. Try again in ${secs}s`,
      locked: true,
    };
  }

  if (!isManagerPinConfigured(tpl)) {
    return { ok: false, status: 400, error: 'Manager PIN is not configured in Settings' };
  }

  if (!verifyManagerPin(tpl, pin)) {
    const prevCount = state?.lockedUntil && now >= state.lockedUntil ? 0 : state?.count || 0;
    const count = prevCount + 1;
    if (count >= MANAGER_PIN_MAX_FAILS) {
      managerPinAttempts.set(uid, { count: 0, lockedUntil: now + MANAGER_PIN_LOCK_MS });
      persistManagerPinLocks();
      return {
        ok: false,
        status: 429,
        error: 'Too many failed PIN attempts. Try again in 5 minutes',
        locked: true,
        fails: MANAGER_PIN_MAX_FAILS,
      };
    }
    managerPinAttempts.set(uid, { count, lockedUntil: 0 });
    return { ok: false, status: 403, error: 'Invalid manager PIN', fails: count };
  }

  managerPinAttempts.delete(uid);
  persistManagerPinLocks();
  return { ok: true };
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
  // Never send FBR Bearer token to the browser — cashiers load invoice settings too.
  if (out.fbr && typeof out.fbr === 'object') {
    const token = String(out.fbr.apiToken ?? out.fbr.token ?? '').trim();
    out.fbr = {
      ...out.fbr,
      apiToken: '',
      apiTokenConfigured: Boolean(token),
    };
    delete out.fbr.token;
  }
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
