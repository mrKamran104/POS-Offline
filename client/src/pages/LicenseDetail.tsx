import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Copy,
  Check,
  ShieldBan,
  ShieldCheck,
  RefreshCw,
  Monitor,
  History,
} from 'lucide-react';
import { api, License, LicenseDevice } from '@/lib/api';
import { LoadingState } from '@/components/ui/LoadingState';
import { Alert } from '@/components/ui/Alert';
import { ResultBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';

export default function LicenseDetail() {
  const { id } = useParams<{ id: string }>();
  const [license, setLicense] = useState<License | null>(null);
  const [devices, setDevices] = useState<LicenseDevice[]>([]);
  const [events, setEvents] = useState<Record<string, unknown>[]>([]);
  const [validations, setValidations] = useState<Record<string, unknown>[]>([]);
  const [renewDays, setRenewDays] = useState(30);
  const [maxDevices, setMaxDevices] = useState(1);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const load = () => {
    if (!id) return;
    setLoading(true);
    setError('');
    api
      .getLicense(id)
      .then((data) => {
        setLicense(data.license);
        setDevices(data.devices);
        setEvents(data.events);
        setValidations(data.validationHistory);
        setMaxDevices(data.license.maxDevices);
        setRenewDays(Math.min(30, Math.max(7, data.license.validationPeriodDays || 30)));
      })
      .catch((err) => {
        setLicense(null);
        setError(err instanceof Error ? err.message : 'Failed to load license');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [id]);

  const copyKey = () => {
    if (!license) return;
    navigator.clipboard.writeText(license.licenseKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRenew = async () => {
    if (!id) return;
    setError('');
    setMessage('');
    setActionLoading(true);
    try {
      const res = await api.renewLicense(id, { days: renewDays });
      setMessage(res.message);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Renewal failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleBlock = async () => {
    if (!id || !confirm('Block this license? All devices will fail on next validation.')) return;
    await api.blockLicense(id, 'Blocked by admin');
    load();
  };

  const handleUnblock = async () => {
    if (!id) return;
    await api.unblockLicense(id);
    load();
  };

  const handleIncreaseLimit = async () => {
    if (!id) return;
    setActionLoading(true);
    try {
      await api.updateLicense(id, { maxDevices });
      setMessage('Device limit updated');
      load();
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeactivate = async (deviceId: string) => {
    if (!id || !confirm('Deactivate this device? Customer can activate another machine.')) return;
    await api.deactivateDevice(id, deviceId, 'Deactivated by admin');
    load();
  };

  const handleTransfer = async (deviceId: string) => {
    if (!id || !confirm('Free this device slot for transfer to a new computer?')) return;
    await api.transferDevice(id, deviceId, 'Admin-initiated transfer');
    setMessage('Device slot freed. Customer can activate on new PC with same license key.');
    load();
  };

  if (loading) return <LoadingState label="Loading license..." />;
  if (!license) {
    return (
      <div className="card text-center space-y-3">
        <p className="text-red-600">{error || 'License not found'}</p>
        <Link to="/licenses" className="btn-secondary inline-flex">
          Back to licenses
        </Link>
      </div>
    );
  }

  const activeDevices = devices.filter((d) => d.status === 'active');

  return (
    <div>
      <Link
        to="/licenses"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition-colors hover:text-brand-600"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to licenses
      </Link>

      {/* Hero header */}
      <div className="card mb-6 bg-gradient-to-br from-white to-brand-50/30 shadow-glow">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {license.customerName}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <code className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-sm text-brand-700">
                {license.licenseKey}
              </code>
              <button
                type="button"
                onClick={copyKey}
                className="rounded-lg p-2 text-slate-400 hover:bg-white hover:text-brand-600"
                aria-label="Copy license key"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-500 capitalize">
              {license.planName} plan | {activeDevices.length}/{license.maxDevices} devices active
            </p>
          </div>

          <div className="flex shrink-0 gap-2">
            {license.status === 'blocked' ? (
              <button type="button" className="btn-primary" onClick={handleUnblock}>
                <ShieldCheck className="h-4 w-4" />
                Unblock
              </button>
            ) : (
              <button type="button" className="btn-danger" onClick={handleBlock}>
                <ShieldBan className="h-4 w-4" />
                Block
              </button>
            )}
          </div>
        </div>
      </div>

      {message && <div className="mb-4"><Alert type="success">{message}</Alert></div>}
      {error && <div className="mb-4"><Alert type="error">{error}</Alert></div>}

      {/* Action cards */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        <div className="card space-y-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <RefreshCw className="h-4 w-4" />
            </div>
            <h2 className="font-semibold text-slate-900">Manual renewal</h2>
          </div>
          <p className="text-sm text-slate-500">
            After payment verification, extend the validation period. Devices receive a new token on next online check.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="label">Extend by (days)</label>
              <input
                type="number"
                min={7}
                max={30}
                className="input"
                value={renewDays}
                onChange={(e) => setRenewDays(+e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn-primary w-full sm:w-auto"
              onClick={handleRenew}
              disabled={actionLoading}
            >
              Approve renewal
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Valid until: {new Date(license.currentValidationUntil).toLocaleString()}. Renewals are
            capped at 7-30 days so offline revoke windows stay short.
          </p>
        </div>

        <div className="card space-y-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <Monitor className="h-4 w-4" />
            </div>
            <h2 className="font-semibold text-slate-900">Device limit</h2>
          </div>
          <p className="text-sm text-slate-500">
            Increase the number of devices that can use this license key simultaneously.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="label">Max devices</label>
              <input
                type="number"
                min={1}
                className="input"
                value={maxDevices}
                onChange={(e) => setMaxDevices(+e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn-secondary w-full sm:w-auto"
              onClick={handleIncreaseLimit}
              disabled={actionLoading}
            >
              Update limit
            </button>
          </div>
        </div>
      </div>

      {/* Active devices */}
      <div className="card mb-8">
        <div className="card-header">
          <h2 className="card-title">Active devices</h2>
          <span className="badge-brand">{activeDevices.length} active</span>
        </div>

        {!activeDevices.length ? (
          <EmptyState
            icon={Monitor}
            title="No active devices"
            description="Customer hasn't activated any device yet."
          />
        ) : (
          <>
            <div className="table-wrap hidden md:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Device ID</th>
                    <th>Hostname</th>
                    <th>Last validated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDevices.map((d) => (
                    <tr key={d.id}>
                      <td className="font-medium">{d.deviceLabel || '-'}</td>
                      <td>
                        <span className="font-mono text-xs">{d.deviceId.slice(0, 24)}...</span>
                      </td>
                      <td>{d.hostname || '-'}</td>
                      <td className="text-slate-500">
                        {d.lastValidatedAt ? new Date(d.lastValidatedAt).toLocaleString() : '-'}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => handleTransfer(d.deviceId)}
                          >
                            Transfer
                          </button>
                          <button
                            type="button"
                            className="btn-danger btn-sm"
                            onClick={() => handleDeactivate(d.deviceId)}
                          >
                            Deactivate
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 md:hidden">
              {activeDevices.map((d) => (
                <div key={d.id} className="mobile-card">
                  <p className="font-semibold text-slate-900">{d.deviceLabel || 'Unlabeled'}</p>
                  <p className="mt-1 truncate font-mono text-xs text-slate-500">{d.deviceId}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-slate-400">Hostname</p>
                      <p>{d.hostname || '-'}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-400">Last validated</p>
                      <p>{d.lastValidatedAt ? new Date(d.lastValidatedAt).toLocaleDateString() : '-'}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      className="btn-secondary btn-sm flex-1"
                      onClick={() => handleTransfer(d.deviceId)}
                    >
                      Transfer
                    </button>
                    <button
                      type="button"
                      className="btn-danger btn-sm flex-1"
                      onClick={() => handleDeactivate(d.deviceId)}
                    >
                      Deactivate
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* History */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="card-header">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-400" />
              <h2 className="card-title">Events</h2>
            </div>
          </div>
          {!events.length ? (
            <p className="py-6 text-center text-sm text-slate-500">No events yet</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {events.slice(0, 15).map((e) => (
                <li key={String(e.id)} className="flex items-center justify-between py-3 text-sm">
                  <span className="capitalize font-medium text-slate-800">
                    {String(e.event_type).replace(/_/g, ' ')}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">
                    {new Date(String(e.created_at)).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-slate-400" />
              <h2 className="card-title">Validation history</h2>
            </div>
          </div>
          {!validations.length ? (
            <p className="py-6 text-center text-sm text-slate-500">No validations yet</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {validations.slice(0, 15).map((v) => (
                <li key={String(v.id)} className="flex items-center justify-between gap-2 py-3 text-sm">
                  <div className="flex items-center gap-2 min-w-0">
                    <ResultBadge result={String(v.result)} />
                    <span className="truncate font-mono text-xs text-slate-500">
                      {String(v.device_id).slice(0, 12)}...
                    </span>
                  </div>
                  <span className="shrink-0 text-xs text-slate-400">
                    {new Date(String(v.validated_at)).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
