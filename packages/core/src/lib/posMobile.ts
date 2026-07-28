import { getBuiltEdition } from '@/lib/shopType';

/** Mobile shop edition — IMEI handsets + compatible accessories. */
export function isMobilePos(shopType?: string): boolean {
  return (shopType || getBuiltEdition()) === 'mobile';
}

export function normalizeModelKeyClient(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_.]/g, '')
    .slice(0, 80);
}
