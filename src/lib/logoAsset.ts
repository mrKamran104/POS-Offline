import { api } from '@/lib/api';

/** Keep in sync with backend/logoStorage.js */
export const LOGO_MAX_BYTES = 512 * 1024;
export const UPLOADED_LOGO_URL = '/api/settings/about/logo';

const ACCEPTED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

let resolvedUploadCache: { dataUrl: string; at: number } | null = null;

export function isUploadedLogoRef(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return trimmed === UPLOADED_LOGO_URL || trimmed.startsWith(`${UPLOADED_LOGO_URL}?`);
}

export function invalidateUploadedLogoCache() {
  resolvedUploadCache = null;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read logo file'));
    reader.readAsDataURL(blob);
  });
}

/** Resolve stored logo ref to a src usable in print HTML and <img> tags. */
export async function resolveLogoUrl(logoUrl: string | null | undefined): Promise<string | null> {
  if (!logoUrl?.trim()) return null;
  const trimmed = logoUrl.trim();

  if (trimmed.startsWith('data:image/') || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (isUploadedLogoRef(trimmed)) {
    if (resolvedUploadCache && Date.now() - resolvedUploadCache.at < 60_000) {
      return resolvedUploadCache.dataUrl;
    }
    const blob = await api.fetchShopLogoBlob();
    const dataUrl = await blobToDataUrl(blob);
    resolvedUploadCache = { dataUrl, at: Date.now() };
    return dataUrl;
  }

  return trimmed;
}

export function validateLogoFile(file: File): string | null {
  if (!ACCEPTED_MIME.has(file.type)) {
    return 'Use PNG, JPG, WEBP, or GIF';
  }
  if (file.size > LOGO_MAX_BYTES) {
    return `Logo must be ${Math.round(LOGO_MAX_BYTES / 1024)} KB or smaller`;
  }
  return null;
}

export async function readLogoFileAsDataUrl(file: File): Promise<string> {
  const err = validateLogoFile(file);
  if (err) throw new Error(err);
  return blobToDataUrl(file);
}

export function logoUploadHint(): string {
  return `PNG or JPG, max ${Math.round(LOGO_MAX_BYTES / 1024)} KB`;
}
