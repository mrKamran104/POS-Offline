/** Fired when desktop license becomes usable after activate/validate. */
export const LICENSE_UNLOCKED_EVENT = 'pos-license-unlocked';
/** Fired when API returns 402 or license gate must lock the UI. */
export const LICENSE_REQUIRED_EVENT = 'pos-license-required';

export function notifyLicenseUnlocked() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(LICENSE_UNLOCKED_EVENT));
}

export function notifyLicenseRequired() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(LICENSE_REQUIRED_EVENT));
}
