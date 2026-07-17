import { useEffect, useState } from 'react';
import { Key, Monitor, ShieldAlert, AlertTriangle, Activity } from 'lucide-react';
import { api, LicenseEvent } from '@/lib/api';

export default function Dashboard() {
  const [stats, setStats] = useState({
    totalLicenses: 0,
    activeLicenses: 0,
    blockedLicenses: 0,
    expiringSoon: 0,
    activeDevices: 0,
  });
  const [events, setEvents] = useState<LicenseEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .dashboard()
      .then((d) => {
        setStats(d.stats);
        setEvents(d.recentEvents);
      })
      .finally(() => setLoading(false));
  }, []);

  const cards = [
    { label: 'Total licenses', value: stats.totalLicenses, icon: Key, color: 'text-blue-600 bg-blue-50' },
    { label: 'Active licenses', value: stats.activeLicenses, icon: Activity, color: 'text-emerald-600 bg-emerald-50' },
    { label: 'Active devices', value: stats.activeDevices, icon: Monitor, color: 'text-violet-600 bg-violet-50' },
    { label: 'Expiring in 7 days', value: stats.expiringSoon, icon: AlertTriangle, color: 'text-amber-600 bg-amber-50' },
    { label: 'Blocked', value: stats.blockedLicenses, icon: ShieldAlert, color: 'text-red-600 bg-red-50' },
  ];

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold">Dashboard</h1>
      {loading ? (
        <p className="text-slate-500">Loading…</p>
      ) : (
        <>
          <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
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
            <h2 className="mb-4 font-semibold">Recent license events</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="pb-2 pr-4">Event</th>
                    <th className="pb-2 pr-4">Customer</th>
                    <th className="pb-2 pr-4">License</th>
                    <th className="pb-2">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id} className="border-b border-slate-100">
                      <td className="py-3 pr-4 capitalize">{e.eventType.replace(/_/g, ' ')}</td>
                      <td className="py-3 pr-4">{e.customerName || '—'}</td>
                      <td className="py-3 pr-4 font-mono text-xs">{e.licenseKey}</td>
                      <td className="py-3 text-slate-500">{new Date(e.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                  {!events.length && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        No events yet
                      </td>
                    </tr>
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
