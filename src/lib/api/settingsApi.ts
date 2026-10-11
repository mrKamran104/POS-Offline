import { ApiError, messageForHttpStatus } from '@/lib/errors';
import {
  fetchAPI,
  getApiBaseUrl,
  getAuthHeaders,
  handleAuthLicenseStatus,
  refreshTillProofHeaders,
} from './client';

export const settingsApi = {
  async getAppInfo() {
    return fetchAPI('/app/info');
  },

  async getInvoiceSettings() {
    return fetchAPI('/settings/invoice');
  },

  async updateInvoiceSettings(id: string, updates: {
    companyName?: string;
    address?: string;
    phone?: string;
    email?: string;
    footerText?: string;
    templateConfig?: Record<string, unknown>;
  }) {
    return fetchAPI(`/settings/invoice/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async getAboutSettings() {
    return fetchAPI('/settings/about');
  },

  async updateAboutSettings(id: string, updates: {
    logoUrl?: string | null;
    companyDescription?: string | null;
    additionalInfo?: string | null;
    developerFooterHtml?: string | null;
  }) {
    return fetchAPI(`/settings/about/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async uploadShopLogo(payload: { dataUrl: string; mimeType?: string }) {
    return fetchAPI('/settings/about/logo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }) as Promise<{ logoUrl: string }>;
  },

  async removeShopLogo() {
    return fetchAPI('/settings/about/logo', {
      method: 'DELETE',
    }) as Promise<{ logoUrl: null }>;
  },

  /** Probe FBR DI gateway with draft Settings fields (or saved token/NTN). */
  async testFbrConnection(body?: {
    environment?: 'sandbox' | 'production';
    apiToken?: string;
    sellerNTNCNIC?: string;
    sellerProvince?: string;
    scenarioId?: string;
  }) {
    return fetchAPI('/settings/fbr-test', {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }) as Promise<{ ok: boolean; message?: string; environment?: string; httpStatus?: number }>;
  },

  async fetchShopLogoBlob(): Promise<Blob> {
    const url = `${getApiBaseUrl()}/settings/about/logo`;
    await refreshTillProofHeaders();
    const response = await fetch(url, { headers: getAuthHeaders() });
    handleAuthLicenseStatus(response, '/settings/about/logo');
    if (!response.ok) {
      throw new ApiError(
        messageForHttpStatus(response.status, 'Could not load shop logo'),
        response.status,
      );
    }
    return response.blob();
  },
};
