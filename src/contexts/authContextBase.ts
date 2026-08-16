import { createContext, useContext } from 'react';

/**
 * Keep this module free of permissions/api imports so HMR of those files
 * does not recreate the auth context (same pattern as invoiceSettingsContextBase).
 */
export type AuthUser = {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  role: 'admin' | 'cashier';
  permissions?: unknown;
  userCode?: string | null;
  billPinConfigured?: boolean;
};

export interface AuthContextType {
  user: AuthUser | null;
  role: AuthUser['role'] | null;
  loginAt: string | null;
  isAdmin: boolean;
  isCashier: boolean;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  acceptSession: (data: {
    user: Record<string, unknown>;
    token: string;
    loginAt?: string | null;
  }) => { error: Error | null };
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null }>;
  signOut: () => void | Promise<void>;
  updateProfile: (updates: { fullName?: string; avatarUrl?: string }) => Promise<{ error: Error | null }>;
  changePassword: (oldPassword: string, newPassword: string) => Promise<{ error: Error | null }>;
  refreshUser: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
