import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, X, Layers, Power } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, LicensePlan } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Alert } from '@/components/ui/Alert';
import { LoadingState } from '@/components/ui/LoadingState';
import {
  ValidationPeriodPicker,
  clampValidationDays,
} from '@/components/ui/ValidationPeriodPicker';

const emptyForm = {
  name: '',
  slug: '',
  maxDevices: 2,
  validationPeriodDays: 30,
  description: '',
  sortOrder: 100,
};

export default function Plans() {
  const [plans, setPlans] = useState<LicensePlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const load = () => {
    setLoadError('');
    return api
      .plans({ all: true })
      .then(setPlans)
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load plans');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    void load();
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError('');
    setMessage('');
    setShowForm(true);
  };

  const openEdit = (plan: LicensePlan) => {
    setEditingId(plan.id);
    setForm({
      name: plan.name,
      slug: plan.slug,
      maxDevices: plan.maxDevices,
      validationPeriodDays: plan.validationPeriodDays,
      description: plan.description || '',
      sortOrder: plan.sortOrder,
    });
    setError('');
    setMessage('');
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    setMessage('');
    if (!form.name.trim()) {
      setError('Plan name is required');
      return;
    }
    if (!Number.isFinite(form.maxDevices) || form.maxDevices < 1) {
      setError('Max devices must be at least 1');
      return;
    }
    if (form.slug.trim().toLowerCase() === 'custom') {
      setError('Slug “custom” is reserved for per-license Custom plan');
      return;
    }
    setSaving(true);
    try {
      const body: {
        name: string;
        slug?: string;
        maxDevices: number;
        validationPeriodDays: number;
        description?: string;
        sortOrder: number;
      } = {
        name: form.name.trim(),
        maxDevices: Math.round(form.maxDevices),
        validationPeriodDays: clampValidationDays(form.validationPeriodDays),
        description: form.description.trim() || undefined,
        sortOrder: form.sortOrder,
      };
      // Only send slug when non-empty — empty keeps current (edit) or auto-generates (create)
      if (form.slug.trim()) body.slug = form.slug.trim();

      if (editingId) {
        await api.updatePlan(editingId, body);
        setMessage(
          'Plan updated. Linked licenses synced device limit & renewal period template — current valid-until dates are unchanged until you renew each license.'
        );
      } else {
        await api.createPlan(body);
        setMessage('Plan created');
      }
      closeForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save plan');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (plan: LicensePlan) => {
    setError('');
    setMessage('');
    try {
      await api.updatePlan(plan.id, { isActive: !plan.isActive });
      setMessage(plan.isActive ? 'Plan deactivated — hidden from new licenses' : 'Plan activated');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update plan');
    }
  };

  const handleDelete = async (plan: LicensePlan) => {
    if (
      !confirm(
        `Remove plan “${plan.name}”?\n\nIf any licenses use it, the plan will only be deactivated (not deleted).`
      )
    ) {
      return;
    }
    setError('');
    setMessage('');
    try {
      const res = await api.deletePlan(plan.id);
      setMessage(res.message || (res.deactivated ? 'Plan deactivated' : 'Plan deleted'));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete plan');
    }
  };

  if (loading) return <LoadingState label="Loading plans..." />;

  return (
    <div>
      <PageHeader
        title="Plans"
        subtitle="Define device limits and validation windows used when creating licenses"
        action={
          <button type="button" className="btn-primary w-full sm:w-auto" onClick={showForm ? closeForm : openCreate}>
            {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showForm ? 'Cancel' : 'New plan'}
          </button>
        }
      />

      {loadError && (
        <div className="mb-4">
          <Alert type="error">{loadError}</Alert>
        </div>
      )}
      {message && (
        <div className="mb-4">
          <Alert type="success">{message}</Alert>
        </div>
      )}
      {error && !showForm && (
        <div className="mb-4">
          <Alert type="error">{error}</Alert>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="card mb-8 animate-slide-up space-y-5 shadow-glow">
          <div>
            <h2 className="card-title">{editingId ? 'Edit plan' : 'New plan'}</h2>
            <p className="mt-1 text-sm text-slate-500">
              Licenses created with this plan inherit its device limit and validation period.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Display name *</label>
              <input
                className="input"
                placeholder="e.g. Annual Shop"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="label">Slug</label>
              <input
                className="input font-mono text-sm"
                placeholder={editingId ? 'Leave blank to keep current' : 'auto from name'}
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
              />
              <p className="mt-1 text-xs text-slate-400">
                {editingId
                  ? 'Changing the slug also renames it on all licenses using this plan.'
                  : 'Stored on licenses as plan id. Leave blank to auto-generate. Slug “custom” is reserved for per-license Custom plan.'}
              </p>
            </div>
            <div>
              <label className="label">Max devices *</label>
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
            <div>
              <label className="label">Sort order</label>
              <input
                type="number"
                className="input"
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: +e.target.value || 0 })}
              />
            </div>
            <div className="sm:col-span-2">
              <ValidationPeriodPicker
                label="Validation period"
                value={form.validationPeriodDays}
                onChange={(days) => setForm({ ...form, validationPeriodDays: days })}
                id="plan-validation-period"
                hint="Template duration for renewals — not a live “valid until” date for existing licenses."
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Description</label>
              <textarea
                className="input min-h-[72px] resize-y"
                rows={2}
                placeholder="Optional notes for admins"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>

          {error && <Alert type="error">{error}</Alert>}

          <button type="submit" className="btn-primary" disabled={saving}>
            <Layers className="h-4 w-4" />
            {saving ? 'Saving...' : editingId ? 'Save changes' : 'Create plan'}
          </button>
        </form>
      )}

      <div className="card">
        {loadError ? (
          <div className="space-y-3 py-4 text-center">
            <Alert type="error">{loadError}</Alert>
            <button type="button" className="btn-secondary" onClick={() => { setLoading(true); void load(); }}>
              Retry
            </button>
          </div>
        ) : !plans.length ? (
          <EmptyState
            icon={Layers}
            title="No plans yet"
            description="Create a plan to set device limits and validation windows for new licenses."
          />
        ) : (
          <>
            <div className="table-wrap hidden lg:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Devices</th>
                    <th>Validation</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.id} className={p.isActive ? undefined : 'opacity-60'}>
                      <td>
                        <p className="font-medium text-slate-900">{p.name}</p>
                        <p className="font-mono text-xs text-slate-400">{p.slug}</p>
                        {p.description ? (
                          <p className="mt-1 text-xs text-slate-500">{p.description}</p>
                        ) : null}
                      </td>
                      <td className="font-medium">{p.maxDevices}</td>
                      <td>{p.validationPeriodDays} days</td>
                      <td>
                        {p.isActive ? (
                          <span className="badge-brand">Active</span>
                        ) : (
                          <span className="badge-neutral">Inactive</span>
                        )}
                      </td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            className="icon-tip btn-ghost btn-sm"
                            onClick={() => openEdit(p)}
                            title="Edit plan"
                            aria-label={`Edit ${p.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span className="icon-tip-label">Edit plan</span>
                          </button>
                          <button
                            type="button"
                            className="icon-tip btn-ghost btn-sm"
                            onClick={() => handleToggleActive(p)}
                            title={p.isActive ? 'Deactivate plan' : 'Activate plan'}
                            aria-label={p.isActive ? `Deactivate ${p.name}` : `Activate ${p.name}`}
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span className="icon-tip-label">
                              {p.isActive ? 'Deactivate plan' : 'Activate plan'}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="icon-tip btn-ghost btn-sm text-red-600 hover:text-red-700"
                            onClick={() => handleDelete(p)}
                            title="Delete or deactivate plan"
                            aria-label={`Delete ${p.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span className="icon-tip-label">Delete plan</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 lg:hidden">
              {plans.map((p) => (
                <div key={p.id} className={`mobile-card ${p.isActive ? '' : 'opacity-60'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="font-mono text-xs text-slate-400">{p.slug}</p>
                    </div>
                    {p.isActive ? (
                      <span className="badge-brand">Active</span>
                    ) : (
                      <span className="badge-neutral">Inactive</span>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-slate-400">Devices</p>
                      <p className="font-medium text-slate-700">{p.maxDevices}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-400">Validation</p>
                      <p className="font-medium text-slate-700">{p.validationPeriodDays} days</p>
                    </div>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button type="button" className="btn-secondary btn-sm flex-1" onClick={() => openEdit(p)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="icon-tip btn-ghost btn-sm"
                      onClick={() => handleToggleActive(p)}
                      title={p.isActive ? 'Deactivate plan' : 'Activate plan'}
                      aria-label={p.isActive ? `Deactivate ${p.name}` : `Activate ${p.name}`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      <span className="icon-tip-label">
                        {p.isActive ? 'Deactivate plan' : 'Activate plan'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-tip btn-ghost btn-sm text-red-600"
                      onClick={() => handleDelete(p)}
                      title="Delete or deactivate plan"
                      aria-label={`Delete ${p.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="icon-tip-label">Delete plan</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <p className="mt-4 text-sm text-slate-500">
        After saving a plan, use it when{' '}
        <Link to="/licenses" className="font-medium text-brand-600 hover:text-brand-700">
          creating a license
        </Link>
        — device limit and validation days stay locked to that plan.
      </p>
    </div>
  );
}
