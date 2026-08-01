import type { ProductReturn } from '@/types/pos';
import { fetchAPI } from './client';

export const returnsApi = {
  async getReturns() {
    return fetchAPI('/returns');
  },

  async getReturnsPage(params?: {
    q?: string;
    invoiceId?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: ProductReturn[];
    total: number;
    summary?: { count: number; refund: number; lines: number };
  }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.invoiceId) qs.set('invoiceId', params.invoiceId);
    qs.set('paged', '1');
    qs.set('limit', String(params?.limit ?? 50));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/returns?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: (data?.items ?? []) as ProductReturn[],
      total: Number(data?.total) || 0,
      summary: data?.summary,
    };
  },

  async getReturnedQuantities(invoiceId: string): Promise<{
    returned: Record<string, number>;
    returns?: ProductReturn[];
    summary?: { count: number; returnedQty: number; returnedTotal: number };
  }> {
    return fetchAPI(`/returns/invoice/${invoiceId}`);
  },

  async createReturn(data: {
    invoiceId: string;
    items: {
      productId: string;
      productName: string;
      quantity: number;
      lineId?: string;
      lineIndex?: number;
    }[];
    notes?: string;
  }) {
    return fetchAPI('/returns', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async deleteReturn(id: string) {
    return fetchAPI(`/returns/${id}`, { method: 'DELETE' });
  },
};
