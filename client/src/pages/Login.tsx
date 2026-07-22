import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { Shield, Mail, Lock, ArrowRight } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Alert } from '@/components/ui/Alert';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, token, ready } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionNotice = useMemo(
    () =>
      searchParams.get('reason') === 'session'
        ? 'Your session expired. Please sign in again.'
        : '',
    [searchParams]
  );

  if (ready && token) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(email, password);
      login(res.token, res.admin.email);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen min-h-[100dvh]">
      {/* Brand panel - hidden on small mobile */}
      <div className="relative hidden w-1/2 overflow-hidden bg-surface-sidebar lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-brand-600/30 via-transparent to-transparent" />
        <div className="absolute -right-20 -top-20 h-72 w-72 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="absolute -bottom-20 -left-20 h-72 w-72 rounded-full bg-violet-500/20 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 shadow-glow">
            <Shield className="h-6 w-6 text-white" />
          </div>
          <div>
            <p className="text-lg font-bold text-white">Payilo License</p>
            <p className="text-sm text-slate-400">Commercial licensing platform</p>
          </div>
        </div>

        <div className="relative space-y-6">
          <h2 className="text-3xl font-bold leading-tight text-white">
            Manage licenses,<br />devices & renewals
          </h2>
          <p className="max-w-md text-slate-400">
            Create license keys, approve renewals, monitor activations, and control device limits - all from one dashboard.
          </p>
          <div className="flex flex-wrap gap-3">
            {['Multi-device plans', 'Offline validation', 'RSA signed tokens'].map((tag) => (
              <span key={tag} className="rounded-full bg-slate-800/80 px-3 py-1 text-xs text-slate-300 ring-1 ring-slate-700">
                {tag}
              </span>
            ))}
          </div>
        </div>

        <p className="relative text-xs text-slate-500">© Payilo POS | License Platform v2</p>
      </div>

      {/* Form panel */}
      <div className="flex flex-1 flex-col items-center justify-center bg-surface-muted p-4 sm:p-8">
        <div className="mb-8 flex items-center gap-3 lg:hidden">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600">
            <Shield className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="font-bold text-slate-900">Payilo License</p>
            <p className="text-xs text-slate-500">Admin sign in</p>
          </div>
        </div>

        <div className="w-full max-w-md">
          <div className="card shadow-glow">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back</h1>
            <p className="mt-1 text-sm text-slate-500">Sign in to your admin account</p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="label" htmlFor="email">Email address</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="email"
                    type="email"
                    className="input pl-10"
                    placeholder="admin@payilo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>
              </div>

              <div>
                <label className="label" htmlFor="password">Password</label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="password"
                    type="password"
                    className="input pl-10"
                    placeholder="********"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                  />
                </div>
              </div>

              {sessionNotice && !error && <Alert type="error">{sessionNotice}</Alert>}
              {error && <Alert type="error">{error}</Alert>}

              <button type="submit" className="btn-primary w-full" disabled={loading}>
                {loading ? 'Signing in...' : (
                  <>
                    Sign in
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
