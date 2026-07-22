import { useEffect, useState } from 'react';
import { Key, Monitor, ShieldAlert, AlertTriangle, Activity } from 'lucide-react';
import { api, LicenseEvent, Paginated } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/ui/StatCard';
import { LoadingState } from '@/components/ui/LoadingState';
import { EmptyState } from '@/components/ui/EmptyState';
import { Alert } from '@/components/ui/Alert';
import { Pagination, emptyPage } from '@/components/ui/Pagination';

const PAGE_SIZE = 15;

export default function Dashboard() {
  const [stats, setStats] = useState({
    totalLicenses: 0,
    activeLicenses: 0,
    blockedLicenses: 0,
    expiringSoon: 0,
    activeDevices: 0,
  });
  const [events, setEvents] = useState<LicenseEvent[]>([]);
  const [eventsMeta, setEventsMeta] = useState<Paginated<LicenseEvent>>(emptyPage(PAGE_SIZE));
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = (p = page) => {
    setLoading(true);
    setLoadError('');
    return api
      .dashboard({ page: p, limit: PAGE_SIZE })
      .then((d) => {
        setStats(d.stats);
        setEvents(d.recentEvents.items);
        setEventsMeta(d.recentEvents);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load dashboard');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    void load(page);
  }, [page]);

  if (loading && !events.length && !loadError) return <LoadingState label="Loading dashboard..." />;

  if (loadError && !stats.totalLicenses && !events.length) {
    return (
      <div>
        <PageHeader title="Dashboard" subtitle="Overview of licenses, devices, and recent activity" />
        <Alert type="error">{loadError}</Alert>
        <button type="button" className="btn-secondary mt-4" onClick={() => void load(page)}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Overview of licenses, devices, and recent activity" />

      {loadError && (
        <div className="mb-4">
          <Alert type="error">{loadError}</Alert>
        </div>
      )}

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Total licenses" value={stats.totalLicenses} icon={Key} tone="brand" />
        <StatCard label="Active licenses" value={stats.activeLicenses} icon={Activity} tone="emerald" />
        <StatCard label="Active devices" value={stats.activeDevices} icon={Monitor} tone="violet" />
        <StatCard label="Expiring in 7 days" value={stats.expiringSoon} icon={AlertTriangle} tone="amber" />
        <StatCard label="Blocked" value={stats.blockedLicenses} icon={ShieldAlert} tone="red" />
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Recent license events</h2>
        </div>

        {!events.length ? (
          <EmptyState
            icon={Activity}
            title="No events yet"
            description="License activations and renewals will appear here."
          />
        ) : (
          <>
            <div className="table-wrap hidden md:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Customer</th>
                    <th>License</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td className="capitalize font-medium text-slate-900">
                        {e.eventType.replace(/_/g, ' ')}
                      </td>
                      <td>{e.customerName || '-'}</td>
                      <td>
                        <span className="font-mono text-xs text-brand-600">{e.licenseKey}</span>
                      </td>
                      <td className="text-slate-500">{new Date(e.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 md:hidden">
              {events.map((e) => (
                <div key={e.id} className="mobile-card">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium capitalize text-slate-900">
                      {e.eventType.replace(/_/g, ' ')}
                    </p>
                    <span className="shrink-0 text-xs text-slate-400">
                      {new Date(e.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{e.customerName || '-'}</p>
                  <p className="mt-1 font-mono text-xs text-brand-600">{e.licenseKey}</p>
                </div>
              ))}
            </div>

            <Pagination meta={eventsMeta} onPageChange={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
