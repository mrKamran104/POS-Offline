import { useEffect, useState } from 'react';
import { api, AuditLog } from '@/lib/api';

export default function Audit() {
  const [logs, setLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    api.auditLogs().then(setLogs);
  }, []);

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold">Audit log</h1>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-slate-500">
              <th className="pb-2 pr-4">Time</th>
              <th className="pb-2 pr-4">Admin</th>
              <th className="pb-2 pr-4">Action</th>
              <th className="pb-2 pr-4">Entity</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id} className="border-b border-slate-100">
                <td className="py-3 pr-4 text-slate-600">{new Date(l.created_at).toLocaleString()}</td>
                <td className="py-3 pr-4">{l.admin_email || '—'}</td>
                <td className="py-3 pr-4 font-medium">{l.action}</td>
                <td className="py-3 pr-4 text-slate-600">{l.entity_type} / {l.entity_id?.slice(0, 8)}…</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
