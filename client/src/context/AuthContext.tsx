import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';

interface AuthState {
  token: string | null;
  email: string | null;
  login: (token: string, email: string) => void;
  updateEmail: (email: string) => void;
  logout: () => void;
  ready: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const t = localStorage.getItem('license_admin_token');
      const e = localStorage.getItem('license_admin_email');

      if (!t) {
        if (!cancelled) {
          setToken(null);
          setEmail(null);
          setReady(true);
        }
        return;
      }

      try {
        const profile = await api.getProfile();
        if (cancelled) return;
        setToken(t);
        setEmail(profile.email || e);
        if (profile.email) {
          localStorage.setItem('license_admin_email', profile.email);
        }
      } catch (err) {
        if (cancelled) return;
        // Only drop the session on auth failure - keep token on network/cold-start errors
        if (err instanceof ApiError && err.status === 401) {
          localStorage.removeItem('license_admin_token');
          localStorage.removeItem('license_admin_email');
          setToken(null);
          setEmail(null);
        } else {
          setToken(t);
          setEmail(e);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = (t: string, em: string) => {
    localStorage.setItem('license_admin_token', t);
    localStorage.setItem('license_admin_email', em);
    setToken(t);
    setEmail(em);
  };

  const updateEmail = (em: string) => {
    localStorage.setItem('license_admin_email', em);
    setEmail(em);
  };

  const logout = () => {
    localStorage.removeItem('license_admin_token');
    localStorage.removeItem('license_admin_email');
    setToken(null);
    setEmail(null);
  };

  return (
    <AuthContext.Provider value={{ token, email, login, updateEmail, logout, ready }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside provider');
  return ctx;
}
