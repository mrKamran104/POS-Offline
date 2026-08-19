import { useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Copy,
  Check,
  ShieldBan,
  ShieldCheck,
  RefreshCw,
  Monitor,
  History,
} from 'lucide-react';
import { api, License, LicenseDevice, LicensePlan, CUSTOM_PLAN_SLUG, isCustomPlan } from '@/lib/api';
import { LoadingState } from '@/components/ui/LoadingState';
import { Alert } from '@/components/ui/Alert';
import { ResultBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  ValidationPeriodPicker,
  clampValidationDays,
} from '@/components/ui/ValidationPeriodPicker';
import { copyText } from '@/lib/clipboard';
import { Pagination, emptyPage } from '@/components/ui/Pagination';

const HISTORY_PAGE_SIZE = 15;

export default function LicenseDetail() {
  const { id } = useParams<{ id: string }>();
  const loadGen = useRef(0);
  const [license, setLicense] = useState<License | null>(null);
  const [devices, setDevices] = useState<LicenseDevice[]>([]);
  const [events, setEvents] = useState<Record<string, unknown>[]>([]);
  const [eventsMeta, setEventsMeta] = useState(emptyPage<Record<string, unknown>>(HISTORY_PAGE_SIZE));
  const [validations, setValidations] = useState<Record<string, unknown>[]>([]);
  const [validationsMeta, setValidationsMeta] = useState(
    emptyPage<Record<string, unknown>>(HISTORY_PAGE_SIZE)
  );
  const [eventsPage, setEventsPage] = useState(1);
  const [validationsPage, setValidationsPage] = useState(1);
  const [plans, setPlans] = useState<LicensePlan[]>([]);
  const [renewDays, setRenewDays] = useState(30);
  const [selectedPlanSlug, setSelectedPlanSlug] = useState('');
  const [customMaxDevices, setCustomMaxDevices] = useState(2);
  const [customPeriodDays, setCustomPeriodDays] = useState(30);
  const [customerForm, setCustomerForm] = useState({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    notes: '',
  });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const applyLicenseData = (
    data: Awaited<ReturnType<typeof api.getLicense>>,
    planRows: LicensePlan[]
  ) => {
    setLicense(data.license);
    setDevices(data.devices);
    setEvents(data.events.items);
    setEventsMeta(data.events);
    setValidations(data.validationHistory.items);
    setValidationsMeta(data.validationHistory);
    setPlans(planRows);
    const slug = isCustomPlan(data.license.planName) ? CUSTOM_PLAN_SLUG : data.license.planName;
    setSelectedPlanSlug(slug);
    setCustomMaxDevices(data.license.maxDevices);
    setCustomPeriodDays(clampValidationDays(data.license.validationPeriodDays || 30));
    setRenewDays(clampValidationDays(data.license.validationPeriodDays || 30));
    setCustomerForm({
      customerName: data.license.customerName || '',
      customerEmail: data.license.customerEmail || '',
      customerPhone: data.license.customerPhone || '',
      notes: data.license.notes || '',
    });
  };

  const load = (
    licenseId = id,
    opts?: { soft?: boolean; eventsPage?: number; validationsPage?: number }
  ) => {
    if (!licenseId) return Promise.resolve();
    const gen = ++loadGen.current;
    const soft = Boolean(opts?.soft);
    const ePage = opts?.eventsPage ?? eventsPage;
    const vPage = opts?.validationsPage ?? validationsPage;
    if (!soft) {
      setLoading(true);
      setError('');
    }
    return Promise.all([
      api.getLicense(licenseId, {
        eventsPage: ePage,
        validationsPage: vPage,
        eventsLimit: HISTORY_PAGE_SIZE,
        validationsLimit: HISTORY_PAGE_SIZE,
      }),
      api.plans({ all: true }),
    ])
      .then(([data, planRows]) => {
        if (gen !== loadGen.current) return;
        applyLicenseData(data, planRows);
      })
      .catch((err) => {
        if (gen !== loadGen.current) return;
        const msg = err instanceof Error ? err.message : 'Failed to load license';
        setError(msg);
        if (!soft) setLicense(null);
      })
      .finally(() => {
        if (gen === loadGen.current && !soft) setLoading(false);
      });
  };

  const prevIdRef = useRef<string | undefined>();

  useEffect(() => {
    if (!id) return;

    const idChanged = prevIdRef.current !== id;
    if (idChanged) {
      prevIdRef.current = id;
      if (eventsPage !== 1 || validationsPage !== 1) {
        setEventsPage(1);
        setValidationsPage(1);
        return;
      }
    }

    void load(id, {
      soft: !idChanged && Boolean(license),
      eventsPage: idChanged ? 1 : eventsPage,
      validationsPage: idChanged ? 1 : validationsPage,
    });

    return () => {
      loadGen.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, eventsPage, validationsPage]);

  const copyKey = async () => {
    if (!license) return;
    const ok = await copyText(license.licenseKey);
    if (!ok) {
      setError('Could not copy license key — copy it manually');
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const runAction = async (fn: () => Promise<void>) => {
    if (!id || actionLoading) return;
    setError('');
    setMessage('');
    setActionLoading(true);
    try {
      await fn();
      await load(id, { soft: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRenew = () =>
    runAction(async () => {
      const res = await api.renewLicense(id!, { days: renewDays });
      setMessage(res.message);
    });

  const handleBlock = () => {
    if (!confirm('Block this license? All devices will fail on next validation.')) return;
    void runAction(async () => {
      await api.blockLicense(id!, 'Blocked by admin');
      setMessage('License blocked');
    });
  };

  const handleUnblock = () => {
    if (!confirm('Unblock this license? Devices can validate again on the next check.')) return;
    void runAction(async () => {
      await api.unblockLicense(id!);
      setMessage('License unblocked');
    });
  };

  const handleChangePlan = () =>
    runAction(async () => {
      if (!selectedPlanSlug) return;
      if (isCustomPlan(selectedPlanSlug)) {
        if (!Number.isFinite(customMaxDevices) || customMaxDevices < 1) {
          throw new Error('Max PCs must be at least 1');
        }
        await api.updateLicense(id!, {
          planName: CUSTOM_PLAN_SLUG,
          maxDevices: Math.round(customMaxDevices),
          validationPeriodDays: clampValidationDays(customPeriodDays),
        });
        setMessage('Custom plan saved for this license');
      } else {
        await api.updateLicense(id!, { planName: selectedPlanSlug });
        setMessage(
          'Plan updated — device limit and renewal period template applied. Current valid-until is unchanged until you renew.'
        );
      }
    });

  const handleSaveCustomer = () =>
    runAction(async () => {
      if (!customerForm.customerName.trim()) {
        throw new Error('Customer name is required');
      }
      await api.updateLicense(id!, {
        customerName: customerForm.customerName.trim(),
        customerEmail: customerForm.customerEmail.trim() || undefined,
        customerPhone: customerForm.customerPhone.trim() || undefined,
        notes: customerForm.notes.trim() || undefined,
      });
      setMessage('Customer details saved');
    });

  const handleDeactivate = (deviceId: string) => {
    if (
      !confirm(
        'Deactivate this device (free the slot, no transfer audit)? Customer can activate another machine.'
      )
    ) {
      return;
    }
    void runAction(async () => {
      await api.deactivateDevice(id!, deviceId, 'Deactivated by admin');
      setMessage('Device deactivated');
    });
  };

  const handleTransfer = (deviceId: string) => {
    if (
      !confirm(
        'Transfer: free this device slot and record a transfer audit for a new computer?'
      )
    ) {
      return;
    }
    void runAction(async () => {
      await api.transferDevice(id!, deviceId, 'Admin-initiated transfer');
      setMessage('Device slot freed (transfer recorded). Customer can activate on a new PC.');
    });
  };

  if (loading && !license) return <LoadingState label="Loading license..." />;
  if (!license) {
    return (
      <div className="card text-center space-y-3">
        <p className="text-red-600">{error || 'License not found'}</p>
        <Link to="/licenses" className="btn-secondary inline-flex">
          Back to licenses
        </Link>
      </div>
    );
  }

  const activeDevices = devices.filter((d) => d.status === 'active');
  const renewBase =
    new Date(license.currentValidationUntil) > new Date()
      ? license.currentValidationUntil
      : new Date().toISOString();
  const customSelected = isCustomPlan(selectedPlanSlug);
  const planDirty =
    selectedPlanSlug !== (isCustomPlan(license.planName) ? CUSTOM_PLAN_SLUG : license.planName) ||
    (customSelected &&
      (customMaxDevices !== license.maxDevices ||
        customPeriodDays !== license.validationPeriodDays));
  const orphanPlanSlug =
    !isCustomPlan(selectedPlanSlug) && !plans.some((p) => p.slug === selectedPlanSlug)
      ? selectedPlanSlug
      : null;
  const customerDirty =
    customerForm.customerName !== (license.customerName || '') ||
    customerForm.customerEmail !== (license.customerEmail || '') ||
    customerForm.customerPhone !== (license.customerPhone || '') ||
    customerForm.notes !== (license.notes || '');
  const isBlocked = license.status === 'blocked';

  return (
    <div>
      <Link
        to="/licenses"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition-colors hover:text-brand-600"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to licenses
      </Link>

      {/* Hero header */}
      <div className="card mb-6 bg-gradient-to-br from-white to-brand-50/30 shadow-glow">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {license.customerName}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <code className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-sm text-brand-700">
                {license.licenseKey}
              </code>
              <button
                type="button"
                onClick={copyKey}
                className="rounded-lg p-2 text-slate-400 hover:bg-white hover:text-brand-600"
                aria-label="Copy license key"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-500">
              <span className="font-medium text-slate-800">
                {license.isCustomPlan || isCustomPlan(license.planName)
                  ? 'Custom'
                  : license.planDisplayName || license.planName}
              </span>
              {' '}
              | {activeDevices.length} main PC bound · {license.maxDevices} shop PCs (tills)
              <span className="text-slate-400"> · {license.validationPeriodDays}d period</span>
            </p>
          </div>

          <div className="flex shrink-0 gap-2">
            {license.status === 'blocked' ? (
              <button
                type="button"
                className="btn-primary"
                onClick={handleUnblock}
                disabled={actionLoading}
              >
                <ShieldCheck className="h-4 w-4" />
                Unblock
              </button>
            ) : (
              <button
                type="button"
                className="btn-danger"
                onClick={handleBlock}
                disabled={actionLoading}
              >
                <ShieldBan className="h-4 w-4" />
                Block
              </button>
            )}
          </div>
        </div>
      </div>

      {message && <div className="mb-4"><Alert type="success">{message}</Alert></div>}
      {error && <div className="mb-4"><Alert type="error">{error}</Alert></div>}

      <div className="card mb-6 space-y-4">
        <h2 className="font-semibold text-slate-900">Customer details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label">Customer name</label>
            <input
              className="input"
              value={customerForm.customerName}
              onChange={(e) => setCustomerForm({ ...customerForm, customerName: e.target.value })}
              disabled={actionLoading}
            />
          </div>
          <div>
            <label className="label">Email</label>
            <input
              type="email"
              className="input"
              value={customerForm.customerEmail}
              onChange={(e) => setCustomerForm({ ...customerForm, customerEmail: e.target.value })}
              disabled={actionLoading}
            />
          </div>
          <div>
            <label className="label">Phone</label>
            <input
              className="input"
              value={customerForm.customerPhone}
              onChange={(e) => setCustomerForm({ ...customerForm, customerPhone: e.target.value })}
              disabled={actionLoading}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Notes</label>
            <textarea
              className="input min-h-[80px]"
              value={customerForm.notes}
              onChange={(e) => setCustomerForm({ ...customerForm, notes: e.target.value })}
              disabled={actionLoading}
            />
          </div>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={handleSaveCustomer}
          disabled={actionLoading || !customerDirty}
        >
          Save customer details
        </button>
      </div>

      {/* Action cards */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        <div className="card space-y-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <RefreshCw className="h-4 w-4" />
            </div>
            <h2 className="font-semibold text-slate-900">Manual renewal</h2>
          </div>
          <p className="text-sm text-slate-500">
            After payment verification, extend the validation period. Devices receive a new token on next online check.
          </p>
          {isBlocked ? (
            <Alert type="error">Unblock this license before renewing.</Alert>
          ) : (
            <>
              <ValidationPeriodPicker
                label="Extend by"
                value={renewDays}
                onChange={setRenewDays}
                fromDate={renewBase}
                id="renew-period"
              />
              <button
                type="button"
                className="btn-primary w-full"
                onClick={handleRenew}
                disabled={actionLoading || isBlocked}
              >
                Approve renewal
              </button>
            </>
          )}
          <p className="text-xs text-slate-400">
            Currently valid until: {new Date(license.currentValidationUntil).toLocaleString()}.
          </p>
        </div>

        <div className="card space-y-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <Monitor className="h-4 w-4" />
            </div>
            <h2 className="font-semibold text-slate-900">Plan & limits</h2>
          </div>
          <p className="text-sm text-slate-500">
            Named plans lock limits. Custom plan lets you set devices and validation days for this license only.
          </p>
          <div>
            <label className="label">Plan</label>
            <select
              className="select"
              value={selectedPlanSlug}
              onChange={(e) => {
                const next = e.target.value;
                if (
                  isCustomPlan(selectedPlanSlug) &&
                  !isCustomPlan(next)
                ) {
                  const edited =
                    customMaxDevices !== license.maxDevices ||
                    customPeriodDays !== license.validationPeriodDays;
                  if (edited && !confirm('Discard custom limit edits and switch to a named plan?')) {
                    return;
                  }
                }
                setSelectedPlanSlug(next);
                if (!isCustomPlan(next)) {
                  const plan = plans.find((p) => p.slug === next);
                  if (plan) {
                    setCustomMaxDevices(plan.maxDevices);
                    setCustomPeriodDays(plan.validationPeriodDays);
                  }
                } else if (!isCustomPlan(license.planName)) {
                  setCustomMaxDevices(license.maxDevices);
                  setCustomPeriodDays(clampValidationDays(license.validationPeriodDays || 30));
                }
              }}
            >
              {orphanPlanSlug ? (
                <option value={orphanPlanSlug}>
                  {license.planDisplayName || orphanPlanSlug} (missing plan — pick another)
                </option>
              ) : null}
              {plans.map((p) => (
                <option key={p.id} value={p.slug}>
                  {p.name} ({p.maxDevices} device{p.maxDevices === 1 ? '' : 's'}, {p.validationPeriodDays}d)
                  {!p.isActive ? ' — inactive' : ''}
                </option>
              ))}
              <option value={CUSTOM_PLAN_SLUG}>Custom plan (set your own limits)</option>
            </select>
          </div>

          {customSelected ? (
            <div className="space-y-4 rounded-xl border border-brand-200 bg-brand-50/40 px-4 py-3">
              <p className="text-xs font-medium uppercase tracking-wide text-brand-700">
                Custom — this license only
              </p>
              <div>
                <label className="label">Max PCs (tills)</label>
                <input
                  type="number"
                  min={1}
                  className="input"
                  value={Number.isFinite(customMaxDevices) ? customMaxDevices : ''}
                  onChange={(e) => {
                    const n = e.target.value === '' ? NaN : Number(e.target.value);
                    setCustomMaxDevices(n);
                  }}
                />
              </div>
              <ValidationPeriodPicker
                label="Validation period"
                value={customPeriodDays}
                onChange={setCustomPeriodDays}
                id="detail-custom-period"
                hint="Updates the stored period used for future renewals. It does not change the current “valid until” date — use Manual renewal to extend that."
              />
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Locked from plan
              </p>
              {orphanPlanSlug ? (
                <p className="mt-2 text-xs text-amber-700">
                  This plan no longer exists in Plans. Choose an active plan or Custom to continue.
                </p>
              ) : null}
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-slate-500">Max PCs (tills)</p>
                  <p className="text-lg font-semibold text-slate-900">
                    {plans.find((p) => p.slug === selectedPlanSlug)?.maxDevices ?? license.maxDevices}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Validation period</p>
                  <p className="text-lg font-semibold text-slate-900">
                    {plans.find((p) => p.slug === selectedPlanSlug)?.validationPeriodDays ??
                      license.validationPeriodDays}{' '}
                    days
                  </p>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            className="btn-secondary w-full"
            onClick={handleChangePlan}
            disabled={
              actionLoading ||
              !planDirty ||
              Boolean(orphanPlanSlug && selectedPlanSlug === orphanPlanSlug)
            }
          >
            {customSelected ? 'Save custom limits' : 'Apply plan'}
          </button>
          <p className="text-xs text-slate-400">
            Need a reusable template?{' '}
            <Link to="/plans" className="text-brand-600 hover:text-brand-700">
              Manage plans
            </Link>
            .
          </p>
        </div>
      </div>

      {/* Active devices */}
      <div className="card mb-8">
        <div className="card-header">
          <h2 className="card-title">Main PC (activation)</h2>
          <span className="badge-brand">{activeDevices.length} bound</span>
        </div>

        {!activeDevices.length ? (
          <EmptyState
            icon={Monitor}
            title="No main PC yet"
            description="Only the shop’s main PC activates this key. Extra tills do not appear here."
          />
        ) : (
          <>
            <div className="table-wrap hidden md:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Device ID</th>
                    <th>Hostname</th>
                    <th>Last validated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDevices.map((d) => (
                    <tr key={d.id}>
                      <td className="font-medium">{d.deviceLabel || '-'}</td>
                      <td>
                        <span className="font-mono text-xs">{d.deviceId.slice(0, 24)}...</span>
                      </td>
                      <td>{d.hostname || '-'}</td>
                      <td className="text-slate-500">
                        {d.lastValidatedAt ? new Date(d.lastValidatedAt).toLocaleString() : '-'}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => handleTransfer(d.deviceId)}
                            disabled={actionLoading}
                            title="Free slot and write a transfer audit record"
                          >
                            Transfer
                          </button>
                          <button
                            type="button"
                            className="btn-danger btn-sm"
                            onClick={() => handleDeactivate(d.deviceId)}
                            disabled={actionLoading}
                            title="Free slot without a transfer audit record"
                          >
                            Deactivate
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 md:hidden">
              {activeDevices.map((d) => (
                <div key={d.id} className="mobile-card">
                  <p className="font-semibold text-slate-900">{d.deviceLabel || 'Unlabeled'}</p>
                  <p className="mt-1 truncate font-mono text-xs text-slate-500">{d.deviceId}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-slate-400">Hostname</p>
                      <p>{d.hostname || '-'}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-400">Last validated</p>
                      <p>{d.lastValidatedAt ? new Date(d.lastValidatedAt).toLocaleDateString() : '-'}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      className="btn-secondary btn-sm flex-1"
                      onClick={() => handleTransfer(d.deviceId)}
                      disabled={actionLoading}
                      title="Free slot and write a transfer audit record"
                    >
                      Transfer
                    </button>
                    <button
                      type="button"
                      className="btn-danger btn-sm flex-1"
                      onClick={() => handleDeactivate(d.deviceId)}
                      disabled={actionLoading}
                      title="Free slot without a transfer audit record"
                    >
                      Deactivate
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* History */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="card-header">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-400" />
              <h2 className="card-title">Events</h2>
            </div>
          </div>
          {!events.length ? (
            <p className="py-6 text-center text-sm text-slate-500">No events yet</p>
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {events.map((e) => (
                  <li key={String(e.id)} className="flex items-center justify-between py-3 text-sm">
                    <span className="capitalize font-medium text-slate-800">
                      {String(e.event_type).replace(/_/g, ' ')}
                    </span>
                    <span className="shrink-0 text-xs text-slate-400">
                      {new Date(String(e.created_at)).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
              <Pagination meta={eventsMeta} onPageChange={setEventsPage} compact />
            </>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-slate-400" />
              <h2 className="card-title">Validation history</h2>
            </div>
          </div>
          {!validations.length ? (
            <p className="py-6 text-center text-sm text-slate-500">No validations yet</p>
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {validations.map((v) => (
                  <li key={String(v.id)} className="flex items-center justify-between gap-2 py-3 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <ResultBadge result={String(v.result)} />
                      <span className="truncate font-mono text-xs text-slate-500">
                        {String(v.device_id).slice(0, 12)}...
                      </span>
                    </div>
                    <span className="shrink-0 text-xs text-slate-400">
                      {new Date(String(v.validated_at)).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
              <Pagination meta={validationsMeta} onPageChange={setValidationsPage} compact />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
