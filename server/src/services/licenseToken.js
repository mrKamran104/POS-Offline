import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SignJWT, importPKCS8, importSPKI, jwtVerify } from 'jose';
import { v4 as uuidv4 } from 'uuid';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KEYS_DIR = path.join(__dirname, '../../keys');

let privateKey = null;
let publicKeyPem = null;

function readPem(envName, fileName) {
  const fromEnv = process.env[envName];
  if (fromEnv) return fromEnv.replace(/\\n/g, '\n');
  const filePath = path.join(KEYS_DIR, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Missing ${fileName}. Run npm run keys:generate locally, or set ${envName} in production.`
    );
  }
  return fs.readFileSync(filePath, 'utf8');
}

async function loadPrivateKey() {
  if (privateKey) return privateKey;
  const pem = readPem('RSA_PRIVATE_KEY', 'private.pem');
  privateKey = await importPKCS8(pem, 'RS256');
  return privateKey;
}

export function getPublicKeyPem() {
  if (!publicKeyPem) {
    publicKeyPem = readPem('RSA_PUBLIC_KEY', 'public.pem');
  }
  return publicKeyPem;
}

/**
 * Issue a signed license JWT for offline POS operation until nextValidationAt.
 */
export async function signLicenseToken({
  licenseId,
  licenseKey,
  deviceId,
  fingerprintHash,
  maxDevices,
  planName,
  nextValidationAt,
  tokenEpoch = 1,
  issuedAtEpoch,
}) {
  const key = await loadPrivateKey();
  const jti = uuidv4();
  const exp = Math.floor(new Date(nextValidationAt).getTime() / 1000);
  const iat = issuedAtEpoch ?? Math.floor(Date.now() / 1000);

  const token = await new SignJWT({
    typ: 'payilo-license-v2',
    licenseId,
    licenseKey,
    deviceId,
    fingerprintHash,
    maxDevices,
    maxTills: maxDevices,
    planName,
    tokenEpoch: Number(tokenEpoch) || 1,
    nextValidationAt: new Date(nextValidationAt).toISOString(),
  })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .setJti(jti)
    .setIssuer('payilo-license-platform')
    .setAudience('payilo-pos')
    .sign(key);

  return { token, jti, exp, iat };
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
