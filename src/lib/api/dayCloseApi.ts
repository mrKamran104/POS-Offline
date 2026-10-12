import { fetchAPI } from './client';

export const dayCloseApi = {
  async getDayCloseSummary(date?: string, tz?: string) {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (tz) params.set('tz', tz);
    const q = params.toString();
    return fetchAPI(`/day-close/summary${q ? `?${q}` : ''}`);
  },

  async getDayCloses() {
    return fetchAPI('/day-closes');
  },

  async getDayClosesPage(params?: { limit?: number; offset?: number }): Promise<{
    items: unknown[];
    total: number;
  }> {
    const qs = new URLSearchParams();
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/day-closes?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
    };
  },

  async getDayCloseStatus(date: string) {
    return fetchAPI(`/day-closes/${date}`);
  },

  async createDayClose(data: {
    businessDate?: string;
    timeZone?: string;
    openingCash?: number;
    closingCash?: number;
    notes?: string;
  }) {
    return fetchAPI('/day-closes', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async reopenDayClose(id: string) {
    return fetchAPI(`/day-closes/${id}`, { method: 'DELETE' });
  },

  // Held / parked POS bills
  async getHeldBills() {
    return fetchAPI('/held-bills');
  },

  async createHeldBill(bill: {
    customerId?: string;
    customerName: string;
    items: unknown[];
    discount: number;
    discountInput?: number;
    discountMode?: 'amount' | 'percent';
    priceMode: 'retail' | 'wholesale';
    subtotal: number;
    label?: string;
    salesman?: string;
  }) {
    return fetchAPI('/held-bills', {
      method: 'POST',
      body: JSON.stringify(bill),
    });
  },

  async renameHeldBill(id: string, label: string) {
    return fetchAPI(`/held-bills/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ label }),
    });
  },

  async deleteHeldBill(id: string) {
    return fetchAPI(`/held-bills/${id}`, { method: 'DELETE' });
  },
};
