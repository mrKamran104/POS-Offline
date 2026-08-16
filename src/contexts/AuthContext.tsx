import React, { useCallback, useEffect, useState, ReactNode } from 'react';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { parseUserPermissions, type AppRole } from '@/lib/permissions';
import { AuthContext, type AuthUser } from '@/contexts/authContextBase';

export { useAuth } from '@/contexts/authContextBase';
export type { AuthUser } from '@/contexts/authContextBase';

const AUTH_STORAGE_KEY = 'pos_auth_user';

function normalizeStoredUser(raw: Record<string, unknown>): AuthUser {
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
    userCode: raw.userCode != null ? String(raw.userCode) : null,
    billPinConfigured: Boolean(raw.billPinConfigured),
  };
}

function mapApiUser(data: Record<string, unknown>): AuthUser {
  const roleRaw = data.role === 'user' ? 'cashier' : data.role;
  return {
    id: String(data.id),
    email: String(data.email),
    fullName: (data.fullName as string | null) ?? null,
    avatarUrl: (data.avatarUrl as string | null) ?? null,
    role: roleRaw as AppRole,
    permissions: parseUserPermissions(data.permissions),
    userCode: data.userCode != null ? String(data.userCode) : null,
    billPinConfigured: Boolean(data.billPinConfigured),
  };
}

function readLoginAt(raw: Record<string, unknown>): string | null {
  const v = raw.loginAt;
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function readStoredAuth(): { user: AuthUser; token: string; loginAt: string | null } | null {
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
    return {
      user: normalizeStoredUser(parsed),
      token,
      loginAt: readLoginAt(parsed),
    };
  } catch {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    return null;
  }
}

function persistAuth(nextUser: AuthUser, token: string, loginAt: string | null) {
  localStorage.setItem(
    AUTH_STORAGE_KEY,
    JSON.stringify({ ...nextUser, token, loginAt: loginAt || undefined })
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [loginAt, setLoginAt] = useState<string | null>(null);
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
      setLoginAt(stored.loginAt);

      try {
        const data = await api.me();
        if (cancelled) return;
        const fresh = mapApiUser(data.user);
        const nextLoginAt =
          (typeof data.loginAt === 'string' && data.loginAt) || stored.loginAt || null;
        setUser(fresh);
        setRole(fresh.role);
        setLoginAt(nextLoginAt);
        persistAuth(fresh, stored.token, nextLoginAt);
      } catch {
        if (cancelled) return;
        setUser(null);
        setRole(null);
        setLoginAt(null);
        localStorage.removeItem(AUTH_STORAGE_KEY);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void boot();

    const onInvalid = () => {
      setUser(null);
      setRole(null);
      setLoginAt(null);
    };
    window.addEventListener('pos-auth-invalid', onInvalid);
    return () => {
      cancelled = true;
      window.removeEventListener('pos-auth-invalid', onInvalid);
    };
  }, []);

  const persistUser = (nextUser: AuthUser, token: string, nextLoginAt: string | null) => {
    setUser(nextUser);
    setRole(nextUser.role);
    setLoginAt(nextLoginAt);
    persistAuth(nextUser, token, nextLoginAt);
  };

  const signIn = async (email: string, password: string) => {
    try {
      const data = await api.login(email, password);
      if (!data?.token || !data?.user) {
        return { error: new Error('Login response missing session token') };
      }
      const newUser = mapApiUser(data.user);
      const nextLoginAt =
        (typeof data.loginAt === 'string' && data.loginAt) || new Date().toISOString();
      persistUser(newUser, String(data.token), nextLoginAt);
      return { error: null };
    } catch (error) {
      return { error: new Error(getErrorMessage(error, 'Login failed')) };
    }
  };

  const acceptSession = (data: {
    user: Record<string, unknown>;
    token: string;
    loginAt?: string | null;
  }) => {
    try {
      const token = String(data?.token || '').trim();
      if (!token || !data?.user) {
        return { error: new Error('Session response missing token or user') };
      }
      const newUser = mapApiUser(data.user);
      const nextLoginAt =
        (typeof data.loginAt === 'string' && data.loginAt) || new Date().toISOString();
      persistUser(newUser, token, nextLoginAt);
      return { error: null };
    } catch (error) {
      return { error: new Error(getErrorMessage(error, 'Could not start session')) };
    }
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    try {
      const data = await api.register(email, password, fullName, 'cashier');
      if (!data?.user) {
        return { error: new Error('Register response missing user') };
      }
      // Admin-created cashiers no longer receive a session token.
      if (!data?.token) {
        return { error: null };
      }
      const newUser = mapApiUser({ ...data.user, fullName, avatarUrl: null });
      const nextLoginAt =
        (typeof data.loginAt === 'string' && data.loginAt) || new Date().toISOString();
      persistUser(newUser, String(data.token), nextLoginAt);
      return { error: null };
    } catch (error) {
      return { error: new Error(getErrorMessage(error, 'Registration failed')) };
    }
  };

  const signOut = async () => {
    try {
      await api.logout();
    } catch {
      // Still clear local session even if revoke fails (offline / already expired).
    }
    setUser(null);
    setRole(null);
    setLoginAt(null);
    localStorage.removeItem(AUTH_STORAGE_KEY);
  };

  const updateProfile = async (updates: { fullName?: string; avatarUrl?: string }) => {
    if (!user) {
      return { error: new Error('Not authenticated') };
    }

    try {
      const data = await api.updateUser(user.id, updates);
      const updatedUser = mapApiUser({ ...user, ...data });
      const stored = readStoredAuth();
      if (!stored?.token) {
        return { error: new Error('Session missing — please sign in again') };
      }
      persistUser(updatedUser, stored.token, stored.loginAt ?? loginAt);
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

  const refreshUser = useCallback(async () => {
    const stored = readStoredAuth();
    if (!stored?.token) return;
    try {
      const data = await api.me();
      const fresh = mapApiUser(data.user);
      const nextLoginAt =
        (typeof data.loginAt === 'string' && data.loginAt) || stored.loginAt || null;
      setUser(fresh);
      setRole(fresh.role);
      persistAuth(fresh, stored.token, nextLoginAt);
    } catch {
      // Keep the current session if a refresh fails (offline / blip).
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        loginAt,
        isAdmin: role === 'admin',
        isCashier: role === 'cashier',
        loading,
        signIn,
        acceptSession,
        signUp,
        signOut,
        updateProfile,
        changePassword,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
