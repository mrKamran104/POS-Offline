/**
 * In-memory admin login lockout after repeated failures.
 * Cleared on process restart (pair with rate limiting).
 */
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

const failures = new Map();

function keyFor(req, email) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return `${String(email || '').toLowerCase()}|${ip}`;
}

export function getLoginLockout(req, email) {
  const key = keyFor(req, email);
  const entry = failures.get(key);
  if (!entry) return { locked: false, remainingAttempts: MAX_ATTEMPTS };

  if (entry.lockedUntil && Date.now() < entry.lockedUntil) {
    const retryAfterSec = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
    return { locked: true, retryAfterSec, remainingAttempts: 0 };
  }

  if (entry.lockedUntil && Date.now() >= entry.lockedUntil) {
    failures.delete(key);
    return { locked: false, remainingAttempts: MAX_ATTEMPTS };
  }

  return {
    locked: false,
    remainingAttempts: Math.max(0, MAX_ATTEMPTS - entry.count),
  };
}

export function recordLoginFailure(req, email) {
  const key = keyFor(req, email);
  const entry = failures.get(key) || { count: 0, lockedUntil: null };
  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = Date.now() + LOCKOUT_MS;
  }
  failures.set(key, entry);
  return getLoginLockout(req, email);
}

export function clearLoginFailures(req, email) {
  failures.delete(keyFor(req, email));
}
