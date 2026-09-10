import { fetchAPI } from './client';

export const productsApi = {
  async getProducts(params?: {
    q?: string;
    category?: string;
    limit?: number;
    offset?: number;
    paged?: boolean;
  }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.category) qs.set('category', params.category);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    const data = await fetchAPI(`/products${q ? `?${q}` : ''}`);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  },

  async getProductsPage(params?: {
    q?: string;
    category?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number; limit: number; offset: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.category) qs.set('category', params.category);
    qs.set('limit', String(params?.limit ?? 100));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/products?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length, limit: data.length, offset: 0 };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
      limit: Number(data?.limit) || params?.limit || 100,
      offset: Number(data?.offset) || 0,
    };
  },

  async getProductCategories(): Promise<string[]> {
    const data = await fetchAPI('/products/categories');
    return Array.isArray(data) ? data : [];
  },

  async getProductCompanies(): Promise<string[]> {
    const data = await fetchAPI('/products/companies');
    return Array.isArray(data) ? data : [];
  },

  async getProduct(id: string) {
    return fetchAPI(`/products/${id}`);
  },

  async getProductSaleLines(
    id: string,
    params?: { limit?: number; offset?: number; from?: string; to?: string; tz?: string }
  ) {
    const qs = new URLSearchParams();
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    const q = qs.toString();
    return fetchAPI(`/products/${id}/sale-lines${q ? `?${q}` : ''}`);
  },

  async getProductBatches(productId: string) {
    const data = await fetchAPI(`/products/${productId}/batches`);
    return Array.isArray(data) ? data : [];
  },

  async importProducts(payload: { csv: string; mode?: 'upsert' | 'create' }) {
    return fetchAPI('/products/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async createProduct(product: {
    name: string;
    sku: string;
    barcode?: string;
    barcodeAlt?: string;
    unit?: string;
    company?: string;
    genericName?: string;
    packSize?: string;
    unitsPerPack?: number;
    costPrice?: number;
    sellingPrice: number;
    wholesalePrice?: number;
    reorderLevel?: number;
    maxStock?: number;
    category?: string;
    location?: string;
    description?: string;
    taxRatePercent?: number | null;
  }) {
    return fetchAPI('/products', {
      method: 'POST',
      body: JSON.stringify(product),
    });
  },

  async updateProduct(id: string, updates: {
    name?: string;
    sku?: string;
    barcode?: string;
    barcodeAlt?: string;
    unit?: string;
    company?: string;
    genericName?: string;
    packSize?: string;
    unitsPerPack?: number;
    costPrice?: number;
    sellingPrice?: number;
    wholesalePrice?: number;
    reorderLevel?: number;
    maxStock?: number;
    category?: string;
    location?: string;
    description?: string;
    taxRatePercent?: number | null;
  }) {
    return fetchAPI(`/products/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async deleteProduct(id: string) {
    return fetchAPI(`/products/${id}`, { method: 'DELETE' });
  },
};
