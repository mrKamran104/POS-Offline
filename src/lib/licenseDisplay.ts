import type { LicenseStatus } from '@/types/electron';

export function formatLicenseDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatLicenseDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function getLicenseStatusLabel(status: LicenseStatus['status']): string {
  switch (status) {
    case 'valid':
      return 'Active';
    case 'validation_required':
      return 'Validation required';
    case 'clock_tamper':
      return 'Clock error';
    case 'grace':
      return 'Validation required';
    case 'pending':
      return 'Not started yet';
    case 'expired':
      return 'Expired';
    case 'invalid':
      return 'Invalid';
    case 'missing':
      return 'Not activated';
    case 'skipped':
      return 'Dev mode';
    default:
      return status;
  }
}

export function getLicenseStatusVariant(
  status: LicenseStatus['status']
): 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'valid':
      return 'default';
    case 'validation_required':
    case 'clock_tamper':
      return 'secondary';
    case 'pending':
      return 'outline';
    case 'grace':
    case 'expired':
    case 'invalid':
    case 'missing':
      return 'destructive';
    case 'skipped':
      return 'outline';
    default:
      return 'outline';
  }
}

/** User must contact developer (cannot self-serve online). */
export function needsDeveloperContact(status: LicenseStatus['status']): boolean {
  // Expired JWT / offline due maps to validation_required — user can Validate online.
  return status === 'invalid' || status === 'expired';
}

/** POS can fix by going online (validate endpoint). */
export function needsOnlineValidation(status: LicenseStatus['status']): boolean {
  return status === 'validation_required' || status === 'clock_tamper' || status === 'grace';
}

/** Warn before expiry (within 7 days); never used as a post-expiry grace. */
export function showValidationWarning(status: LicenseStatus): boolean {
  return status.status === 'valid' && Boolean(status.validationWarning);
}

/** Detail copy for the amber warning — always from the app, not stale Electron status.message. */
export function getValidationWarningDetail(status: LicenseStatus): string {
  const days = Math.max(0, status.daysRemaining ?? 0);
  if (days === 0) return 'Check-in due today. Go online if license is active. Renewal: contact developer.';
  if (days === 1) return 'Check-in in 1 day. Go online if license is active. Renewal: contact developer.';
  return `Check-in in ${days} days. Go online if license is active. Renewal: contact developer.`;
}

/** Detail copy when validation/check-in is required (app locked). */
export function getValidationRequiredDetail(status: LicenseStatus): string {
  if (status.status === 'clock_tamper') return 'Clock error — connect online to check in.';
  return 'Check-in overdue. Validate online if license is active, or contact developer.';
}

export function getRemainingLabel(status: LicenseStatus): string {
  if (status.status === 'valid') {
    const days = status.daysRemaining ?? 0;
    if (status.validationWarning) {
      if (days === 0) return 'Check-in today';
      return days === 1 ? '1 day left' : `${days} days left`;
    }
    if (days === 0) return 'Check-in today';
    return days === 1 ? '1 day to check-in' : `${days} days to check-in`;
  }
  if (needsOnlineValidation(status.status)) {
    return 'Check-in required';
  }
  if (status.status === 'missing') {
    return 'Enter your license key to activate';
  }
  if (status.status === 'pending' && status.startsAt) {
    return `Starts ${formatLicenseDate(status.startsAt)}`;
  }
  if (needsDeveloperContact(status.status)) {
    return 'Contact developer for help';
  }
  return status.message || '—';
}

export function getCustomerDisplayName(status: LicenseStatus): string | undefined {
  return status.customerName || status.accountName;
}

/**
 * Always mask the license key in the UI — never reveal the full value.
 * Format: PAYILO-*********-AB12 (brand prefix + stars + last 4 chars).
 * No in-app reveal — contact the license admin for the full key.
 */
export function maskLicenseKey(key?: string | null): string {
  const raw = String(key || '').trim().toUpperCase();
  if (!raw) return '—';
  // Already masked (e.g. after LicenseContext sanitize).
  if (/\*{3,}/.test(raw) || /•{3,}/.test(raw)) return raw;

  const compact = raw.replace(/\s+/g, '');
  const alnum = compact.replace(/[^A-Z0-9]/gi, '');
  if (alnum.length < 4) {
    return 'PAYILO-*********';
  }

  const parts = compact.split('-').filter(Boolean);
  const prefix = parts[0] && /^[A-Z]+$/i.test(parts[0]) ? parts[0] : alnum.slice(0, Math.min(6, alnum.length - 4)) || 'PAYILO';
  const suffix = alnum.slice(-4);
  return `${prefix}-*********-${suffix}`;
}

export function hasActiveLicenseDetails(status: LicenseStatus): boolean {
  return Boolean(
    status.licenseKey &&
      status.status !== 'missing' &&
      status.status !== 'skipped'
  );
}
