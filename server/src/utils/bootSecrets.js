import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function looksLikePlaceholder(value) {
  const v = String(value || '').toLowerCase();
  return (
    v.includes('change-this') ||
    v.includes('dev-only-replace') ||
    v.includes('changeme') ||
    v === 'change-this-to-a-long-random-secret-min-32-chars' ||
    v === 'change-this-pos-registration-key'
  );
}

/**
 * Fail fast in production when secrets look missing or copied from .env.example.
 * In development, warn only.
 */
export function assertBootSecrets() {
  const isProd = process.env.NODE_ENV === 'production';
  const problems = [];

  const jwt = process.env.ADMIN_JWT_SECRET || '';
  if (!jwt || jwt.length < 32) {
    problems.push('ADMIN_JWT_SECRET must be at least 32 characters');
  } else if (looksLikePlaceholder(jwt)) {
    problems.push('ADMIN_JWT_SECRET still looks like an .env.example placeholder');
  }

  const pos = String(process.env.POS_REGISTRATION_KEY || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!pos.length) {
    problems.push('POS_REGISTRATION_KEY is required');
  } else if (pos.some(looksLikePlaceholder)) {
    problems.push('POS_REGISTRATION_KEY still looks like an .env.example placeholder');
  }

  const keysDir = path.join(__dirname, '../../keys');
  const hasFileKeys =
    fs.existsSync(path.join(keysDir, 'private.pem')) &&
    fs.existsSync(path.join(keysDir, 'public.pem'));
  const hasEnvKeys = Boolean(process.env.RSA_PRIVATE_KEY && process.env.RSA_PUBLIC_KEY);
  if (!hasFileKeys && !hasEnvKeys) {
    problems.push('RSA keys missing (run npm run keys:generate or set RSA_*_KEY env vars)');
  }

  if (!problems.length) return;

  const msg = problems.map((p) => `  - ${p}`).join('\n');
  if (isProd) {
    throw new Error(`Refusing to start with insecure/missing secrets:\n${msg}`);
  }
  console.warn(`\n⚠️  Secret/config warnings (ok in development):\n${msg}\n`);
}
