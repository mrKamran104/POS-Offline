/** Shared admin password rules (bootstrap + profile). */
export const WEAK_PASSWORDS = new Set([
  'changeme123',
  'password',
  'admin',
  'admin123',
  'payilo',
  'password123',
  '123456789012',
]);

export const MIN_PASSWORD_LENGTH = 12;

/** Returns an error message or null if the password is acceptable. */
export function validatePasswordStrength(password) {
  if (!password || typeof password !== 'string') {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (WEAK_PASSWORDS.has(password.toLowerCase())) {
    return 'Password is too common. Choose a stronger password.';
  }
  return null;
}

export function normalizeEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}
