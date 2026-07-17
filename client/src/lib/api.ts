const API =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD ? '/api/v1' : 'http://localhost:4000/api/v1');

function getToken() {
  return localStorage.getItem('license_admin_token');
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; admin: { id: string; email: string; fullName: string } }>(
      '/admin/login',
      { method: 'POST', body: JSON.stringify({ email, password }) }
    ),

  dashboard: () =>
    request<{
      stats: { accounts: number; devices: number; activeLicenses: number; expiringSoon: number };
      recentDevices: Device[];
    }>('/admin/dashboard'),

  accounts: () => request<Account[]>('/admin/accounts'),
  createAccount: (body: Partial<Account>) =>
    request<Account>('/admin/accounts', { method: 'POST', body: JSON.stringify(body) }),
  updateAccount: (id: string, body: Partial<Account>) =>
    request<Account>(`/admin/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  devices: (params?: { accountId?: string; status?: string }) => {
    const q = new URLSearchParams();
    if (params?.accountId) q.set('accountId', params.accountId);
    if (params?.status) q.set('status', params.status);
    const qs = q.toString();
    return request<Device[]>(`/admin/devices${qs ? `?${qs}` : ''}`);
  },
  updateDevice: (id: string, body: Partial<Device>) =>
    request<Device>(`/admin/devices/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  licenses: () => request<License[]>('/admin/licenses'),
  issueLicense: (body: { deviceId: string; accountId: string; days?: number; planName?: string }) =>
    request<{ license: License; token: string }>('/admin/licenses/issue', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  revokeLicense: (id: string, reason?: string) =>
    request<License>(`/admin/licenses/${id}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  renewLicense: (id: string, body?: { days?: number; planName?: string; graceDays?: number }) =>
    request<{ license: License & { renewedFrom?: string }; token: string }>(`/admin/licenses/${id}/renew`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),

  getProfile: () =>
    request<AdminProfile>('/admin/me'),
  updateProfile: (body: {
    fullName?: string;
    email?: string;
    currentPassword?: string;
    newPassword?: string;
  }) =>
    request<AdminProfile>('/admin/me', { method: 'PATCH', body: JSON.stringify(body) }),

  auditLogs: () => request<AuditLog[]>('/admin/audit-logs'),
};

export interface Account {
  id: string;
  name: string;
  contactEmail?: string;
  contactPhone?: string;
  maxDevices: number;
  status: string;
  notes?: string;
  deviceCount?: number;
  activeLicenses?: number;
}

export interface Device {
  id: string;
  deviceId: string;
  accountId?: string;
  accountName?: string;
  shopName?: string;
  hostname?: string;
  platform?: string;
  appVersion?: string;
  status: string;
  firstSeenAt?: string;
  lastSeenAt?: string;
}

export interface License {
  id: string;
  accountId: string;
  accountName?: string;
  shopName?: string;
  deviceId: string;
  planName?: string;
  expiresAt: string;
  graceDays?: number;
  revokedAt?: string;
}

export interface AdminProfile {
  id: string;
  email: string;
  fullName?: string;
  createdAt?: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  admin_email?: string;
  created_at: string;
  details?: Record<string, unknown>;
}
