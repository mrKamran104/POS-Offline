import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { api } from '@/lib/api';

type AppRole = 'admin' | 'cashier';

interface User {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  role: AppRole;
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const savedAuth = localStorage.getItem(AUTH_STORAGE_KEY);
    if (savedAuth) {
      try {
        const savedUser = JSON.parse(savedAuth);
        if (savedUser.role === 'user') {
          savedUser.role = 'cashier';
        }
        setUser(savedUser);
        setRole(savedUser.role);
      } catch {
        localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    }
    setLoading(false);
  }, []);

  const signIn = async (email: string, password: string) => {
    try {
      const data = await api.login(email, password);

      const newUser: User = {
        id: data.user.id,
        email: data.user.email,
        fullName: data.user.fullName,
        avatarUrl: data.user.avatarUrl,
        role: data.user.role,
      };

      setUser(newUser);
      setRole(data.user.role);
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(newUser));

      return { error: null };
    } catch (error) {
      return { error: error as Error };
    }
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    try {
      const data = await api.register(email, password, fullName, 'cashier');

      const newUser: User = {
        id: data.user.id,
        email: data.user.email,
        fullName: data.user.fullName,
        avatarUrl: null,
        role: 'cashier',
      };

      setUser(newUser);
      setRole('cashier');
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(newUser));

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

      const updatedUser: User = {
        ...user,
        fullName: data.fullName ?? user.fullName,
        avatarUrl: data.avatarUrl ?? user.avatarUrl,
        role: data.role ?? user.role,
      };
      setUser(updatedUser);
      setRole(updatedUser.role);
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(updatedUser));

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
