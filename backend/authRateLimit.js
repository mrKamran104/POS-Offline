/**
 * In-memory fail counters for login + bill PIN (LAN brute-force protection).
 * Keys are normalized identifiers; locks auto-expire.
 */

const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;

/** @type {Map<string, { count: number, lockedUntil: number }>} */
const attempts = new Map();

function normalizeKey(kind, id) {
  return `${kind}:${String(id || '').trim().toLowerCase()}`;
}

export function authAttemptStatus(kind, id) {
  const key = normalizeKey(kind, id);
  const state = attempts.get(key);
  if (!state) return { locked: false, remainingMs: 0, fails: 0 };
  const now = Date.now();
  if (state.lockedUntil > now) {
    return { locked: true, remainingMs: state.lockedUntil - now, fails: state.count };
  }
  if (state.lockedUntil && state.lockedUntil <= now) {
    attempts.delete(key);
    return { locked: false, remainingMs: 0, fails: 0 };
  }
  return { locked: false, remainingMs: 0, fails: state.count || 0 };
}

export function recordAuthFailure(kind, id) {
  const key = normalizeKey(kind, id);
  const now = Date.now();
  const prev = attempts.get(key) || { count: 0, lockedUntil: 0 };
  if (prev.lockedUntil > now) {
    return { locked: true, remainingMs: prev.lockedUntil - now, fails: prev.count };
  }
  const count = (prev.count || 0) + 1;
  const lockedUntil = count >= MAX_FAILS ? now + LOCK_MS : 0;
  attempts.set(key, { count, lockedUntil });
  return {
    locked: lockedUntil > 0,
    remainingMs: lockedUntil > 0 ? LOCK_MS : 0,
    fails: count,
  };
}

export function clearAuthFailures(kind, id) {
  attempts.delete(normalizeKey(kind, id));
}

export function authLockMessage(remainingMs) {
  const mins = Math.max(1, Math.ceil((Number(remainingMs) || 0) / 60000));
  return `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`;
}
