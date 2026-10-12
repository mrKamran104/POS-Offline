import { fetchAPI } from './client';

export const vouchersApi = {
  async getVouchersPage(params?: {
    q?: string;
    type?: 'payment' | 'receipt' | '';
    limit?: number;
    offset?: number;
  }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.type) qs.set('type', params.type);
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    return fetchAPI(`/vouchers?${qs.toString()}`);
  },
};
