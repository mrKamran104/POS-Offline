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
    case 'grace':
      return 'Grace period';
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
    case 'grace':
      return 'secondary';
    case 'pending':
      return 'outline';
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

export function needsDeveloperContact(status: LicenseStatus['status']): boolean {
  return status === 'grace' || status === 'expired' || status === 'missing' || status === 'invalid' || status === 'pending';
}

export function getRemainingLabel(status: LicenseStatus): string {
  if (status.status === 'pending' && status.startsAt) {
    return `Starts ${formatLicenseDate(status.startsAt)}`;
  }
  if (status.status === 'grace') {
    const days = status.graceDaysRemaining ?? 0;
    return days === 1 ? '1 grace day left' : `${days} grace days left`;
  }
  if (status.status === 'valid') {
    const days = status.daysRemaining ?? 0;
    return days === 1 ? '1 day remaining' : `${days} days remaining`;
  }
  if (needsDeveloperContact(status.status)) {
    return 'Contact developer to renew';
  }
  return status.message || '—';
}
