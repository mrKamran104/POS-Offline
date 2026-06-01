import { useEffect, useState } from 'react';
import { api, Account, Device } from '@/lib/api';

export default function Devices() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [filter, setFilter] = useState('');

  const load = () => {
    api.devices(filter ? { status: filter } : undefined).then(setDevices);
    api.accounts().then(setAccounts);
  };

  useEffect(() => { load(); }, [filter]);

  const assignAccount = async (device: Device, accountId: string) => {
    await api.updateDevice(device.id, { accountId, status: 'active' });
    load();
  };

  const blockDevice = async (device: Device) => {
    await api.updateDevice(device.id, { status: device.status === 'blocked' ? 'pending' : 'blocked' });
    load();
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Devices</h1>
        <select className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="active">Active</option>
          <option value="blocked">Blocked</option>
        </select>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-slate-500">
              <th className="pb-2 pr-4">Shop</th>
              <th className="pb-2 pr-4">Device ID</th>
              <th className="pb-2 pr-4">Platform</th>
              <th className="pb-2 pr-4">Account</th>
              <th className="pb-2 pr-4">Status</th>
              <th className="pb-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.id} className="border-b border-slate-100">
                <td className="py-3 pr-4">{d.shopName || '—'}</td>
                <td className="py-3 pr-4 font-mono text-xs" title={d.deviceId}>{d.deviceId.slice(0, 24)}…</td>
                <td className="py-3 pr-4 text-slate-600">{d.platform || '—'}</td>
                <td className="py-3 pr-4">
                  <select
                    className="input max-w-[180px] py-1 text-xs"
                    value={d.accountId || ''}
                    onChange={(e) => e.target.value && assignAccount(d, e.target.value)}
                  >
                    <option value="">Assign account…</option>
                    {accounts.filter((a) => a.status === 'active').map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </td>
                <td className="py-3 pr-4">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${
                    d.status === 'active' ? 'bg-emerald-100 text-emerald-700' :
                    d.status === 'blocked' ? 'bg-red-100 text-red-700' :
                    'bg-amber-100 text-amber-700'
                  }`}>{d.status}</span>
                </td>
                <td className="py-3">
                  <button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => blockDevice(d)}>
                    {d.status === 'blocked' ? 'Unblock' : 'Block'}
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
