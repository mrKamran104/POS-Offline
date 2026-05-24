import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { initDatabase, dbApi, simpleHash, DbUser } from '@/lib/database';

type AppRole = 'admin' | 'user';

interface User {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
}

interface AuthContextType {
  user: User | null;
  role: AppRole | null;
  isAdmin: boolean;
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
    const init = async () => {
      try {
        await initDatabase();

        const savedAuth = localStorage.getItem(AUTH_STORAGE_KEY);
        if (savedAuth) {
          try {
            const savedUser = JSON.parse(savedAuth);
            const dbUser = await dbApi.getUserById(savedUser.id);
            if (dbUser) {
              setUser({
                id: dbUser.id,
                email: dbUser.email,
                fullName: dbUser.full_name,
                avatarUrl: dbUser.avatar_url,
              });
              setRole(dbUser.role as AppRole);
            } else {
              localStorage.removeItem(AUTH_STORAGE_KEY);
            }
          } catch {
            localStorage.removeItem(AUTH_STORAGE_KEY);
          }
        }
      } catch (error) {
        console.error('Failed to initialize database:', error);
      } finally {
        setLoading(false);
      }
    };

    init();
  }, []);

  const signIn = async (email: string, password: string) => {
    try {
      await initDatabase();
      const dbUser = await dbApi.checkPassword(email, password);

      if (!dbUser) {
        return { error: new Error('Invalid email or password') };
      }

      const newUser: User = {
        id: dbUser.id,
        email: dbUser.email,
        fullName: dbUser.full_name,
        avatarUrl: dbUser.avatar_url,
      };

      setUser(newUser);
      setRole(dbUser.role as AppRole);
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(newUser));

      return { error: null };
    } catch (error) {
      return { error: error as Error };
    }
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    try {
      await initDatabase();

      const existingUser = await dbApi.getUserByEmail(email);
      if (existingUser) {
        return { error: new Error('User with this email already exists') };
      }

      const dbUser = await dbApi.createUser(email, password, fullName, 'user');

      const newUser: User = {
        id: dbUser.id,
        email: dbUser.email,
        fullName: dbUser.full_name,
        avatarUrl: dbUser.avatar_url,
      };

      setUser(newUser);
      setRole('user');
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
      await dbApi.updateUser(user.id, {
        full_name: updates.fullName,
        avatar_url: updates.avatarUrl,
      });

      const updatedUser = { ...user, ...updates };
      setUser(updatedUser);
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
      const dbUser = await dbApi.getUserById(user.id);
      if (!dbUser) {
        return { error: new Error('User not found') };
      }

      const oldHash = simpleHash(oldPassword);
      if (dbUser.password_hash !== oldHash) {
        return { error: new Error('Current password is incorrect') };
      }

      const newHash = simpleHash(newPassword);
      await dbApi.updateUser(user.id, { password_hash: newHash });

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
