import { ApiError, messageForHttpStatus } from '@/lib/errors';
import type { InvoiceItem } from '@/types/pos';
import {
  fetchAPI,
  getApiBaseUrl,
  getAuthHeaders,
  handleAuthLicenseStatus,
  refreshTillProofHeaders,
} from './client';

export const invoicesApi = {
  async getInvoices(params?: {
    q?: string;
    from?: string;
    to?: string;
    tz?: string;
    limit?: number;
    offset?: number;
    paged?: boolean;
  }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    const data = await fetchAPI(`/invoices${q ? `?${q}` : ''}`);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  },

  async getInvoice(id: string) {
    return fetchAPI(`/invoices/${id}`);
  },

  async getInvoicesPage(params?: {
    q?: string;
    from?: string;
    to?: string;
    tz?: string;
    pay?: string;
    fbr?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: unknown[];
    total: number;
    summary?: {
      count: number;
      sales: number;
      discount: number;
      profit: number;
      returnTotal?: number;
      itemsPage?: number;
    };
  }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    if (params?.pay) qs.set('pay', params.pay);
    if (params?.fbr) qs.set('fbr', params.fbr);
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/invoices?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
      summary: data?.summary,
    };
  },

  /** Download Sale Register CSV for all rows matching filters (not just current page). */
  async downloadInvoicesCsv(params?: {
    q?: string;
    from?: string;
    to?: string;
    tz?: string;
    pay?: string;
  }): Promise<{ blob: Blob; filename: string; count: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    if (params?.pay) qs.set('pay', params.pay);
    const q = qs.toString();
    await refreshTillProofHeaders();
    const response = await fetch(`${getApiBaseUrl()}/invoices/export${q ? `?${q}` : ''}`, {
      headers: {
        ...getAuthHeaders(),
      },
    });

    handleAuthLicenseStatus(response, '/invoices/export');

    if (!response.ok) {
      let message = 'Export failed';
      try {
        const data = await response.json();
        message = data.error || message;
      } catch {
        // ignore
      }
      throw new ApiError(messageForHttpStatus(response.status, message), response.status);
    }

    const filename =
      response.headers.get('X-Export-Filename') ||
      `sale-register-${new Date().toISOString().slice(0, 10)}.csv`;
    const count = Number(response.headers.get('X-Export-Count')) || 0;
    const blob = await response.blob();
    return { blob, filename, count };
  },

  async getAnalyticsSummary(params?: {
    from?: string;
    to?: string;
    prevFrom?: string;
    prevTo?: string;
    tz?: string;
    billLimit?: number;
  }) {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.prevFrom) qs.set('prevFrom', params.prevFrom);
    if (params?.prevTo) qs.set('prevTo', params.prevTo);
    if (params?.tz) qs.set('tz', params.tz);
    if (params?.billLimit != null) qs.set('billLimit', String(params.billLimit));
    const s = qs.toString();
    return fetchAPI(`/reports/analytics-summary${s ? `?${s}` : ''}`);
  },

  async getStockInsights(params?: { limit?: number }) {
    const qs = new URLSearchParams();
    if (params?.limit != null) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return fetchAPI(`/reports/stock-insights${s ? `?${s}` : ''}`);
  },

  async getInvoiceCount() {
    return fetchAPI('/invoices/count');
  },

  async verifyManagerPin(pin: string) {
    return fetchAPI('/auth/verify-manager-pin', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    });
  },

  async createInvoice(invoice: {
    customerId?: string;
    customerName: string;
    items: InvoiceItem[];
    subtotal: number;
    discount: number;
    tax?: number;
    total: number;
    profit: number;
    paymentMethod?: string;
    cashAmount?: number;
    cardAmount?: number;
    creditAmount?: number;
    bankAmount?: number;
    chequeAmount?: number;
    jazzcashAmount?: number;
    easypaisaAmount?: number;
    salesman?: string;
    notes?: string;
    managerOverridePin?: string;
  }) {
    return fetchAPI('/invoices', {
      method: 'POST',
      body: JSON.stringify(invoice),
    });
  },

  async deleteInvoice(id: string) {
    return fetchAPI(`/invoices/${id}`, { method: 'DELETE' });
  },

  /** Post / retry FBR Digital Invoicing for an existing sale. */
  async submitInvoiceToFbr(id: string) {
    return fetchAPI(`/invoices/${id}/fbr-submit`, { method: 'POST' });
  },

  async updateInvoice(
    id: string,
    invoice: {
      customerId?: string;
      customerName: string;
      items: InvoiceItem[];
      subtotal: number;
      discount: number;
      tax?: number;
      total: number;
      profit: number;
      paymentMethod?: string;
      cashAmount?: number;
      cardAmount?: number;
      creditAmount?: number;
      bankAmount?: number;
      chequeAmount?: number;
      jazzcashAmount?: number;
      easypaisaAmount?: number;
      salesman?: string;
      notes?: string;
      managerOverridePin?: string;
    }
  ) {
    return fetchAPI(`/invoices/${id}`, {
      method: 'PUT',
      body: JSON.stringify(invoice),
    });
  },
};
