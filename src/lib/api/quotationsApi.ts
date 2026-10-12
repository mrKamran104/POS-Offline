import { fetchAPI } from './client';

export const quotationsApi = {
  async getQuotations(params?: { q?: string; limit?: number; offset?: number; paged?: boolean }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    const data = await fetchAPI(`/quotations${q ? `?${q}` : ''}`);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  },

  async getQuotationsPage(params?: {
    q?: string;
    from?: string;
    to?: string;
    tz?: string;
    status?: 'open' | 'converted' | 'cancelled' | 'all';
    limit?: number;
    offset?: number;
  }): Promise<{
    items: unknown[];
    total: number;
    summary?: {
      openCount: number;
      openValue: number;
      convertedCount: number;
      convertedValue: number;
    };
  }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    qs.set('paged', '1');
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/quotations?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
      summary: data?.summary,
    };
  },

  async getQuotation(id: string) {
    return fetchAPI(`/quotations/${id}`);
  },

  async createQuotation(data: Record<string, unknown>) {
    return fetchAPI('/quotations', { method: 'POST', body: JSON.stringify(data) });
  },

  async updateQuotation(id: string, data: Record<string, unknown>) {
    return fetchAPI(`/quotations/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },

  async deleteQuotation(id: string) {
    return fetchAPI(`/quotations/${id}`, { method: 'DELETE' });
  },

  async convertQuotation(
    id: string,
    body: {
      paymentMethod?: string;
      cashAmount?: number;
      cardAmount?: number;
      creditAmount?: number;
      bankAmount?: number;
      chequeAmount?: number;
      jazzcashAmount?: number;
      easypaisaAmount?: number;
    } = {}
  ) {
    return fetchAPI(`/quotations/${id}/convert`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  // Price list
  async updatePriceList(updates: {
    productId: string;
    costPrice?: number;
    sellingPrice?: number;
    wholesalePrice?: number;
  }[]) {
    return fetchAPI('/price-list', { method: 'PUT', body: JSON.stringify({ updates }) });
  },
};
