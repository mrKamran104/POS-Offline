/** True only in the Electron desktop app (not browser / Vercel web). */
export function isDesktopApp(): boolean {
  return Boolean(window.electronAPI?.isDesktop);
}
