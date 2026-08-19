import { fetchAPI } from './client';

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
