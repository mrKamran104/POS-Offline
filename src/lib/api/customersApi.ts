import { fetchAPI } from './client';

export const customersApi = {
  async getCustomers(params?: { q?: string; limit?: number; offset?: number; paged?: boolean }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    const data = await fetchAPI(`/customers${q ? `?${q}` : ''}`);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  },

  async getCustomersPage(params?: {
    q?: string;
    limit?: number;
    offset?: number;
    ids?: string[];
  }): Promise<{
    items: unknown[];
    total: number;
    summary?: { total: number; withSales: number; totalSpent: number };
  }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.ids?.length) qs.set('ids', params.ids.join(','));
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    qs.set('stats', '1');
    const data = await fetchAPI(`/customers?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
      summary: data?.summary,
    };
  },

  async getCustomersByIds(ids: string[]) {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return { items: [] as unknown[], total: 0 };
    const chunkSize = 500;
    const items: unknown[] = [];
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      const page = await this.getCustomersPage({
        ids: chunk,
        limit: chunk.length,
        offset: 0,
      });
      items.push(...(page.items || []));
    }
    return { items, total: items.length };
  },

  async getCustomer(id: string) {
    return fetchAPI(`/customers/${id}`);
  },

  async createCustomer(customer: {
    name: string;
    email?: string;
    phone: string;
    address?: string;
    notes?: string;
    openingBalance?: number;
    creditLimit?: number;
  }) {
    return fetchAPI('/customers', {
      method: 'POST',
      body: JSON.stringify(customer),
    });
  },

  async updateCustomer(id: string, updates: {
    name?: string;
    email?: string;
    phone?: string;
    address?: string;
    notes?: string;
    openingBalance?: number;
    creditLimit?: number;
  }) {
    return fetchAPI(`/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async deleteCustomer(id: string) {
    return fetchAPI(`/customers/${id}`, { method: 'DELETE' });
  },
};
