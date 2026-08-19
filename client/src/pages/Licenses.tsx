import { useEffect, useState } from 'react';
import { Plus, Copy, Check, Eye, Key, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  api,
  License,
  LicensePlan,
  Paginated,
  CUSTOM_PLAN_SLUG,
  isCustomPlan,
} from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { LicenseStatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Alert } from '@/components/ui/Alert';
import {
  ValidationPeriodPicker,
  clampValidationDays,
} from '@/components/ui/ValidationPeriodPicker';
import { copyText } from '@/lib/clipboard';
import { Pagination, emptyPage } from '@/components/ui/Pagination';

const PAGE_SIZE = 25;

export default function Licenses() {
  const [licenses, setLicenses] = useState<License[]>([]);
  const [meta, setMeta] = useState<Paginated<License>>(emptyPage(PAGE_SIZE));
  const [page, setPage] = useState(1);
  const [plans, setPlans] = useState<LicensePlan[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [createdKey, setCreatedKey] = useState('');
  const [form, setForm] = useState({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    planName: CUSTOM_PLAN_SLUG,
    maxDevices: 2,
    validationPeriodDays: 30,
    notes: '',
  });

  const customSelected = isCustomPlan(form.planName);
  const selectedPlan = plans.find((p) => p.slug === form.planName) || null;
  const plansReady = plans.length > 0 || !loading;

  const load = (p = page) => {
    setLoadError('');
    return Promise.all([api.licenses({ page: p, limit: PAGE_SIZE }), api.plans()])
      .then(([licensePage, planRows]) => {
        setLicenses(licensePage.items);
        setMeta(licensePage);
        setPlans(planRows);
        setForm((f) => {
          if (isCustomPlan(f.planName)) return f;
          if (f.planName && planRows.some((pr) => pr.slug === f.planName)) return f;
          return { ...f, planName: planRows[0]?.slug || CUSTOM_PLAN_SLUG };
        });
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load licenses');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setLoading(true);
    void load(page);
  }, [page]);

  const resetForm = (planRows = plans) => ({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    planName: planRows[0]?.slug || CUSTOM_PLAN_SLUG,
    maxDevices: 2,
    validationPeriodDays: 30,
    notes: '',
  });

  const handlePlanChange = (planName: string) => {
    if (isCustomPlan(planName)) {
      setForm((f) => ({ ...f, planName: CUSTOM_PLAN_SLUG }));
      return;
    }
    const plan = plans.find((p) => p.slug === planName);
    setForm((f) => ({
      ...f,
      planName,
      maxDevices: plan?.maxDevices ?? f.maxDevices,
      validationPeriodDays: clampValidationDays(
        plan?.validationPeriodDays ?? f.validationPeriodDays
      ),
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setError('');
    if (!form.customerName.trim()) {
      setError('Customer name is required');
      return;
    }
    if (!form.planName) {
      setError('Select a plan (or Custom plan).');
      return;
    }
    if (isCustomPlan(form.planName) && (!Number.isFinite(form.maxDevices) || form.maxDevices < 1)) {
      setError('Max PCs must be at least 1');
      return;
    }
    setCreating(true);
    try {
      const body = {
        customerName: form.customerName.trim(),
        customerEmail: form.customerEmail.trim() || undefined,
        customerPhone: form.customerPhone.trim() || undefined,
        planName: form.planName,
        notes: form.notes.trim() || undefined,
        ...(isCustomPlan(form.planName)
          ? {
              maxDevices: Math.round(form.maxDevices),
              validationPeriodDays: clampValidationDays(form.validationPeriodDays),
            }
          : {}),
      };
      const created = await api.createLicense(body);
      setCreatedKey(created.licenseKey);
      setShowForm(false);
      setForm(resetForm());
      setPage(1);
      await load(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create license');
    } finally {
      setCreating(false);
    }
  };

  const copyKey = async (key: string) => {
    const ok = await copyText(key);
    if (!ok) {
      setError('Could not copy license key — copy it manually');
      return;
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  return (
    <div>
      <PageHeader
        title="Licenses"
        subtitle="Create and manage commercial license keys"
        action={
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            onClick={() => {
              if (showForm) {
                setShowForm(false);
                return;
              }
              if (!plansReady) return;
              setForm(resetForm());
              setShowForm(true);
            }}
            disabled={!showForm && !plansReady}
          >
            {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showForm ? 'Cancel' : 'Create license'}
          </button>
        }
      />

      {loadError && (
        <div className="mb-4">
          <Alert type="error">{loadError}</Alert>
        </div>
      )}

      {createdKey && (
        <div className="card mb-6 border-emerald-200 bg-emerald-50/50">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-emerald-900">License created</p>
              <code className="mt-1 block truncate font-mono text-sm text-emerald-800">{createdKey}</code>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void copyKey(createdKey)}
              >
                {copiedKey === createdKey ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                Copy key
              </button>
              <button type="button" className="btn-ghost" onClick={() => setCreatedKey('')}>
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card mb-8 animate-slide-up space-y-5 shadow-glow">
          <div>
            <h2 className="card-title">New commercial license</h2>
            <p className="mt-1 text-sm text-slate-500">
              Pick a plan for locked limits, or Custom plan to set devices and days yourself.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Customer name *</label>
              <input
                className="input"
                placeholder="Shop name or business"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Plan *</label>
              <select
                className="select"
                value={form.planName}
                onChange={(e) => handlePlanChange(e.target.value)}
                required
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.slug}>
                    {p.name} ({p.maxDevices} device{p.maxDevices === 1 ? '' : 's'}, {p.validationPeriodDays}d)
                  </option>
                ))}
                <option value={CUSTOM_PLAN_SLUG}>Custom plan (set your own limits)</option>
              </select>
              <p className="mt-1 text-xs text-slate-400">
                Reusable templates live on{' '}
                <Link to="/plans" className="text-brand-600 hover:text-brand-700">
                  Plans
                </Link>
                . Custom applies only to this license.
              </p>
            </div>

            {customSelected ? (
              <>
                <div>
                  <label className="label">Max PCs (tills) *</label>
                  <input
                    type="number"
                    min={1}
                    className="input"
                    value={Number.isFinite(form.maxDevices) ? form.maxDevices : ''}
                    onChange={(e) => {
                      const n = e.target.value === '' ? NaN : Number(e.target.value);
                      setForm({ ...form, maxDevices: n });
                    }}
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <ValidationPeriodPicker
                    label="Validation period"
                    value={form.validationPeriodDays}
                    onChange={(days) => setForm({ ...form, validationPeriodDays: days })}
                    id="create-custom-period"
                    hint="Sets the offline window for this license (and the default for future renewals). Does not extend an already-running validity date by itself."
                  />
                </div>
              </>
            ) : selectedPlan ? (
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Locked from plan
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-slate-500">Max PCs (tills)</p>
                    <p className="text-lg font-semibold text-slate-900">{selectedPlan.maxDevices}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Validation period</p>
                    <p className="text-lg font-semibold text-slate-900">
                      {selectedPlan.validationPeriodDays} days
                    </p>
                  </div>
                </div>
                {selectedPlan.description ? (
                  <p className="mt-2 text-sm text-slate-500">{selectedPlan.description}</p>
                ) : null}
              </div>
            ) : null}

            <div>
              <label className="label">Email</label>
              <input
                type="email"
                className="input"
                placeholder="customer@example.com"
                value={form.customerEmail}
                onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Phone</label>
              <input
                className="input"
                placeholder="+92 300 0000000"
                value={form.customerPhone}
                onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Notes</label>
              <textarea
                className="input min-h-[80px] resize-y"
                rows={2}
                placeholder="Internal notes..."
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>

          {error && <Alert type="error">{error}</Alert>}

          <button type="submit" className="btn-primary" disabled={creating}>
            <Key className="h-4 w-4" />
            {creating ? 'Generating…' : 'Generate license key'}
          </button>
        </form>
      )}

      <div className="card">
        {loading ? (
          <div className="space-y-3 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : loadError && !licenses.length ? (
          <div className="space-y-3 py-4 text-center">
            <Alert type="error">{loadError}</Alert>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setLoading(true);
                void load();
              }}
            >
              Retry
            </button>
          </div>
        ) : !licenses.length ? (
          <EmptyState
            icon={Key}
            title="No licenses yet"
            description="Create your first license key to get started."
          />
        ) : (
          <>
            <div className="table-wrap hidden lg:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>License key</th>
                    <th>Customer</th>
                    <th>Plan</th>
                    <th>Main / tills</th>
                    <th>Valid until</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {licenses.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-slate-800">{l.licenseKey}</span>
                          <button
                            type="button"
                            onClick={() => copyKey(l.licenseKey)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600"
                            aria-label="Copy key"
                          >
                            {copiedKey === l.licenseKey ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="font-medium text-slate-900">{l.customerName}</td>
                      <td>
                        {l.isCustomPlan || isCustomPlan(l.planName) ? (
                          <span className="badge-brand">Custom</span>
                        ) : (
                          <span className="font-medium text-slate-800">
                            {l.planDisplayName || l.planName}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="font-medium">{l.activeDeviceCount ?? 0}</span>
                        <span className="text-slate-400"> main · {l.maxDevices} tills</span>
                      </td>
                      <td>{new Date(l.currentValidationUntil).toLocaleDateString()}</td>
                      <td><LicenseStatusBadge license={l} /></td>
                      <td>
                        <Link to={`/licenses/${l.id}`} className="btn-ghost btn-sm">
                          <Eye className="h-3.5 w-3.5" />
                          Manage
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 lg:hidden">
              {licenses.map((l) => (
                <div key={l.id} className="mobile-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900">{l.customerName}</p>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="truncate font-mono text-xs text-brand-600">{l.licenseKey}</span>
                        <button
                          type="button"
                          onClick={() => copyKey(l.licenseKey)}
                          className="shrink-0 text-slate-400 hover:text-brand-600"
                        >
                          {copiedKey === l.licenseKey ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <LicenseStatusBadge license={l} />
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-slate-400">Plan</p>
                      <p className="font-medium text-slate-700">
                        {l.isCustomPlan || isCustomPlan(l.planName)
                          ? 'Custom'
                          : l.planDisplayName || l.planName}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-400">Main / tills</p>
                      <p className="font-medium text-slate-700">
                        {l.activeDeviceCount ?? 0} · {l.maxDevices} tills
                      </p>
                    </div>
                    <div className="col-span-2">
                      <p className="text-xs text-slate-400">Valid until</p>
                      <p className="font-medium text-slate-700">
                        {new Date(l.currentValidationUntil).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <Link
                    to={`/licenses/${l.id}`}
                    className="btn-secondary btn-sm mt-4 w-full"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Manage license
                  </Link>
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
