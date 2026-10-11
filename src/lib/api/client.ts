import { ApiError, messageForHttpStatus } from '@/lib/errors';
import { notifyLicenseRequired } from '@/lib/licenseEvents';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const AUTH_STORAGE_KEY = 'pos_auth_user';

let tillDeviceId = '';
let tillDeviceLabel = '';
/** Cached Electron-signed till proof headers (pepper never enters the renderer). */
let tillProofHeaders: Record<string, string> = {};
let tillProofFetchedAt = 0;
let tillProofInflight: Promise<void> | null = null;
const TILL_PROOF_TTL_MS = 60_000;

export function setTillIdentity(deviceId?: string | null, label?: string | null) {
  tillDeviceId = String(deviceId || '').trim();
  tillDeviceLabel = String(label || '').trim().slice(0, 80);
}

export async function refreshTillProofHeaders(force = false): Promise<void> {
  const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
  if (!api?.getTillProofHeaders) return;
  const age = Date.now() - tillProofFetchedAt;
  if (!force && tillProofFetchedAt && age < TILL_PROOF_TTL_MS) return;
  if (tillProofInflight) {
    await tillProofInflight;
    return;
  }
  tillProofInflight = (async () => {
    try {
      const headers = await api.getTillProofHeaders();
      if (headers && typeof headers === 'object') {
        tillProofHeaders = headers as Record<string, string>;
        tillProofFetchedAt = Date.now();
        if (headers['X-Pos-Device-Id']) {
          tillDeviceId = String(headers['X-Pos-Device-Id']);
        }
        if (headers['X-Pos-Device-Label']) {
          tillDeviceLabel = String(headers['X-Pos-Device-Label']).slice(0, 80);
        }
      }
    } catch {
      // Keep last good proof; bare device id still sent as fallback.
    } finally {
      tillProofInflight = null;
    }
  })();
  await tillProofInflight;
}

export function getApiBaseUrl(): string {
  return API_BASE_URL.replace(/\/$/, '');
}

function getSessionToken(): string | null {
  try {
    const saved = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    const token = typeof parsed?.token === 'string' ? parsed.token.trim() : '';
    return token || null;
  } catch {
    return null;
  }
}

export function getAuthHeaders(): HeadersInit {
  const headers: Record<string, string> = {};
  const token = getSessionToken();
  if (token) headers['X-Session-Token'] = token;
  if (Object.keys(tillProofHeaders).length) {
    Object.assign(headers, tillProofHeaders);
  } else {
    if (tillDeviceId) headers['X-Pos-Device-Id'] = tillDeviceId;
    if (tillDeviceLabel) headers['X-Pos-Device-Label'] = tillDeviceLabel;
  }
  return headers;
}

function clearAuthStorage() {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pos-auth-invalid'));
  }
}

/** Shared 401/402 handling for fetchAPI and raw blob/CSV fetches. */
export function handleAuthLicenseStatus(response: Response, endpoint: string) {
  if (response.status === 401) {
    const isAuthAttempt =
      endpoint.startsWith('/auth/login') ||
      endpoint.startsWith('/auth/register') ||
      endpoint.startsWith('/auth/setup');
    // Wrong current-password on profile must not kill the session (server now 403;
    // keep this exclude as defense-in-depth).
    const isPasswordCheck =
      endpoint.startsWith('/auth/password') ||
      endpoint.startsWith('/auth/confirm-cashier') ||
      endpoint.startsWith('/auth/cashier-lookup');
    if (!isAuthAttempt && !isPasswordCheck && getSessionToken()) {
      clearAuthStorage();
    }
  }
  if (response.status === 402) {
    notifyLicenseRequired();
  }
}

export async function fetchAPI(endpoint: string, options: RequestInit = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  await refreshTillProofHeaders();

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError(
      'Cannot reach the server. If this is an extra till, check that the main PC is on and the LAN address is correct. Otherwise start the app/backend and try again.',
      0,
      'NETWORK',
    );
  }

  const contentType = response.headers.get('content-type') || '';
  let data: unknown = {};
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => ({}));
  } else {
    const text = await response.text().catch(() => '');
    data = text ? { error: text.slice(0, 200) } : {};
  }

  handleAuthLicenseStatus(response, endpoint);

  if (!response.ok) {
    const serverMessage =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error?: unknown }).error || '')
        : '';
    const code =
      typeof data === 'object' && data && 'code' in data
        ? String((data as { code?: unknown }).code || '')
        : undefined;
    throw new ApiError(
      messageForHttpStatus(response.status, serverMessage),
      response.status,
      code || undefined,
    );
  }

  return data;
}
