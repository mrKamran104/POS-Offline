import { fetchAPI } from './client';

export const stockApi = {
  async getStockAdjustments(params?: {
    q?: string;
    reason?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
    paged?: boolean;
  }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.reason) qs.set('reason', params.reason);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    const data = await fetchAPI(`/stock-adjustments${q ? `?${q}` : ''}`);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  },

  async getStockAdjustmentsPage(params?: {
    q?: string;
    reason?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.reason) qs.set('reason', params.reason);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    qs.set('paged', '1');
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/stock-adjustments?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
    };
  },

  async createStockAdjustment(data: {
    productId: string;
    quantityDelta?: number;
    looseQtyDelta?: number;
    reason?: string;
    notes?: string;
    batchId?: string;
    expiryDate?: string;
    batchNo?: string;
  }) {
    return fetchAPI('/stock-adjustments', { method: 'POST', body: JSON.stringify(data) });
  },

  /** Expired disposal — server sets fromDisposal. */
  async createStockDisposal(data: {
    productId: string;
    quantityDelta?: number;
    looseQtyDelta?: number;
    notes?: string;
    batchId?: string;
  }) {
    return fetchAPI('/stock-adjustments/disposal', { method: 'POST', body: JSON.stringify(data) });
  },

  async createStockAdjustmentsBulk(
    adjustments: {
      productId: string;
      quantityDelta?: number;
      looseQtyDelta?: number;
      reason?: string;
      notes?: string;
      batchId?: string;
      expiryDate?: string;
      batchNo?: string;
    }[]
  ) {
    return fetchAPI('/stock-adjustments/bulk', {
      method: 'POST',
      body: JSON.stringify({ adjustments }),
    });
  },

  async deleteStockAdjustment(id: string) {
    return fetchAPI(`/stock-adjustments/${id}`, { method: 'DELETE' });
  },
};
