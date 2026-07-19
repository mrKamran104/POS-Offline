import { SignJWT, jwtVerify } from 'jose';

const secret = () => {
  const s = process.env.ADMIN_JWT_SECRET;
  if (!s || s.length < 32) {
    throw new Error('ADMIN_JWT_SECRET must be at least 32 characters');
  }
  return new TextEncoder().encode(s);
};

export async function signAdminToken(admin) {
  return new SignJWT({ sub: admin.id, email: admin.email })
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
    req.admin = { id: payload.sub, email: payload.email };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' });
  }
}

export function requirePosKey(req, res, next) {
  // Header only - do not accept apiKey from body (avoids accidental logging)
  const key = req.headers['x-pos-api-key'];
  const keys = String(process.env.POS_REGISTRATION_KEY || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!key || !keys.includes(key)) {
    return res.status(403).json({ error: 'Invalid POS registration key' });
  }
  next();
}

