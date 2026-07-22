import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Monitor } from 'lucide-react';
import { api, LicenseDevice, Paginated } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { DeviceStatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Alert } from '@/components/ui/Alert';
import { Pagination, emptyPage } from '@/components/ui/Pagination';

const PAGE_SIZE = 25;

export default function Devices() {
  const [devices, setDevices] = useState<LicenseDevice[]>([]);
  const [meta, setMeta] = useState<Paginated<LicenseDevice>>(emptyPage(PAGE_SIZE));
  const [filter, setFilter] = useState('active');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    setPage(1);
  }, [filter]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    api
      .devices({
        ...(filter ? { status: filter } : {}),
        page,
        limit: PAGE_SIZE,
      })
      .then((data) => {
        if (cancelled) return;
        setDevices(data.items);
        setMeta(data);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load devices');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filter, page]);

  return (
    <div>
      <PageHeader
        title="Devices"
        subtitle="All devices registered across licenses"
        action={
          <select
            className="select w-full sm:w-44"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="active">Active only</option>
            <option value="deactivated">Deactivated</option>
            <option value="">All devices</option>
          </select>
        }
      />

      {loadError && (
        <div className="mb-4">
          <Alert type="error">{loadError}</Alert>
        </div>
      )}

      <div className="card">
        {loading ? (
          <div className="space-y-3 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : loadError && !devices.length ? (
          <div className="space-y-3 py-4 text-center">
            <Alert type="error">{loadError}</Alert>
          </div>
        ) : !devices.length ? (
          <EmptyState
            icon={Monitor}
            title="No devices found"
            description="Devices appear here when customers activate Payilo POS."
          />
        ) : (
          <>
            <div className="table-wrap hidden md:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>License</th>
                    <th>Label</th>
                    <th>Device ID</th>
                    <th>Platform</th>
                    <th>Status</th>
                    <th>Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((d) => (
                    <tr key={d.id}>
                      <td className="font-medium text-slate-900">{d.customerName || '-'}</td>
                      <td>
                        <Link
                          to={`/licenses/${d.licenseId}`}
                          className="font-mono text-xs text-brand-600 hover:underline"
                        >
                          {d.licenseKey}
                        </Link>
                      </td>
                      <td>{d.deviceLabel || '-'}</td>
                      <td>
                        <span className="font-mono text-xs text-slate-600" title={d.deviceId}>
                          {d.deviceId.slice(0, 20)}...
                        </span>
                      </td>
                      <td className="capitalize">{d.platform || '-'}</td>
                      <td>
                        <DeviceStatusBadge status={d.status} />
                      </td>
                      <td className="text-slate-500">
                        {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 md:hidden">
              {devices.map((d) => (
                <div key={d.id} className="mobile-card">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{d.customerName || '-'}</p>
                      <p className="text-sm text-slate-500">{d.deviceLabel || 'Unlabeled device'}</p>
                    </div>
                    <DeviceStatusBadge status={d.status} />
                  </div>

                  <Link
                    to={`/licenses/${d.licenseId}`}
                    className="mt-2 inline-block font-mono text-xs text-brand-600"
                  >
                    {d.licenseKey}
                  </Link>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-slate-400">Platform</p>
                      <p className="capitalize font-medium">{d.platform || '-'}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-400">Last seen</p>
                      <p className="font-medium">
                        {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleDateString() : '-'}
                      </p>
                    </div>
                    <div className="col-span-2">
                      <p className="text-xs text-slate-400">Device ID</p>
                      <p className="truncate font-mono text-xs text-slate-600">{d.deviceId}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <Pagination meta={meta} onPageChange={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
