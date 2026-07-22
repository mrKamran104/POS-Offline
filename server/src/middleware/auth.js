import { SignJWT, jwtVerify } from 'jose';
import { timingSafeEqual } from 'crypto';
import { query } from '../db/pool.js';

const secret = () => {
  const s = process.env.ADMIN_JWT_SECRET;
  if (!s || s.length < 32) {
    throw new Error('ADMIN_JWT_SECRET must be at least 32 characters');
  }
  return new TextEncoder().encode(s);
};

export async function signAdminToken(admin) {
  const tokenVersion = Number(admin.token_version ?? admin.tokenVersion ?? 0);
  return new SignJWT({
    sub: admin.id,
    email: admin.email,
    tv: tokenVersion,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('12h')
    .setIssuedAt()
    .sign(secret());
}

export async function requireAdmin(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const token = header.slice(7);
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const result = await query(
      'SELECT id, email, COALESCE(token_version, 0)::int AS token_version FROM admin_users WHERE id = $1',
      [payload.sub]
    );
    if (!result.rows.length) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const admin = result.rows[0];
    if (Number(payload.tv ?? 0) !== Number(admin.token_version)) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    req.admin = { id: admin.id, email: admin.email };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' });
  }
}

function safeEqualString(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function requirePosKey(req, res, next) {
  // Header only - do not accept apiKey from body (avoids accidental logging)
  const key = req.headers['x-pos-api-key'];
  const keys = String(process.env.POS_REGISTRATION_KEY || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!key || !keys.some((k) => safeEqualString(k, key))) {
    return res.status(403).json({ error: 'Invalid POS registration key' });
  }
  next();
}
