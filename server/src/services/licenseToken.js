import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SignJWT, importPKCS8, importSPKI, jwtVerify } from 'jose';
import { v4 as uuidv4 } from 'uuid';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KEYS_DIR = path.join(__dirname, '../../keys');

let privateKey = null;
let publicKeyPem = null;

async function loadPrivateKey() {
  if (privateKey) return privateKey;
  const pem = fs.readFileSync(path.join(KEYS_DIR, 'private.pem'), 'utf8');
  privateKey = await importPKCS8(pem, 'RS256');
  return privateKey;
}

export function getPublicKeyPem() {
  if (!publicKeyPem) {
    publicKeyPem = fs.readFileSync(path.join(KEYS_DIR, 'public.pem'), 'utf8');
  }
  return publicKeyPem;
}

/**
 * Issue a signed license JWT for offline verification in Payilo POS.
 */
export async function signLicenseToken({
  licenseId,
  accountId,
  accountName,
  deviceId,
  expiresAt,
  graceDays = 7,
  planName = 'monthly',
}) {
  const key = await loadPrivateKey();
  const jti = uuidv4();
  const exp = Math.floor(new Date(expiresAt).getTime() / 1000);

  const token = await new SignJWT({
    typ: 'payilo-license',
    licenseId,
    accountId,
    accountName,
    deviceId,
    planName,
    graceDays,
  })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt()
    .setExpirationTime(exp)
    .setJti(jti)
    .setIssuer('payilo-license-platform')
    .setAudience('payilo-pos')
    .sign(key);

  return { token, jti, exp };
}

export async function verifyLicenseToken(token) {
  const pem = getPublicKeyPem();
  const key = await importSPKI(pem, 'RS256');
  const { payload } = await jwtVerify(token, key, {
    issuer: 'payilo-license-platform',
    audience: 'payilo-pos',
  });
  return payload;
}
