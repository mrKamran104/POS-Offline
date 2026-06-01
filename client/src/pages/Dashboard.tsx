import { useEffect, useState } from 'react';
import { Building2, Monitor, Key, AlertTriangle } from 'lucide-react';
import { api, Device } from '@/lib/api';

export default function Dashboard() {
  const [stats, setStats] = useState({ accounts: 0, devices: 0, activeLicenses: 0, expiringSoon: 0 });
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.dashboard().then((d) => {
      setStats(d.stats);
      setDevices(d.recentDevices);
    }).finally(() => setLoading(false));
  }, []);

  const cards = [
    { label: 'Accounts', value: stats.accounts, icon: Building2, color: 'text-blue-600 bg-blue-50' },
    { label: 'Devices', value: stats.devices, icon: Monitor, color: 'text-violet-600 bg-violet-50' },
    { label: 'Active licenses', value: stats.activeLicenses, icon: Key, color: 'text-emerald-600 bg-emerald-50' },
    { label: 'Expiring in 7 days', value: stats.expiringSoon, icon: AlertTriangle, color: 'text-amber-600 bg-amber-50' },
  ];

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold">Dashboard</h1>
      {loading ? (
        <p className="text-slate-500">Loading…</p>
      ) : (
        <>
          <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map(({ label, value, icon: Icon, color }) => (
              <div key={label} className="card flex items-center gap-4">
                <div className={`rounded-lg p-3 ${color}`}>
                  <Icon className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{value}</p>
                  <p className="text-sm text-slate-500">{label}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="card">
            <h2 className="mb-4 font-semibold">Recent devices</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="pb-2 pr-4">Shop</th>
                    <th className="pb-2 pr-4">Device ID</th>
                    <th className="pb-2 pr-4">Status</th>
                    <th className="pb-2">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((d) => (
                    <tr key={d.id} className="border-b border-slate-100">
                      <td className="py-3 pr-4">{d.shopName || '—'}</td>
                      <td className="py-3 pr-4 font-mono text-xs">{d.deviceId.slice(0, 20)}…</td>
                      <td className="py-3 pr-4">
                        <span className={`rounded-full px-2 py-0.5 text-xs ${
                          d.status === 'active' ? 'bg-emerald-100 text-emerald-700' :
                          d.status === 'blocked' ? 'bg-red-100 text-red-700' :
                          'bg-amber-100 text-amber-700'
                        }`}>{d.status}</span>
                      </td>
                      <td className="py-3 text-slate-500">
                        {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
                  {!devices.length && (
                    <tr><td colSpan={4} className="py-6 text-center text-slate-500">No devices yet</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
