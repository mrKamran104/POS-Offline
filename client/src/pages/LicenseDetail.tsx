import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Copy, Check } from 'lucide-react';
import { api, License, LicenseDevice } from '@/lib/api';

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

  const load = () => {
    if (!id) return;
    api
      .getLicense(id)
      .then((data) => {
        setLicense(data.license);
        setDevices(data.devices);
        setEvents(data.events);
        setValidations(data.validationHistory);
        setMaxDevices(data.license.maxDevices);
        setRenewDays(data.license.validationPeriodDays);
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
    try {
      const res = await api.renewLicense(id, { days: renewDays });
      setMessage(res.message);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Renewal failed');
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
    await api.updateLicense(id, { maxDevices });
    setMessage('Device limit updated');
    load();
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

  if (loading) return <p className="text-slate-500">Loading…</p>;
  if (!license) return <p className="text-red-600">License not found</p>;

  const activeDevices = devices.filter((d) => d.status === 'active');

  return (
    <div>
      <Link to="/licenses" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-600">
        <ArrowLeft className="h-4 w-4" />
        Back to licenses
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{license.customerName}</h1>
          <div className="mt-2 flex items-center gap-2">
            <span className="font-mono text-sm text-slate-600">{license.licenseKey}</span>
            <button type="button" onClick={copyKey} className="text-slate-400 hover:text-brand-600">
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
          <p className="mt-1 text-sm text-slate-500 capitalize">{license.planName} plan · {activeDevices.length}/{license.maxDevices} devices</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {license.status === 'blocked' ? (
            <button type="button" className="btn-secondary" onClick={handleUnblock}>Unblock</button>
          ) : (
            <button type="button" className="btn-secondary text-red-600" onClick={handleBlock}>Block license</button>
          )}
        </div>
      </div>

      {message && <p className="mb-4 text-sm text-emerald-600">{message}</p>}
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="mb-8 grid gap-6 lg:grid-cols-2">
        <div className="card space-y-4">
          <h2 className="font-semibold">Manual renewal</h2>
          <p className="text-sm text-slate-500">After payment verification, extend the validation period. Devices get new token on next online check.</p>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <label className="label">Extend by (days)</label>
              <input type="number" min={1} className="input" value={renewDays} onChange={(e) => setRenewDays(+e.target.value)} />
            </div>
            <button type="button" className="btn-primary" onClick={handleRenew}>Approve renewal</button>
          </div>
          <p className="text-xs text-slate-500">Current validation until: {new Date(license.currentValidationUntil).toLocaleString()}</p>
        </div>

        <div className="card space-y-4">
          <h2 className="font-semibold">Device limit</h2>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <label className="label">Max devices</label>
              <input type="number" min={1} className="input" value={maxDevices} onChange={(e) => setMaxDevices(+e.target.value)} />
            </div>
            <button type="button" className="btn-secondary" onClick={handleIncreaseLimit}>Update limit</button>
          </div>
        </div>
      </div>

      <div className="card mb-8 overflow-x-auto">
        <h2 className="mb-4 font-semibold">Active devices</h2>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-slate-500">
              <th className="pb-2 pr-4">Label</th>
              <th className="pb-2 pr-4">Device ID</th>
              <th className="pb-2 pr-4">Hostname</th>
              <th className="pb-2 pr-4">Last validated</th>
              <th className="pb-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {activeDevices.map((d) => (
              <tr key={d.id} className="border-b border-slate-100">
                <td className="py-3 pr-4">{d.deviceLabel || '—'}</td>
                <td className="py-3 pr-4 font-mono text-xs">{d.deviceId.slice(0, 24)}…</td>
                <td className="py-3 pr-4">{d.hostname || '—'}</td>
                <td className="py-3 pr-4">{d.lastValidatedAt ? new Date(d.lastValidatedAt).toLocaleString() : '—'}</td>
                <td className="py-3">
                  <div className="flex gap-3">
                    <button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => handleTransfer(d.deviceId)}>
                      Transfer
                    </button>
                    <button type="button" className="text-sm text-red-600 hover:underline" onClick={() => handleDeactivate(d.deviceId)}>
                      Deactivate
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!activeDevices.length && (
              <tr><td colSpan={5} className="py-6 text-center text-slate-500">No active devices</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card overflow-x-auto">
          <h2 className="mb-4 font-semibold">Activation & events</h2>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b text-slate-500">
                <th className="pb-2 pr-2">Event</th>
                <th className="pb-2">Time</th>
              </tr>
            </thead>
            <tbody>
              {events.slice(0, 20).map((e) => (
                <tr key={String(e.id)} className="border-b border-slate-100">
                  <td className="py-2 pr-2 capitalize">{String(e.event_type).replace(/_/g, ' ')}</td>
                  <td className="py-2">{new Date(String(e.created_at)).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card overflow-x-auto">
          <h2 className="mb-4 font-semibold">Validation history</h2>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b text-slate-500">
                <th className="pb-2 pr-2">Result</th>
                <th className="pb-2 pr-2">Device</th>
                <th className="pb-2">Time</th>
              </tr>
            </thead>
            <tbody>
              {validations.slice(0, 20).map((v) => (
                <tr key={String(v.id)} className="border-b border-slate-100">
                  <td className="py-2 pr-2 capitalize">{String(v.result)}</td>
                  <td className="py-2 pr-2 font-mono">{String(v.device_id).slice(0, 12)}…</td>
                  <td className="py-2">{new Date(String(v.validated_at)).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
