import type { PurchaseItem } from '@/types/pos';
import { fetchAPI } from './client';

async function getPurchases(params?: {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  paged?: boolean;
  tz?: string;
}): Promise<
  | unknown[]
  | { items: unknown[]; total: number; limit: number; offset: number }
> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status) qs.set('status', params.status);
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  if (params?.limit != null) qs.set('limit', String(params.limit));
  if (params?.offset != null) qs.set('offset', String(params.offset));
  if (params?.paged) qs.set('paged', '1');
  if (params?.tz) qs.set('tz', params.tz);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return fetchAPI(`/purchases${suffix}`);
}

async function getPurchaseOrders(params?: {
  q?: string;
  status?: string;
  limit?: number;
  offset?: number;
  paged?: boolean;
}): Promise<
  | unknown[]
  | { items: unknown[]; total: number; limit: number; offset: number }
> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status) qs.set('status', params.status);
  if (params?.limit != null) qs.set('limit', String(params.limit));
  if (params?.offset != null) qs.set('offset', String(params.offset));
  if (params?.paged !== false) qs.set('paged', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return fetchAPI(`/purchase-orders${suffix}`);
}

export const purchasesApi = {
  getPurchases,

  async getPurchasesPage(params?: {
    q?: string;
    status?: string;
    from?: string;
    to?: string;
    tz?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number; limit: number; offset: number }> {
    const data = await getPurchases({
      ...params,
      limit: params?.limit ?? 100,
      offset: params?.offset ?? 0,
      paged: true,
    });
    if (Array.isArray(data)) {
      return { items: data, total: data.length, limit: data.length, offset: 0 };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
      limit: Number(data?.limit) || params?.limit || 50,
      offset: Number(data?.offset) || 0,
    };
  },

  async getPurchase(id: string) {
    return fetchAPI(`/purchases/${id}`);
  },

  async createPurchase(purchase: {
    supplierId?: string;
    supplierName: string;
    items: PurchaseItem[];
    subtotal: number;
    discount: number;
    tax?: number;
    total: number;
    notes?: string;
    supplierInvoiceNo?: string;
    paidAmount?: number;
    dueDate?: string;
    payMethod?: string;
    purchaseOrderId?: string;
  }) {
    return fetchAPI('/purchases', {
      method: 'POST',
      body: JSON.stringify(purchase),
    });
  },

  async deletePurchase(id: string) {
    return fetchAPI(`/purchases/${id}`, { method: 'DELETE' });
  },

  // Purchase orders
  getPurchaseOrders,

  async getPurchaseOrdersPage(params?: {
    q?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number }> {
    const data = await getPurchaseOrders({
      ...params,
      limit: params?.limit ?? 100,
      offset: params?.offset ?? 0,
      paged: true,
    });
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
    };
  },

  async getPurchaseOrder(id: string) {
    return fetchAPI(`/purchase-orders/${id}`);
  },

  async getPurchaseOrderRemaining(id: string) {
    return fetchAPI(`/purchase-orders/${id}/remaining`);
  },

  async getPurchaseOrderProjection(params?: {
    lookbackDays?: number;
    coverDays?: number;
    onlyWithSales?: boolean;
    tz?: string;
  }) {
    const qs = new URLSearchParams();
    if (params?.lookbackDays != null) qs.set('lookbackDays', String(params.lookbackDays));
    if (params?.coverDays != null) qs.set('coverDays', String(params.coverDays));
    if (params?.onlyWithSales === false) qs.set('onlyWithSales', '0');
    if (params?.tz) qs.set('tz', params.tz);
    const q = qs.toString();
    return fetchAPI(`/purchase-orders/projection${q ? `?${q}` : ''}`);
  },

  async createPurchaseOrder(data: Record<string, unknown>) {
    return fetchAPI('/purchase-orders', { method: 'POST', body: JSON.stringify(data) });
  },

  async updatePurchaseOrder(id: string, data: Record<string, unknown>) {
    return fetchAPI(`/purchase-orders/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },

  async updatePurchase(id: string, data: Record<string, unknown>) {
    return fetchAPI(`/purchases/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },

  async cancelPurchaseOrder(id: string) {
    return fetchAPI(`/purchase-orders/${id}/cancel`, { method: 'POST', body: '{}' });
  },

  async deletePurchaseOrder(id: string) {
    return fetchAPI(`/purchase-orders/${id}`, { method: 'DELETE' });
  },

  // Purchase returns
  async getPurchaseReturns(params?: { q?: string; purchaseId?: string; limit?: number; offset?: number; paged?: boolean }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.purchaseId) qs.set('purchaseId', params.purchaseId);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    const data = await fetchAPI(`/purchase-returns${q ? `?${q}` : ''}`);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  },

  async getPurchaseReturnsPage(params?: {
    q?: string;
    purchaseId?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.purchaseId) qs.set('purchaseId', params.purchaseId);
    qs.set('paged', '1');
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/purchase-returns?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
    };
  },

  async createPurchaseReturn(data: Record<string, unknown>) {
    return fetchAPI('/purchase-returns', { method: 'POST', body: JSON.stringify(data) });
  },

  async deletePurchaseReturn(id: string) {
    return fetchAPI(`/purchase-returns/${id}`, { method: 'DELETE' });
  },

  // Supplier payables
  async getPayableBalances(params?: { withBalance?: boolean }) {
    const qs = params?.withBalance ? '?withBalance=1' : '';
    return fetchAPI(`/payables/balances${qs}`);
  },

  async getPayableLedger(supplierId: string) {
    return fetchAPI(`/payables/ledger/${supplierId}`);
  },

  async getSupplierPayments(params?: { limit?: number; offset?: number; paged?: boolean }) {
    const qs = new URLSearchParams();
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    return fetchAPI(`/payables/payments${q ? `?${q}` : ''}`);
  },

  async createSupplierPayment(data: {
    supplierId: string;
    amount: number;
    method?: string;
    notes?: string;
    kind?: 'payment' | 'refund';
  }) {
    return fetchAPI('/payables/payments', { method: 'POST', body: JSON.stringify(data) });
  },

  async deleteSupplierPayment(id: string) {
    return fetchAPI(`/payables/payments/${id}`, { method: 'DELETE' });
  },
};
