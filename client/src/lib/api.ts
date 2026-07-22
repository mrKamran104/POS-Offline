const API =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD ? '/api/v1' : 'http://localhost:4000/api/v1');

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function getToken() {
  return localStorage.getItem('license_admin_token');
}

function clearSession() {
  localStorage.removeItem('license_admin_token');
  localStorage.removeItem('license_admin_email');
}

function redirectToLogin() {
  if (typeof window === 'undefined') return;
  if (window.location.pathname.startsWith('/login')) return;
  const params = new URLSearchParams({ reason: 'session' });
  window.location.assign(`/login?${params.toString()}`);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { ...options, headers });
  } catch {
    throw new ApiError('Network error. Check your connection and try again.', 0);
  }

  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && !path.includes('/admin/login')) {
    // Session/auth failures only — business 401s should not be returned from /admin/me etc.
    clearSession();
    redirectToLogin();
    throw new ApiError(data.error || 'Session expired. Please sign in again.', 401);
  }

  if (!res.ok) {
    throw new ApiError(data.error || res.statusText || 'Request failed', res.status);
  }

  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; admin: { id: string; email: string; fullName: string } }>(
      '/admin/login',
      { method: 'POST', body: JSON.stringify({ email, password }) }
    ),

  getProfile: () => request<AdminProfile>('/admin/me'),
  updateProfile: (body: {
    fullName?: string;
    email?: string;
    currentPassword?: string;
    newPassword?: string;
  }) => request<AdminProfile>('/admin/me', { method: 'PATCH', body: JSON.stringify(body) }),

  dashboard: (params?: { page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return request<{
      stats: {
        totalLicenses: number;
        activeLicenses: number;
        blockedLicenses: number;
        expiringSoon: number;
        activeDevices: number;
      };
      recentEvents: Paginated<LicenseEvent>;
    }>(`/admin/dashboard${qs ? `?${qs}` : ''}`);
  },

  plans: (params?: { all?: boolean }) => {
    const q = params?.all ? '?all=1' : '';
    return request<LicensePlan[]>(`/admin/plans${q}`);
  },
  createPlan: (body: CreatePlanBody) =>
    request<LicensePlan>('/admin/plans', { method: 'POST', body: JSON.stringify(body) }),
  updatePlan: (id: string, body: Partial<CreatePlanBody> & { isActive?: boolean }) =>
    request<LicensePlan>(`/admin/plans/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deletePlan: (id: string) =>
    request<LicensePlan & { message?: string; deactivated?: boolean }>(`/admin/plans/${id}`, {
      method: 'DELETE',
    }),

  licenses: (params?: { page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return request<Paginated<License>>(`/admin/licenses${qs ? `?${qs}` : ''}`);
  },
  getLicense: (
    id: string,
    params?: {
      eventsPage?: number;
      validationsPage?: number;
      transfersPage?: number;
      eventsLimit?: number;
      validationsLimit?: number;
      transfersLimit?: number;
    }
  ) => {
    const q = new URLSearchParams();
    if (params?.eventsPage) q.set('eventsPage', String(params.eventsPage));
    if (params?.validationsPage) q.set('validationsPage', String(params.validationsPage));
    if (params?.transfersPage) q.set('transfersPage', String(params.transfersPage));
    if (params?.eventsLimit) q.set('eventsLimit', String(params.eventsLimit));
    if (params?.validationsLimit) q.set('validationsLimit', String(params.validationsLimit));
    if (params?.transfersLimit) q.set('transfersLimit', String(params.transfersLimit));
    const qs = q.toString();
    return request<{
      license: License;
      devices: LicenseDevice[];
      events: Paginated<Record<string, unknown>>;
      validationHistory: Paginated<Record<string, unknown>>;
      transfers: Paginated<Record<string, unknown>>;
    }>(`/admin/licenses/${id}${qs ? `?${qs}` : ''}`);
  },
  createLicense: (body: CreateLicenseBody) =>
    request<License>('/admin/licenses', { method: 'POST', body: JSON.stringify(body) }),
  updateLicense: (id: string, body: UpdateLicenseBody) =>
    request<License>(`/admin/licenses/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  renewLicense: (id: string, body?: { days?: number; notes?: string }) =>
    request<{ license: License; message: string }>(`/admin/licenses/${id}/renew`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),
  blockLicense: (id: string, reason?: string) =>
    request<License>(`/admin/licenses/${id}/block`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  unblockLicense: (id: string) =>
    request<License>(`/admin/licenses/${id}/unblock`, { method: 'POST', body: JSON.stringify({}) }),
  transferDevice: (licenseId: string, oldDeviceId: string, reason?: string) =>
    request<{ success: boolean; message: string; activeDevices: number }>(
      `/admin/licenses/${licenseId}/transfer-device`,
      { method: 'POST', body: JSON.stringify({ oldDeviceId, reason }) }
    ),
  deactivateDevice: (licenseId: string, deviceId: string, reason?: string) =>
    request<{ success: boolean; activeDevices: number }>(
      `/admin/licenses/${licenseId}/devices/${deviceId}/deactivate`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    ),

  devices: (params?: { licenseId?: string; status?: string; page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.licenseId) q.set('licenseId', params.licenseId);
    if (params?.status) q.set('status', params.status);
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return request<Paginated<LicenseDevice>>(`/admin/devices${qs ? `?${qs}` : ''}`);
  },

  auditLogs: (params?: { page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return request<Paginated<AuditLog>>(`/admin/audit-logs${qs ? `?${qs}` : ''}`);
  },
};

export interface Paginated<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface CreateLicenseBody {
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  planName: string;
  /** Required when planName is "custom" */
  maxDevices?: number;
  /** Required when planName is "custom" */
  validationPeriodDays?: number;
  notes?: string;
}

export interface UpdateLicenseBody {
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  /** Named plan locks limits; "custom" uses maxDevices + validationPeriodDays */
  planName?: string;
  maxDevices?: number;
  validationPeriodDays?: number;
  notes?: string;
}

/** Per-license override — not a Plans-page template */
export const CUSTOM_PLAN_SLUG = 'custom';

export function isCustomPlan(slug?: string | null) {
  return String(slug || '').trim().toLowerCase() === CUSTOM_PLAN_SLUG;
}

export interface CreatePlanBody {
  name: string;
  slug?: string;
  maxDevices: number;
  validationPeriodDays: number;
  description?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface LicensePlan {
  id: string;
  slug: string;
  name: string;
  maxDevices: number;
  validationPeriodDays: number;
  description?: string;
  isActive: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface License {
  id: string;
  licenseKey: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  planName: string;
  planDisplayName?: string;
  isCustomPlan?: boolean;
  maxDevices: number;
  validationPeriodDays: number;
  currentValidationUntil: string;
  status: string;
  blockedAt?: string;
  blockedReason?: string;
  notes?: string;
  firstActivatedAt?: string;
  activeDeviceCount?: number;
  createdAt?: string;
  tokenEpoch?: number;
}

export interface LicenseDevice {
  id: string;
  licenseId: string;
  deviceId: string;
  fingerprintHash?: string;
  deviceLabel?: string;
  hostname?: string;
  platform?: string;
  appVersion?: string;
  status: string;
  activatedAt?: string;
  deactivatedAt?: string;
  lastSeenAt?: string;
  lastValidatedAt?: string;
  licenseKey?: string;
  customerName?: string;
  planName?: string;
  maxDevices?: number;
}

export interface LicenseEvent {
  id: string;
  eventType: string;
  licenseKey?: string;
  customerName?: string;
  deviceId?: string;
  createdAt: string;
  details?: Record<string, unknown>;
}

export interface AdminProfile {
  id: string;
  email: string;
  fullName?: string;
  createdAt?: string;
  /** Present when email changed — client should replace the session JWT */
  token?: string;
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
