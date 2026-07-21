import fs from 'fs';
import path from 'path';

/** Keep in sync with src/lib/logoAsset.ts */
export const LOGO_MAX_BYTES = 512 * 1024;
export const UPLOADED_LOGO_URL = '/api/settings/about/logo';

const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export function getLogoDir(dataDir) {
  return path.join(dataDir, 'logos');
}

export function ensureLogoDir(dataDir) {
  const dir = getLogoDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function logoBasename() {
  return 'shop-logo';
}

export function findLogoFile(dataDir) {
  const dir = getLogoDir(dataDir);
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir);
  const hit = entries.find((name) => name.startsWith(`${logoBasename()}.`));
  return hit ? path.join(dir, hit) : null;
}

export function readLogoFile(dataDir) {
  const filePath = findLogoFile(dataDir);
  if (!filePath) return null;
  const buffer = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
            ? 'image/gif'
            : 'application/octet-stream';
  return { filePath, buffer, mime };
}

export function deleteLogoFile(dataDir) {
  const filePath = findLogoFile(dataDir);
  if (filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

function sniffMime(buffer) {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 12 &&
    buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
    buffer.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    buffer.length >= 6 &&
    (buffer.slice(0, 6).toString('ascii') === 'GIF87a' || buffer.slice(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'image/gif';
  }
  return null;
}

/**
 * @param {string} dataDir
 * @param {Buffer} buffer
 * @param {string} [declaredMime]
 */
export function saveLogoFile(dataDir, buffer, declaredMime) {
  if (!buffer || buffer.length === 0) {
    throw new Error('Logo file is empty');
  }
  if (buffer.length > LOGO_MAX_BYTES) {
    throw new Error(`Logo must be ${Math.round(LOGO_MAX_BYTES / 1024)} KB or smaller`);
  }

  const sniffed = sniffMime(buffer);
  const mime = sniffed || (declaredMime && ALLOWED_MIMES.has(declaredMime) ? declaredMime : null);
  if (!mime || !ALLOWED_MIMES.has(mime)) {
    throw new Error('Logo must be PNG, JPG, WEBP, or GIF');
  }
  if (sniffed && declaredMime && sniffed !== declaredMime) {
    throw new Error('Logo file type does not match its contents');
  }

  ensureLogoDir(dataDir);
  deleteLogoFile(dataDir);
  const ext = EXT_BY_MIME[mime] || '.png';
  const filePath = path.join(getLogoDir(dataDir), `${logoBasename()}${ext}`);
  fs.writeFileSync(filePath, buffer);
  return { filePath, mime };
}

export function parseLogoUploadBody(body) {
  if (!body || typeof body !== 'object') {
    throw new Error('Invalid upload payload');
  }

  let buffer;
  let mime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

  if (typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:')) {
    const match = /^data:([^;]+);base64,(.+)$/i.exec(body.dataUrl.trim());
    if (!match) throw new Error('Invalid logo data URL');
    mime = match[1].toLowerCase();
    buffer = Buffer.from(match[2], 'base64');
  } else if (typeof body.imageBase64 === 'string') {
    buffer = Buffer.from(body.imageBase64.replace(/\s/g, ''), 'base64');
  } else {
    throw new Error('Logo upload requires dataUrl or imageBase64');
  }

  return { buffer, mime };
}
