import { fetchAPI } from './client';

export const authApi = {
  // Auth
  async adminExists() {
    return fetchAPI('/auth/admin-exists');
  },

  async login(email: string, password: string) {
    return fetchAPI('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  async register(email: string, password: string, fullName: string, role: string = 'cashier') {
    return fetchAPI('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, fullName, role }),
    });
  },

  async setup(payload: {
    email: string;
    password: string;
    fullName: string;
    companyName: string;
    phone?: string;
    address?: string;
    shopEmail?: string;
    currencySymbol?: string;
    timezone?: string;
    shopType?: string;
  }) {
    return fetchAPI('/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }) as Promise<{
      user: Record<string, unknown>;
      token: string;
      expiresAt?: string;
      loginAt?: string | null;
    }>;
  },

  async me() {
    return fetchAPI('/auth/me');
  },

  async logout() {
    try {
      return await fetchAPI('/auth/logout', { method: 'POST' });
    } catch {
      return { message: 'Logged out' };
    }
  },

  async updatePassword(userId: string, currentPassword: string, newPassword: string) {
    return fetchAPI(`/auth/password/${userId}`, {
      method: 'PUT',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  // Users
  async getUsers() {
    return fetchAPI('/users');
  },

  async getUser(id: string) {
    return fetchAPI(`/users/${id}`);
  },

  async updateUser(id: string, updates: { fullName?: string; avatarUrl?: string; role?: string }) {
    return fetchAPI(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async updateUserPermissions(id: string, permissions: { pages: string[]; actions: string[] }) {
    return fetchAPI(`/users/${id}/permissions`, {
      method: 'PUT',
      body: JSON.stringify(permissions),
    });
  },

  async deleteUser(id: string) {
    return fetchAPI(`/users/${id}`, { method: 'DELETE' });
  },
};
