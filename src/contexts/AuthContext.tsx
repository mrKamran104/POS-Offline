import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { parseUserPermissions, type AppRole, type UserPermissions } from '@/lib/permissions';

interface User {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  role: AppRole;
  permissions?: UserPermissions | null;
}

interface AuthContextType {
  user: User | null;
  role: AppRole | null;
  isAdmin: boolean;
  isCashier: boolean;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null }>;
  signOut: () => void;
  updateProfile: (updates: { fullName?: string; avatarUrl?: string }) => Promise<{ error: Error | null }>;
  changePassword: (oldPassword: string, newPassword: string) => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AUTH_STORAGE_KEY = 'pos_auth_user';

function normalizeStoredUser(raw: Record<string, unknown>): User {
  if (raw.role === 'user') {
    raw.role = 'cashier';
  }
  return {
    id: String(raw.id),
    email: String(raw.email),
    fullName: (raw.fullName as string | null) ?? null,
    avatarUrl: (raw.avatarUrl as string | null) ?? null,
    role: raw.role as AppRole,
    permissions: parseUserPermissions(raw.permissions),
  };
}

function mapApiUser(data: Record<string, unknown>): User {
  return {
    id: String(data.id),
    email: String(data.email),
    fullName: (data.fullName as string | null) ?? null,
    avatarUrl: (data.avatarUrl as string | null) ?? null,
    role: data.role as AppRole,
    permissions: parseUserPermissions(data.permissions),
  };
}

function readStoredAuth(): { user: User; token: string } | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const token = typeof parsed.token === 'string' ? parsed.token.trim() : '';
    if (!token || !parsed.id) {
      // Legacy storage (user id only) — force re-login for session tokens
      localStorage.removeItem(AUTH_STORAGE_KEY);
      return null;
    }
    return { user: normalizeStoredUser(parsed), token };
  } catch {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    return null;
  }
}

function persistAuth(nextUser: User, token: string) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ ...nextUser, token }));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      const stored = readStoredAuth();
      if (!stored) {
        if (!cancelled) setLoading(false);
        return;
      }

      // Optimistic UI from storage, then validate token with server
      setUser(stored.user);
      setRole(stored.user.role);

      try {
        const data = await api.me();
        if (cancelled) return;
        const fresh = mapApiUser(data.user);
        setUser(fresh);
        setRole(fresh.role);
        persistAuth(fresh, stored.token);
      } catch {
        if (cancelled) return;
        setUser(null);
        setRole(null);
        localStorage.removeItem(AUTH_STORAGE_KEY);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void boot();

    const onInvalid = () => {
      setUser(null);
      setRole(null);
    };
    window.addEventListener('pos-auth-invalid', onInvalid);
    return () => {
      cancelled = true;
      window.removeEventListener('pos-auth-invalid', onInvalid);
    };
  }, []);

  const persistUser = (nextUser: User, token: string) => {
    setUser(nextUser);
    setRole(nextUser.role);
    persistAuth(nextUser, token);
  };

  const signIn = async (email: string, password: string) => {
    try {
      const data = await api.login(email, password);
      if (!data?.token || !data?.user) {
        return { error: new Error('Login response missing session token') };
      }
      const newUser = mapApiUser(data.user);
      persistUser(newUser, String(data.token));
      return { error: null };
    } catch (error) {
      return { error: new Error(getErrorMessage(error, 'Login failed')) };
    }
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    try {
      const data = await api.register(email, password, fullName, 'cashier');
      if (!data?.token || !data?.user) {
        return { error: new Error('Register response missing session token') };
      }
      const newUser = mapApiUser({ ...data.user, fullName, avatarUrl: null });
      persistUser(newUser, String(data.token));
      return { error: null };
    } catch (error) {
      return { error: new Error(getErrorMessage(error, 'Registration failed')) };
    }
  };

  const signOut = () => {
    void api.logout();
    setUser(null);
    setRole(null);
    localStorage.removeItem(AUTH_STORAGE_KEY);
  };

  const updateProfile = async (updates: { fullName?: string; avatarUrl?: string }) => {
    if (!user) {
      return { error: new Error('Not authenticated') };
    }

    try {
      const data = await api.updateUser(user.id, updates);
      const updatedUser = mapApiUser({ ...user, ...data });
      const token = readStoredAuth()?.token;
      if (!token) {
        return { error: new Error('Session missing — please sign in again') };
      }
      persistUser(updatedUser, token);
      return { error: null };
    } catch (error) {
      return { error: new Error(getErrorMessage(error, 'Failed to update profile')) };
    }
  };

  const changePassword = async (oldPassword: string, newPassword: string) => {
    if (!user) {
      return { error: new Error('Not authenticated') };
    }

    try {
      await api.updatePassword(user.id, oldPassword, newPassword);
      return { error: null };
    } catch (error) {
      return { error: new Error(getErrorMessage(error, 'Failed to change password')) };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        isAdmin: role === 'admin',
        isCashier: role === 'cashier',
        loading,
        signIn,
        signUp,
        signOut,
        updateProfile,
        changePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
