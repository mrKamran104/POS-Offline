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

export function getRemainingLabel(status: LicenseStatus): string {
  if (status.status === 'valid') {
    const days = status.daysRemaining ?? 0;
    if (status.validationWarning) {
      if (days === 0) return 'Validation due today — connect soon';
      return days === 1
        ? '1 day left — connect before lock'
        : `${days} days left — connect before lock`;
    }
    if (days === 0) return 'Validation due today';
    return days === 1
      ? '1 day until online validation'
      : `${days} days until online validation`;
  }
  if (needsOnlineValidation(status.status)) {
    return 'Connect to the internet to validate';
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

export function hasActiveLicenseDetails(status: LicenseStatus): boolean {
  return Boolean(
    status.licenseKey &&
      status.status !== 'missing' &&
      status.status !== 'skipped'
  );
}
