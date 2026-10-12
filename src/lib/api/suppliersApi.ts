import { fetchAPI } from './client';

export const suppliersApi = {
  async getSuppliers(params?: { q?: string; limit?: number; offset?: number; paged?: boolean }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    const data = await fetchAPI(`/suppliers${q ? `?${q}` : ''}`);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  },

  async getSuppliersPage(params?: {
    q?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: unknown[];
    total: number;
    summary?: { total: number; withPurchases: number; totalPurchases: number; totalDue: number };
  }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    qs.set('stats', '1');
    const data = await fetchAPI(`/suppliers?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
      summary: data?.summary,
    };
  },

  async getSupplier(id: string) {
    return fetchAPI(`/suppliers/${id}`);
  },

  async createSupplier(supplier: {
    name: string;
    phone: string;
    email?: string;
    address?: string;
    company?: string;
    notes?: string;
    openingBalance?: number;
  }) {
    return fetchAPI('/suppliers', {
      method: 'POST',
      body: JSON.stringify(supplier),
    });
  },

  async updateSupplier(id: string, updates: {
    name?: string;
    phone?: string;
    email?: string;
    address?: string;
    company?: string;
    notes?: string;
    openingBalance?: number;
  }) {
    return fetchAPI(`/suppliers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async deleteSupplier(id: string) {
    return fetchAPI(`/suppliers/${id}`, { method: 'DELETE' });
  },
};
