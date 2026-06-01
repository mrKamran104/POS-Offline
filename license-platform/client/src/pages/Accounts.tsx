import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, Account } from '@/lib/api';

export default function Accounts() {
  const [list, setList] = useState<Account[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', contactEmail: '', contactPhone: '', maxDevices: 1, notes: '' });
  const [error, setError] = useState('');

  const load = () => api.accounts().then(setList);

  useEffect(() => { load(); }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.createAccount(form);
      setShowForm(false);
      setForm({ name: '', contactEmail: '', contactPhone: '', maxDevices: 1, notes: '' });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };

  const toggleStatus = async (a: Account) => {
    await api.updateAccount(a.id, { status: a.status === 'active' ? 'suspended' : 'active' });
    load();
  };

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Accounts</h1>
        <button type="button" className="btn-primary gap-2" onClick={() => setShowForm(!showForm)}>
          <Plus className="h-4 w-4" />
          New account
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="card mb-6 space-y-4">
          <h2 className="font-semibold">Create account</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Business name *</label>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </div>
            <div>
              <label className="label">Max devices</label>
              <input type="number" min={1} className="input" value={form.maxDevices} onChange={(e) => setForm({ ...form, maxDevices: +e.target.value })} />
            </div>
            <div>
              <label className="label">Contact email</label>
              <input type="email" className="input" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
            </div>
            <div>
              <label className="label">Contact phone</label>
              <input className="input" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Notes</label>
            <textarea className="input" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" className="btn-primary">Create</button>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-slate-500">
              <th className="pb-2 pr-4">Name</th>
              <th className="pb-2 pr-4">Contact</th>
              <th className="pb-2 pr-4">Devices</th>
              <th className="pb-2 pr-4">Licenses</th>
              <th className="pb-2 pr-4">Status</th>
              <th className="pb-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id} className="border-b border-slate-100">
                <td className="py-3 pr-4 font-medium">{a.name}</td>
                <td className="py-3 pr-4 text-slate-600">{a.contactEmail || '—'}</td>
                <td className="py-3 pr-4">{a.deviceCount ?? 0} / {a.maxDevices}</td>
                <td className="py-3 pr-4">{a.activeLicenses ?? 0}</td>
                <td className="py-3 pr-4">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${a.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                    {a.status}
                  </span>
                </td>
                <td className="py-3">
                  <button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => toggleStatus(a)}>
                    {a.status === 'active' ? 'Suspend' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
