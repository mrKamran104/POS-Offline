/** Fired when desktop license becomes usable after activate/validate. */
export const LICENSE_UNLOCKED_EVENT = 'pos-license-unlocked';

export function notifyLicenseUnlocked() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(LICENSE_UNLOCKED_EVENT));
}
