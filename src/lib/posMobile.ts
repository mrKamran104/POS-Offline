/** Mobile shop edition removed — kept as a stable no-op so old call sites don't need surgery. */
export function isMobilePos(_shopType?: string): boolean {
  return false;
}

export function normalizeModelKeyClient(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_.]/g, '')
    .slice(0, 80);
}
