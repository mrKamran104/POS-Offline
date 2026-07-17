import { useEffect, useState } from 'react';
import { Plus, Copy, Check, Eye } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, License } from '@/lib/api';

const PLANS = [
  { id: 'starter', label: 'Starter (1 device)', maxDevices: 1 },
  { id: 'standard', label: 'Standard (2 devices)', maxDevices: 2 },
  { id: 'professional', label: 'Professional (5 devices)', maxDevices: 5 },
  { id: 'enterprise', label: 'Enterprise (custom)', maxDevices: 10 },
];

export default function Licenses() {
  const [licenses, setLicenses] = useState<License[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    planName: 'standard',
    maxDevices: 2,
    validationPeriodDays: 30,
    notes: '',
  });

  const load = () => api.licenses().then(setLicenses);
  useEffect(() => { load(); }, []);

  const handlePlanChange = (planName: string) => {
    const plan = PLANS.find((p) => p.id === planName);
    setForm((f) => ({
      ...f,
      planName,
      maxDevices: plan?.maxDevices ?? f.maxDevices,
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

  const statusBadge = (l: License) => {
    if (l.status === 'blocked') return 'bg-red-100 text-red-700';
    if (l.status === 'pending') return 'bg-slate-100 text-slate-700';
    if (new Date(l.currentValidationUntil) < new Date()) return 'bg-amber-100 text-amber-700';
    return 'bg-emerald-100 text-emerald-700';
  };

  const statusLabel = (l: License) => {
    if (l.status === 'blocked') return 'Blocked';
    if (l.status === 'pending') return 'Pending activation';
    if (new Date(l.currentValidationUntil) < new Date()) return 'Validation expired';
    return 'Active';
  };

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Licenses</h1>
        <button type="button" className="btn-primary gap-2" onClick={() => setShowForm(!showForm)}>
          <Plus className="h-4 w-4" />
          Create license
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="card mb-8 space-y-4">
          <h2 className="font-semibold">New commercial license</h2>
          <p className="text-sm text-slate-500">
            Creates a license key for the customer. They enter this key in Payilo POS on each device (up to the device limit).
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Customer name *</label>
              <input className="input" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} required />
            </div>
            <div>
              <label className="label">Plan</label>
              <select className="input" value={form.planName} onChange={(e) => handlePlanChange(e.target.value)}>
                {PLANS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Max devices</label>
              <input type="number" min={1} className="input" value={form.maxDevices} onChange={(e) => setForm({ ...form, maxDevices: +e.target.value })} />
            </div>
            <div>
              <label className="label">Validation period (days)</label>
              <input type="number" min={1} className="input" value={form.validationPeriodDays} onChange={(e) => setForm({ ...form, validationPeriodDays: +e.target.value })} />
            </div>
            <div>
              <label className="label">Email</label>
              <input type="email" className="input" value={form.customerEmail} onChange={(e) => setForm({ ...form, customerEmail: e.target.value })} />
            </div>
            <div>
              <label className="label">Phone</label>
              <input className="input" value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Notes</label>
            <textarea className="input" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button type="submit" className="btn-primary">Generate license key</button>
        </form>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-slate-500">
              <th className="pb-2 pr-4">License key</th>
              <th className="pb-2 pr-4">Customer</th>
              <th className="pb-2 pr-4">Plan</th>
              <th className="pb-2 pr-4">Devices</th>
              <th className="pb-2 pr-4">Valid until</th>
              <th className="pb-2 pr-4">Status</th>
              <th className="pb-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {licenses.map((l) => (
              <tr key={l.id} className="border-b border-slate-100">
                <td className="py-3 pr-4">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs">{l.licenseKey}</span>
                    <button type="button" onClick={() => copyKey(l.licenseKey)} className="text-slate-400 hover:text-brand-600">
                      {copiedKey === l.licenseKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </td>
                <td className="py-3 pr-4">{l.customerName}</td>
                <td className="py-3 pr-4 capitalize">{l.planName}</td>
                <td className="py-3 pr-4">{l.activeDeviceCount ?? 0} / {l.maxDevices}</td>
                <td className="py-3 pr-4">{new Date(l.currentValidationUntil).toLocaleDateString()}</td>
                <td className="py-3 pr-4">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${statusBadge(l)}`}>{statusLabel(l)}</span>
                </td>
                <td className="py-3">
                  <Link to={`/licenses/${l.id}`} className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline">
                    <Eye className="h-3.5 w-3.5" />
                    Manage
                  </Link>
                </td>
              </tr>
            ))}
            {!licenses.length && (
              <tr><td colSpan={7} className="py-8 text-center text-slate-500">No licenses yet</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
