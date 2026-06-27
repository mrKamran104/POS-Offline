import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { api } from '@/lib/api';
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const savedAuth = localStorage.getItem(AUTH_STORAGE_KEY);
    if (savedAuth) {
      try {
        const savedUser = normalizeStoredUser(JSON.parse(savedAuth));
        setUser(savedUser);
        setRole(savedUser.role);
      } catch {
        localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    }
    setLoading(false);
  }, []);

  const persistUser = (nextUser: User) => {
    setUser(nextUser);
    setRole(nextUser.role);
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextUser));
  };

  const signIn = async (email: string, password: string) => {
    try {
      const data = await api.login(email, password);
      const newUser = mapApiUser(data.user);
      persistUser(newUser);
      return { error: null };
    } catch (error) {
      return { error: error as Error };
    }
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    try {
      const data = await api.register(email, password, fullName, 'cashier');
      const newUser = mapApiUser({ ...data.user, fullName, avatarUrl: null });
      persistUser(newUser);
      return { error: null };
    } catch (error) {
      return { error: error as Error };
    }
  };

  const signOut = () => {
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
      persistUser(updatedUser);
      return { error: null };
    } catch (error) {
      return { error: error as Error };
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
      return { error: error as Error };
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
