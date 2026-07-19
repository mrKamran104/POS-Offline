import { useEffect, useState } from 'react';
import { Plus, Copy, Check, Eye, Key, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, License } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { LicenseStatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Alert } from '@/components/ui/Alert';

const PLANS = [
  { id: 'starter', label: 'Starter (1 device, 14d)', maxDevices: 1, validationPeriodDays: 14 },
  { id: 'standard', label: 'Standard (2 devices, 30d)', maxDevices: 2, validationPeriodDays: 30 },
  { id: 'professional', label: 'Professional (5 devices, 30d)', maxDevices: 5, validationPeriodDays: 30 },
  { id: 'enterprise', label: 'Enterprise (10 devices, 30d)', maxDevices: 10, validationPeriodDays: 30 },
];

export default function Licenses() {
  const [licenses, setLicenses] = useState<License[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    planName: 'standard',
    maxDevices: 2,
    validationPeriodDays: 30,
    notes: '',
  });

  const load = () => {
    setLoadError('');
    return api
      .licenses()
      .then(setLicenses)
      .catch((err) => {
        setLicenses([]);
        setLoadError(err instanceof Error ? err.message : 'Failed to load licenses');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { void load(); }, []);

  const handlePlanChange = (planName: string) => {
    const plan = PLANS.find((p) => p.id === planName);
    setForm((f) => ({
      ...f,
      planName,
      maxDevices: plan?.maxDevices ?? f.maxDevices,
      validationPeriodDays: plan?.validationPeriodDays ?? f.validationPeriodDays,
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.createLicense(form);
      setShowForm(false);
      setForm({
        customerName: '',
        customerEmail: '',
        customerPhone: '',
        planName: 'standard',
        maxDevices: 2,
        validationPeriodDays: 30,
        notes: '',
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create license');
    }
  };

  const copyKey = (key: string) => {
    navigator.clipboard.writeText(key);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  return (
    <div>
      <PageHeader
        title="Licenses"
        subtitle="Create and manage commercial license keys"
        action={
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            onClick={() => setShowForm(!showForm)}
          >
            {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showForm ? 'Cancel' : 'Create license'}
          </button>
        }
      />

      {loadError && (
        <div className="mb-4">
          <Alert type="error">{loadError}</Alert>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card mb-8 animate-slide-up space-y-5 shadow-glow">
          <div>
            <h2 className="card-title">New commercial license</h2>
            <p className="mt-1 text-sm text-slate-500">
              Customer enters this key in Payilo POS on each device (up to the device limit).
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Customer name *</label>
              <input
                className="input"
                placeholder="Shop name or business"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="label">Plan</label>
              <select className="select" value={form.planName} onChange={(e) => handlePlanChange(e.target.value)}>
                {PLANS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Max devices</label>
              <input
                type="number"
                min={1}
                className="input"
                value={form.maxDevices}
                onChange={(e) => setForm({ ...form, maxDevices: +e.target.value })}
              />
            </div>
            <div>
              <label className="label">Validation period (days)</label>
              <input
                type="number"
                min={7}
                max={30}
                className="input"
                value={form.validationPeriodDays}
                onChange={(e) => setForm({ ...form, validationPeriodDays: +e.target.value })}
              />
              <p className="mt-1 text-xs text-slate-400">
                Short window (7-30 days) so block/revoke applies sooner. Starter default 14d.
              </p>
            </div>
            <div>
              <label className="label">Email</label>
              <input
                type="email"
                className="input"
                placeholder="customer@example.com"
                value={form.customerEmail}
                onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Phone</label>
              <input
                className="input"
                placeholder="+92 300 0000000"
                value={form.customerPhone}
                onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Notes</label>
              <textarea
                className="input min-h-[80px] resize-y"
                rows={2}
                placeholder="Internal notes..."
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>

          {error && <Alert type="error">{error}</Alert>}

          <button type="submit" className="btn-primary">
            <Key className="h-4 w-4" />
            Generate license key
          </button>
        </form>
      )}

      <div className="card">
        {loading ? (
          <div className="space-y-3 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : !licenses.length ? (
          <EmptyState
            icon={Key}
            title="No licenses yet"
            description="Create your first license key to get started."
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="table-wrap hidden lg:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>License key</th>
                    <th>Customer</th>
                    <th>Plan</th>
                    <th>Devices</th>
                    <th>Valid until</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {licenses.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-slate-800">{l.licenseKey}</span>
                          <button
                            type="button"
                            onClick={() => copyKey(l.licenseKey)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600"
                            aria-label="Copy key"
                          >
                            {copiedKey === l.licenseKey ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="font-medium text-slate-900">{l.customerName}</td>
                      <td className="capitalize">{l.planName}</td>
                      <td>
                        <span className="font-medium">{l.activeDeviceCount ?? 0}</span>
                        <span className="text-slate-400"> / {l.maxDevices}</span>
                      </td>
                      <td>{new Date(l.currentValidationUntil).toLocaleDateString()}</td>
                      <td><LicenseStatusBadge license={l} /></td>
                      <td>
                        <Link to={`/licenses/${l.id}`} className="btn-ghost btn-sm">
                          <Eye className="h-3.5 w-3.5" />
                          Manage
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile / tablet cards */}
            <div className="space-y-3 lg:hidden">
              {licenses.map((l) => (
                <div key={l.id} className="mobile-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900">{l.customerName}</p>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="truncate font-mono text-xs text-brand-600">{l.licenseKey}</span>
                        <button
                          type="button"
                          onClick={() => copyKey(l.licenseKey)}
                          className="shrink-0 text-slate-400 hover:text-brand-600"
                        >
                          {copiedKey === l.licenseKey ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <LicenseStatusBadge license={l} />
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-slate-400">Plan</p>
                      <p className="capitalize font-medium text-slate-700">{l.planName}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-400">Devices</p>
                      <p className="font-medium text-slate-700">
                        {l.activeDeviceCount ?? 0} / {l.maxDevices}
                      </p>
                    </div>
                    <div className="col-span-2">
                      <p className="text-xs text-slate-400">Valid until</p>
                      <p className="font-medium text-slate-700">
                        {new Date(l.currentValidationUntil).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <Link
                    to={`/licenses/${l.id}`}
                    className="btn-secondary btn-sm mt-4 w-full"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Manage license
                  </Link>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
