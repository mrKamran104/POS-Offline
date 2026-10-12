import { fetchAPI } from './client';

async function getExpenses(params?: {
  from?: string;
  to?: string;
  category?: string;
  method?: string;
  q?: string;
  limit?: number;
  offset?: number;
  paged?: boolean;
}) {
  const q = new URLSearchParams();
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  if (params?.category) q.set('category', params.category);
  if (params?.method) q.set('method', params.method);
  if (params?.q) q.set('q', params.q);
  if (params?.limit != null) q.set('limit', String(params.limit));
  if (params?.offset != null) q.set('offset', String(params.offset));
  if (params?.paged) q.set('paged', '1');
  const s = q.toString();
  return fetchAPI(`/expenses${s ? `?${s}` : ''}`);
}

export const expensesApi = {
  getExpenses,

  async getExpensesPage(params?: {
    from?: string;
    to?: string;
    category?: string;
    method?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    rows: unknown[];
    total: number;
    totals?: unknown;
    from?: string | null;
    to?: string | null;
  }> {
    const data = (await getExpenses({
      ...params,
      limit: params?.limit ?? 100,
      offset: params?.offset ?? 0,
      paged: true,
    })) as {
      rows?: unknown[];
      total?: number;
      totals?: unknown;
      from?: string | null;
      to?: string | null;
    };
    if (Array.isArray(data)) {
      return { rows: data, total: data.length };
    }
    return {
      rows: data?.rows ?? [],
      total: Number(data?.total) || (data?.rows?.length ?? 0),
      totals: data?.totals,
      from: data?.from,
      to: data?.to,
    };
  },

  async createExpense(data: Record<string, unknown>) {
    return fetchAPI('/expenses', { method: 'POST', body: JSON.stringify(data) });
  },

  async updateExpense(id: string, data: Record<string, unknown>) {
    return fetchAPI(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },

  async deleteExpense(id: string) {
    return fetchAPI(`/expenses/${id}`, { method: 'DELETE' });
  },
};
