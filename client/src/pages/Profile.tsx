import { useEffect, useState } from 'react';
import { User, Lock, Mail } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingState } from '@/components/ui/LoadingState';
import { Alert } from '@/components/ui/Alert';

export default function Profile() {
  const { login, updateEmail } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [originalEmail, setOriginalEmail] = useState('');
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const loadProfile = () => {
    setLoading(true);
    setLoadError('');
    return api
      .getProfile()
      .then((profile) => {
        setForm((prev) => ({
          ...prev,
          fullName: profile.fullName || '',
          email: profile.email,
        }));
        setOriginalEmail(profile.email);
        setLoaded(true);
      })
      .catch((err) => {
        setLoaded(false);
        setLoadError(err instanceof Error ? err.message : 'Failed to load profile');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    void loadProfile();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!loaded || !form.email.trim()) {
      setError('Profile is not loaded yet. Refresh and try again.');
      return;
    }

    const emailChanging =
      form.email.trim().toLowerCase() !== originalEmail.trim().toLowerCase();

    if (emailChanging && !form.currentPassword) {
      setError('Current password is required to change email');
      return;
    }

    if (form.newPassword || form.confirmPassword) {
      if (!form.currentPassword) {
        setError('Current password is required to set a new password');
        return;
      }
      if (!form.newPassword) {
        setError('Enter a new password');
        return;
      }
      if (form.newPassword.length < 12) {
        setError('New password must be at least 12 characters');
        return;
      }
      if (form.newPassword !== form.confirmPassword) {
        setError('New passwords do not match');
        return;
      }
    }

    setSaving(true);
    try {
      const body: {
        fullName?: string;
        email?: string;
        currentPassword?: string;
        newPassword?: string;
      } = {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
      };

      if (form.newPassword || emailChanging) {
        body.currentPassword = form.currentPassword;
      }
      if (form.newPassword) {
        body.newPassword = form.newPassword;
      }

      const updated = await api.updateProfile(body);
      if (updated.token) {
        login(updated.token, updated.email);
      } else {
        updateEmail(updated.email);
      }
      setOriginalEmail(updated.email);
      setForm((prev) => ({
        ...prev,
        fullName: updated.fullName || '',
        email: updated.email,
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      }));
      setSuccess('Profile updated successfully');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="Loading profile..." />;

  if (loadError || !loaded) {
    return (
      <div className="max-w-2xl space-y-4">
        <PageHeader title="Profile" subtitle="Manage your admin account settings" />
        <Alert type="error">{loadError || 'Failed to load profile'}</Alert>
        <button type="button" className="btn-secondary" onClick={() => void loadProfile()}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Profile"
        subtitle="Manage your admin account settings"
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="card space-y-4">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-semibold text-slate-900">Account information</h2>
              <p className="text-sm text-slate-500">Update your name and email</p>
            </div>
          </div>

          <div>
            <label className="label">Full name</label>
            <input
              className="input"
              placeholder="Your name"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            />
          </div>

          <div>
            <label className="label">Email address</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                className="input pl-10"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
            </div>
          </div>
        </div>

        <div className="card space-y-4">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-semibold text-slate-900">Change password</h2>
              <p className="text-sm text-slate-500">
                Leave blank to keep current password (min 12 characters when changing)
              </p>
            </div>
          </div>

          <div>
            <label className="label">Current password</label>
            <input
              type="password"
              className="input"
              value={form.currentPassword}
              onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
              autoComplete="current-password"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">New password</label>
              <input
                type="password"
                className="input"
                value={form.newPassword}
                onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
                autoComplete="new-password"
                minLength={8}
              />
            </div>
            <div>
              <label className="label">Confirm new password</label>
              <input
                type="password"
                className="input"
                value={form.confirmPassword}
                onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                autoComplete="new-password"
                minLength={8}
              />
            </div>
          </div>
        </div>

        {error && <Alert type="error">{error}</Alert>}
        {success && <Alert type="success">{success}</Alert>}

        <button type="submit" className="btn-primary w-full sm:w-auto" disabled={saving}>
          {saving ? 'Saving...' : 'Save changes'}
        </button>
      </form>
    </div>
  );
}
