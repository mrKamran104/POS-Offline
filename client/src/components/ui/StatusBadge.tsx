import { License } from '@/lib/api';

export function LicenseStatusBadge({ license }: { license: License }) {
  if (license.status === 'blocked') {
    return <span className="badge-danger">Blocked</span>;
  }
  if (license.status === 'pending') {
    return <span className="badge-neutral">Pending</span>;
  }
  if (new Date(license.currentValidationUntil) < new Date()) {
    return <span className="badge-warning">Expired</span>;
  }
  return <span className="badge-success">Active</span>;
}

export function DeviceStatusBadge({ status }: { status: string }) {
  if (status === 'active') return <span className="badge-success">Active</span>;
  return <span className="badge-neutral">{status}</span>;
}

export function ResultBadge({ result }: { result: string }) {
  if (result === 'success') return <span className="badge-success">Success</span>;
  if (result === 'rejected') return <span className="badge-danger">Rejected</span>;
  return <span className="badge-neutral capitalize">{result}</span>;
}
