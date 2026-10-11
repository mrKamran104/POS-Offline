import { ApiError, messageForHttpStatus } from '@/lib/errors';
import {
  fetchAPI,
  getApiBaseUrl,
  getAuthHeaders,
  handleAuthLicenseStatus,
  refreshTillProofHeaders,
} from './client';

export const reportsApi = {
  async getStockReport(filter: string = 'all', deadDays?: number, expiryDays?: number) {
    const q = new URLSearchParams();
    q.set('filter', filter);
    if (deadDays != null) q.set('deadDays', String(deadDays));
    if (expiryDays != null) q.set('expiryDays', String(expiryDays));
    return fetchAPI(`/reports/stock?${q}`);
  },

  async getExpiryLossReport(params?: {
    from?: string;
    to?: string;
    productId?: string;
    source?: 'all' | 'disposal' | 'supplier_return' | 'on_shelf';
    tz?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.productId) q.set('productId', params.productId);
    if (params?.source) q.set('source', params.source);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/expiry-loss${s ? `?${s}` : ''}`);
  },

  async getStockLedger(params: { productId: string; from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    q.set('productId', params.productId);
    if (params.from) q.set('from', params.from);
    if (params.to) q.set('to', params.to);
    if (params.tz) q.set('tz', params.tz);
    return fetchAPI(`/reports/stock-ledger?${q}`);
  },

  async getPurchaseReport(params?: { from?: string; to?: string; supplierId?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.supplierId) q.set('supplierId', params.supplierId);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/purchases${s ? `?${s}` : ''}`);
  },

  async getPurchaseReturnsReport(params?: {
    from?: string;
    to?: string;
    supplierId?: string;
    tz?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.supplierId) q.set('supplierId', params.supplierId);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/purchase-returns${s ? `?${s}` : ''}`);
  },

  async getSaleReturnsReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/sale-returns${s ? `?${s}` : ''}`);
  },

  async getSalePurchaseReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/sale-purchase${s ? `?${s}` : ''}`);
  },

  async getProfitLossReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/profit-loss${s ? `?${s}` : ''}`);
  },

  async getTaxRegisterReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/tax-register${s ? `?${s}` : ''}`);
  },

  /**
   * FBR period bill dump (CSV). Server rejects unless Settings FBR is ready.
   * Same date range as Tax Register.
   */
  async downloadFbrSummaryCsv(params?: { from?: string; to?: string; tz?: string }): Promise<{
    blob: Blob;
    filename: string;
    count: number;
    submitted: number;
    pending: number;
    failed: number;
    skipped: number;
    saleTax: number;
    salesTotal: number;
  }> {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    const q = qs.toString();
    await refreshTillProofHeaders();
    const response = await fetch(
      `${getApiBaseUrl()}/reports/fbr-summary/export${q ? `?${q}` : ''}`,
      {
        headers: {
          ...getAuthHeaders(),
        },
      }
    );

    handleAuthLicenseStatus(response, '/reports/fbr-summary/export');

    if (!response.ok) {
      let message = 'FBR export failed';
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
      `fbr-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    const count = Number(response.headers.get('X-Export-Count')) || 0;
    const submitted = Number(response.headers.get('X-Fbr-Submitted')) || 0;
    const pending = Number(response.headers.get('X-Fbr-Pending')) || 0;
    const failed = Number(response.headers.get('X-Fbr-Failed')) || 0;
    const skipped = Number(response.headers.get('X-Fbr-Skipped')) || 0;
    const saleTax = Number(response.headers.get('X-Fbr-Sale-Tax')) || 0;
    const salesTotal = Number(response.headers.get('X-Fbr-Sales-Total')) || 0;
    const blob = await response.blob();
    return {
      blob,
      filename,
      count,
      submitted,
      pending,
      failed,
      skipped,
      saleTax,
      salesTotal,
    };
  },

  async getAuditReport(params?: {
    from?: string;
    to?: string;
    entity?: string;
    action?: string;
    userId?: string;
    userName?: string;
    q?: string;
    limit?: number;
    offset?: number;
    tz?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.entity) q.set('entity', params.entity);
    if (params?.action) q.set('action', params.action);
    if (params?.userId) q.set('userId', params.userId);
    if (params?.userName) q.set('userName', params.userName);
    if (params?.q) q.set('q', params.q);
    if (params?.limit != null) q.set('limit', String(params.limit));
    if (params?.offset != null) q.set('offset', String(params.offset));
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/audit${s ? `?${s}` : ''}`);
  },

  async getItemProfitReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/item-profit${s ? `?${s}` : ''}`);
  },

  async getAgingReport() {
    return fetchAPI('/reports/aging');
  },
};
