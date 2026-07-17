import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, LicenseDevice } from '@/lib/api';

export default function Devices() {
  const [devices, setDevices] = useState<LicenseDevice[]>([]);
  const [filter, setFilter] = useState('active');

  useEffect(() => {
    api.devices(filter ? { status: filter } : undefined).then(setDevices);
  }, [filter]);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">All devices</h1>
        <select className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="active">Active</option>
          <option value="deactivated">Deactivated</option>
          <option value="">All</option>
        </select>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-slate-500">
              <th className="pb-2 pr-4">Customer</th>
              <th className="pb-2 pr-4">License</th>
              <th className="pb-2 pr-4">Label</th>
              <th className="pb-2 pr-4">Device ID</th>
              <th className="pb-2 pr-4">Platform</th>
              <th className="pb-2 pr-4">Status</th>
              <th className="pb-2">Last seen</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.id} className="border-b border-slate-100">
                <td className="py-3 pr-4">{d.customerName || '—'}</td>
                <td className="py-3 pr-4">
                  <Link to={`/licenses/${d.licenseId}`} className="font-mono text-xs text-brand-600 hover:underline">
                    {d.licenseKey}
                  </Link>
                </td>
                <td className="py-3 pr-4">{d.deviceLabel || '—'}</td>
                <td className="py-3 pr-4 font-mono text-xs">{d.deviceId.slice(0, 20)}…</td>
                <td className="py-3 pr-4">{d.platform || '—'}</td>
                <td className="py-3 pr-4">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${
                    d.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                  }`}>{d.status}</span>
                </td>
                <td className="py-3">{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : '—'}</td>
              </tr>
            ))}
            {!devices.length && (
              <tr><td colSpan={7} className="py-8 text-center text-slate-500">No devices found</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
