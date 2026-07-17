import { useEffect, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { api, Account, Device, License } from '@/lib/api';

export default function Licenses() {
  const [licenses, setLicenses] = useState<License[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [issueForm, setIssueForm] = useState({ deviceId: '', accountId: '', days: 30 });
  const [issuedToken, setIssuedToken] = useState('');
  const [renewingId, setRenewingId] = useState<string | null>(null);
  const [renewDays, setRenewDays] = useState(30);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    api.licenses().then(setLicenses);
    api.accounts().then(setAccounts);
    api.devices().then(setDevices);
  };

  useEffect(() => { load(); }, []);

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIssuedToken('');
    try {
      const res = await api.issueLicense(issueForm);
      setIssuedToken(res.token);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue license');
    }
  };

  const handleRenew = async (id: string) => {
    setError('');
    setIssuedToken('');
    try {
      const res = await api.renewLicense(id, { days: renewDays });
      setIssuedToken(res.token);
      setRenewingId(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to renew license');
    }
  };

  const copyToken = () => {
    navigator.clipboard.writeText(issuedToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const revoke = async (id: string) => {
    if (!confirm('Revoke this license? POS will stop after grace period.')) return;
    await api.revokeLicense(id, 'Revoked from admin portal');
    load();
  };

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold">Licenses</h1>

      <form onSubmit={handleIssue} className="card mb-8 space-y-4">
        <h2 className="font-semibold">Issue new license</h2>
        <p className="text-sm text-slate-500">
          Select a registered device and account. Copy the token and send it to the shop owner to paste in Payilo POS.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label">Device</label>
            <select
              className="input"
              value={issueForm.deviceId}
              onChange={(e) => setIssueForm({ ...issueForm, deviceId: e.target.value })}
              required
            >
              <option value="">Select device…</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.shopName || d.deviceId.slice(0, 16)} — {d.deviceId.slice(0, 12)}…
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Account</label>
            <select
              className="input"
              value={issueForm.accountId}
              onChange={(e) => setIssueForm({ ...issueForm, accountId: e.target.value })}
              required
            >
              <option value="">Select account…</option>
              {accounts.filter((a) => a.status === 'active').map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Days</label>
            <input
              type="number"
              min={1}
              className="input"
              value={issueForm.days}
              onChange={(e) => setIssueForm({ ...issueForm, days: +e.target.value })}
            />
          </div>
        </div>
        {error && !renewingId && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" className="btn-primary">Generate license token</button>

        {issuedToken && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
            <p className="mb-2 text-sm font-medium text-emerald-800">License token (share with customer)</p>
            <textarea className="input font-mono text-xs" rows={4} readOnly value={issuedToken} />
            <button type="button" className="btn-secondary mt-2 gap-2" onClick={copyToken}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy token'}
            </button>
          </div>
        )}
      </form>

      <div className="card overflow-x-auto">
        <h2 className="mb-4 font-semibold">License history</h2>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-slate-500">
              <th className="pb-2 pr-4">Account</th>
              <th className="pb-2 pr-4">Shop</th>
              <th className="pb-2 pr-4">Expires</th>
              <th className="pb-2 pr-4">Status</th>
              <th className="pb-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {licenses.map((l) => {
              const expired = new Date(l.expiresAt) < new Date();
              const revoked = Boolean(l.revokedAt);
              const isRenewing = renewingId === l.id;

              return (
                <tr key={l.id} className="border-b border-slate-100">
                  <td className="py-3 pr-4">{l.accountName}</td>
                  <td className="py-3 pr-4">{l.shopName || l.deviceId.slice(0, 16)}</td>
                  <td className="py-3 pr-4">{new Date(l.expiresAt).toLocaleDateString()}</td>
                  <td className="py-3 pr-4">
                    {revoked ? (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">Revoked</span>
                    ) : expired ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700">Expired</span>
                    ) : (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700">Active</span>
                    )}
                  </td>
                  <td className="py-3">
                    {isRenewing ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          className="input w-20 py-1 text-xs"
                          value={renewDays}
                          onChange={(e) => setRenewDays(+e.target.value)}
                        />
                        <button
                          type="button"
                          className="text-sm text-brand-600 hover:underline"
                          onClick={() => handleRenew(l.id)}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="text-sm text-slate-500 hover:underline"
                          onClick={() => {
                            setRenewingId(null);
                            setError('');
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-3">
                        {!revoked && (
                          <button
                            type="button"
                            className="text-sm text-brand-600 hover:underline"
                            onClick={() => {
                              setRenewingId(l.id);
                              setRenewDays(30);
                              setError('');
                            }}
                          >
                            Renew
                          </button>
                        )}
                        {!revoked && !expired && (
                          <button type="button" className="text-sm text-red-600 hover:underline" onClick={() => revoke(l.id)}>
                            Revoke
                          </button>
                        )}
                      </div>
                    )}
                    {isRenewing && error && <p className="mt-1 text-xs text-red-600">{error}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
