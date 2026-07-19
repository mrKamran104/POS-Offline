import { useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { api, AuditLog } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingState } from '@/components/ui/LoadingState';
import { Alert } from '@/components/ui/Alert';

export default function Audit() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    api
      .auditLogs()
      .then((data) => {
        setLogs(data);
        setLoadError('');
      })
      .catch((err) => {
        setLogs([]);
        setLoadError(err instanceof Error ? err.message : 'Failed to load audit log');
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading audit log..." />;

  return (
    <div>
      <PageHeader
        title="Audit log"
        subtitle="Track all admin actions and changes"
      />

      {loadError && (
        <div className="mb-4">
          <Alert type="error">{loadError}</Alert>
        </div>
      )}

      <div className="card">
        {!logs.length ? (
          <EmptyState
            icon={ScrollText}
            title="No audit entries"
            description="Admin actions will be recorded here."
          />
        ) : (
          <>
            <div className="table-wrap hidden md:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Admin</th>
                    <th>Action</th>
                    <th>Entity</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="text-slate-500">{new Date(l.created_at).toLocaleString()}</td>
                      <td className="font-medium text-slate-900">{l.admin_email || '-'}</td>
                      <td>
                        <span className="badge-brand">{l.action}</span>
                      </td>
                      <td className="font-mono text-xs text-slate-500">
                        {l.entity_type} / {l.entity_id?.slice(0, 8)}...
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 md:hidden">
              {logs.map((l) => (
                <div key={l.id} className="mobile-card">
                  <div className="flex items-start justify-between gap-2">
                    <span className="badge-brand">{l.action}</span>
                    <span className="shrink-0 text-xs text-slate-400">
                      {new Date(l.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-slate-900">{l.admin_email || '-'}</p>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    {l.entity_type} / {l.entity_id?.slice(0, 12)}...
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {new Date(l.created_at).toLocaleTimeString()}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
