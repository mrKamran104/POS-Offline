import { ApiError, messageForHttpStatus } from '@/lib/errors';
import { notifyLicenseRequired } from '@/lib/licenseEvents';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const AUTH_STORAGE_KEY = 'pos_auth_user';

export function getApiBaseUrl(): string {
  return API_BASE_URL.replace(/\/$/, '');
}

function getSessionToken(): string | null {
  try {
    const saved = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    const token = typeof parsed?.token === 'string' ? parsed.token.trim() : '';
    return token || null;
  } catch {
    return null;
  }
}

function getAuthHeaders(): HeadersInit {
  const token = getSessionToken();
  if (token) return { 'X-Session-Token': token };
  return {};
}

function clearAuthStorage() {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pos-auth-invalid'));
  }
}

/** Shared 401/402 handling for fetchAPI and raw blob/CSV fetches. */
function handleAuthLicenseStatus(response: Response, endpoint: string) {
  if (response.status === 401) {
    const isAuthAttempt =
      endpoint.startsWith('/auth/login') ||
      endpoint.startsWith('/auth/register') ||
      endpoint.startsWith('/auth/setup');
    // Wrong current-password on profile must not kill the session (server now 403;
    // keep this exclude as defense-in-depth).
    const isPasswordCheck = endpoint.startsWith('/auth/password');
    if (!isAuthAttempt && !isPasswordCheck && getSessionToken()) {
      clearAuthStorage();
    }
  }
  if (response.status === 402) {
    notifyLicenseRequired();
  }
}

async function fetchAPI(endpoint: string, options: RequestInit = {}) {
  const url = `${API_BASE_URL}${endpoint}`;

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError(
      'Cannot reach the server. Make sure the backend is running and try again.',
      0,
      'NETWORK',
    );
  }

  const contentType = response.headers.get('content-type') || '';
  let data: unknown = {};
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => ({}));
  } else {
    const text = await response.text().catch(() => '');
    data = text ? { error: text.slice(0, 200) } : {};
  }

  handleAuthLicenseStatus(response, endpoint);

  if (!response.ok) {
    const serverMessage =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error?: unknown }).error || '')
        : '';
    const code =
      typeof data === 'object' && data && 'code' in data
        ? String((data as { code?: unknown }).code || '')
        : undefined;
    throw new ApiError(
      messageForHttpStatus(response.status, serverMessage),
      response.status,
      code || undefined,
    );
  }

  return data;
}

export const api = {
  // App info
  async getAppInfo() {
    return fetchAPI('/app/info');
  },

  // Auth
  async adminExists() {
    return fetchAPI('/auth/admin-exists');
  },

  async login(email: string, password: string) {
    return fetchAPI('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  async register(email: string, password: string, fullName: string, role: string = 'cashier') {
    return fetchAPI('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, fullName, role }),
    });
  },

  async setup(payload: {
    email: string;
    password: string;
    fullName: string;
    companyName: string;
    phone?: string;
    address?: string;
    currencySymbol?: string;
    timezone?: string;
    shopType?: string;
  }) {
    return fetchAPI('/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async me() {
    return fetchAPI('/auth/me');
  },

  async logout() {
    try {
      return await fetchAPI('/auth/logout', { method: 'POST' });
    } catch {
      return { message: 'Logged out' };
    }
  },

  async updatePassword(userId: string, currentPassword: string, newPassword: string) {
    return fetchAPI(`/auth/password/${userId}`, {
      method: 'PUT',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  // Users
  async getUsers() {
    return fetchAPI('/users');
  },

  async getUser(id: string) {
    return fetchAPI(`/users/${id}`);
  },

  async updateUser(id: string, updates: { fullName?: string; avatarUrl?: string; role?: string }) {
    return fetchAPI(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async updateUserPermissions(id: string, permissions: { pages: string[]; actions: string[] }) {
    return fetchAPI(`/users/${id}/permissions`, {
      method: 'PUT',
      body: JSON.stringify(permissions),
    });
  },

  async deleteUser(id: string) {
    return fetchAPI(`/users/${id}`, { method: 'DELETE' });
  },

  // Products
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
    type?: 'phone' | 'accessory';
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number; limit: number; offset: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.category) qs.set('category', params.category);
    if (params?.type) qs.set('type', params.type);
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

  async getProductBatches(productId: string) {
    const data = await fetchAPI(`/products/${productId}/batches`);
    return Array.isArray(data) ? data : [];
  },

  async getProductModelKeys() {
    const data = await fetchAPI('/products/model-keys');
    return Array.isArray(data) ? (data as string[]) : [];
  },

  async getProductUnits(productId: string, status?: string) {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    const data = await fetchAPI(`/products/${productId}/units${q}`);
    return Array.isArray(data) ? data : [];
  },

  async addProductUnit(
    productId: string,
    payload: { imei: string; serial?: string; costPrice?: number }
  ) {
    return fetchAPI(`/products/${productId}/units`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async deleteProductUnit(productId: string, unitId: string) {
    return fetchAPI(`/products/${productId}/units/${unitId}`, { method: 'DELETE' });
  },

  async lookupProductUnit(imei: string) {
    return fetchAPI(`/product-units/lookup?imei=${encodeURIComponent(imei)}`);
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
    looseQty?: number;
    // Omitted for IMEI-tracked / batch-locked items — backend derives stock from
    // units/batches, and cost is left unset when the caller can't view cost price.
    costPrice?: number;
    sellingPrice: number;
    wholesalePrice?: number;
    stock?: number;
    reorderLevel?: number;
    maxStock?: number;
    category?: string;
    location?: string;
    description?: string;
    batchNo?: string;
    expiryDate?: string | null;
    trackImei?: boolean;
    modelKey?: string;
    compatibleModels?: string[];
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
    looseQty?: number;
    costPrice?: number;
    sellingPrice?: number;
    wholesalePrice?: number;
    stock?: number;
    reorderLevel?: number;
    maxStock?: number;
    category?: string;
    location?: string;
    description?: string;
    batchNo?: string;
    expiryDate?: string | null;
    trackImei?: boolean;
    modelKey?: string;
    compatibleModels?: string[];
  }) {
    return fetchAPI(`/products/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async deleteProduct(id: string) {
    return fetchAPI(`/products/${id}`, { method: 'DELETE' });
  },

  // Customers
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
  }): Promise<{
    items: unknown[];
    total: number;
    summary?: { total: number; withSales: number; totalSpent: number };
  }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    qs.set('limit', String(params?.limit ?? 50));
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
  }) {
    return fetchAPI(`/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async deleteCustomer(id: string) {
    return fetchAPI(`/customers/${id}`, { method: 'DELETE' });
  },

  // Invoices
  async getInvoices(params?: {
    q?: string;
    from?: string;
    to?: string;
    tz?: string;
    limit?: number;
    offset?: number;
    paged?: boolean;
  }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    if (params?.paged) qs.set('paged', '1');
    const q = qs.toString();
    const data = await fetchAPI(`/invoices${q ? `?${q}` : ''}`);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  },

  async getInvoice(id: string) {
    return fetchAPI(`/invoices/${id}`);
  },

  async getInvoicesPage(params?: {
    q?: string;
    from?: string;
    to?: string;
    tz?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: unknown[];
    total: number;
    summary?: {
      count: number;
      sales: number;
      discount: number;
      profit: number;
      itemsPage?: number;
    };
  }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    qs.set('limit', String(params?.limit ?? 50));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/invoices?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
      summary: data?.summary,
    };
  },

  /** Download Sale Register CSV for all rows matching filters (not just current page). */
  async downloadInvoicesCsv(params?: {
    q?: string;
    from?: string;
    to?: string;
    tz?: string;
  }): Promise<{ blob: Blob; filename: string; count: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.tz) qs.set('tz', params.tz);
    const q = qs.toString();
    const response = await fetch(`${API_BASE_URL}/invoices/export${q ? `?${q}` : ''}`, {
      headers: {
        ...getAuthHeaders(),
      },
    });

    handleAuthLicenseStatus(response, '/invoices/export');

    if (!response.ok) {
      let message = 'Export failed';
      try {
        const data = await response.json();
        message = data.error || message;
      } catch {
        // ignore
      }
      throw new ApiError(messageForHttpStatus(response.status, message), response.status);
    }

    const filename =
      response.headers.get('X-Export-Filename') ||
      `sale-register-${new Date().toISOString().slice(0, 10)}.csv`;
    const count = Number(response.headers.get('X-Export-Count')) || 0;
    const blob = await response.blob();
    return { blob, filename, count };
  },

  async getAnalyticsSummary(params?: {
    from?: string;
    to?: string;
    prevFrom?: string;
    prevTo?: string;
    tz?: string;
    billLimit?: number;
  }) {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.prevFrom) qs.set('prevFrom', params.prevFrom);
    if (params?.prevTo) qs.set('prevTo', params.prevTo);
    if (params?.tz) qs.set('tz', params.tz);
    if (params?.billLimit != null) qs.set('billLimit', String(params.billLimit));
    const s = qs.toString();
    return fetchAPI(`/reports/analytics-summary${s ? `?${s}` : ''}`);
  },

  async getStockInsights(params?: { limit?: number }) {
    const qs = new URLSearchParams();
    if (params?.limit != null) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return fetchAPI(`/reports/stock-insights${s ? `?${s}` : ''}`);
  },

  async getInvoiceCount() {
    return fetchAPI('/invoices/count');
  },

  async verifyManagerPin(pin: string) {
    return fetchAPI('/auth/verify-manager-pin', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    });
  },

  async createInvoice(invoice: {
    customerId?: string;
    customerName: string;
    items: any[];
    subtotal: number;
    discount: number;
    tax?: number;
    total: number;
    profit: number;
    paymentMethod?: string;
    cashAmount?: number;
    cardAmount?: number;
    creditAmount?: number;
    bankAmount?: number;
    chequeAmount?: number;
    jazzcashAmount?: number;
    easypaisaAmount?: number;
    salesman?: string;
    notes?: string;
    managerOverridePin?: string;
  }) {
    return fetchAPI('/invoices', {
      method: 'POST',
      body: JSON.stringify(invoice),
    });
  },

  async deleteInvoice(id: string) {
    return fetchAPI(`/invoices/${id}`, { method: 'DELETE' });
  },

  // Returns
  async getReturns() {
    return fetchAPI('/returns');
  },

  async getReturnsPage(params?: {
    q?: string;
    invoiceId?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: import('@/types/pos').ProductReturn[];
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
      items: (data?.items ?? []) as import('@/types/pos').ProductReturn[],
      total: Number(data?.total) || 0,
      summary: data?.summary,
    };
  },

  async getReturnedQuantities(invoiceId: string): Promise<{
    returned: Record<string, number>;
    returns?: import('@/types/pos').ProductReturn[];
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

  // Suppliers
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
  }): Promise<{ items: unknown[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    qs.set('limit', String(params?.limit ?? 50));
    qs.set('offset', String(params?.offset ?? 0));
    qs.set('stats', '1');
    const data = await fetchAPI(`/suppliers?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
    };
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

  // Purchases
  async getPurchases(params?: {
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
  },

  async getPurchasesPage(params?: {
    q?: string;
    status?: string;
    from?: string;
    to?: string;
    tz?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number; limit: number; offset: number }> {
    const data = await this.getPurchases({
      ...params,
      limit: params?.limit ?? 50,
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
    items: any[];
    subtotal: number;
    discount: number;
    total: number;
    notes?: string;
    paidAmount?: number;
    dueDate?: string;
    payMethod?: string;
  }) {
    return fetchAPI('/purchases', {
      method: 'POST',
      body: JSON.stringify(purchase),
    });
  },

  async deletePurchase(id: string) {
    return fetchAPI(`/purchases/${id}`, { method: 'DELETE' });
  },

  // Purchase returns
  async getPurchaseReturns(params?: { q?: string; limit?: number; offset?: number; paged?: boolean }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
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
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    qs.set('paged', '1');
    qs.set('limit', String(params?.limit ?? 50));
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
  async getSupplierPayments() {
    return fetchAPI('/payables/payments');
  },
  async createSupplierPayment(data: {
    supplierId: string;
    amount: number;
    method?: string;
    notes?: string;
  }) {
    return fetchAPI('/payables/payments', { method: 'POST', body: JSON.stringify(data) });
  },
  async deleteSupplierPayment(id: string) {
    return fetchAPI(`/payables/payments/${id}`, { method: 'DELETE' });
  },

  // Stock adjustments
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
    qs.set('limit', String(params?.limit ?? 50));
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

  // Expenses
  async getExpenses(params?: {
    from?: string;
    to?: string;
    category?: string;
    method?: string;
    limit?: number;
    offset?: number;
    paged?: boolean;
  }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.category) q.set('category', params.category);
    if (params?.method) q.set('method', params.method);
    if (params?.limit != null) q.set('limit', String(params.limit));
    if (params?.offset != null) q.set('offset', String(params.offset));
    if (params?.paged) q.set('paged', '1');
    const s = q.toString();
    return fetchAPI(`/expenses${s ? `?${s}` : ''}`);
  },
  async getExpensesPage(params?: {
    from?: string;
    to?: string;
    category?: string;
    method?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    rows: unknown[];
    total: number;
    totals?: unknown;
    from?: string | null;
    to?: string | null;
  }> {
    const data = (await this.getExpenses({
      ...params,
      limit: params?.limit ?? 50,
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

  // Quotations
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
    limit?: number;
    offset?: number;
  }): Promise<{ items: unknown[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    qs.set('paged', '1');
    qs.set('limit', String(params?.limit ?? 50));
    qs.set('offset', String(params?.offset ?? 0));
    const data = await fetchAPI(`/quotations?${qs.toString()}`);
    if (Array.isArray(data)) {
      return { items: data, total: data.length };
    }
    return {
      items: data?.items ?? [],
      total: Number(data?.total) || 0,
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

  // Reports
  async getStockReport(filter: string = 'all', deadDays?: number, expiryDays?: number) {
    const q = new URLSearchParams();
    q.set('filter', filter);
    if (deadDays != null) q.set('deadDays', String(deadDays));
    if (expiryDays != null) q.set('expiryDays', String(expiryDays));
    return fetchAPI(`/reports/stock?${q}`);
  },
  async getExpiryLossReport(params?: {
    from?: string;
    to?: string;
    productId?: string;
    source?: 'disposal' | 'supplier_return';
    tz?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.productId) q.set('productId', params.productId);
    if (params?.source) q.set('source', params.source);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/expiry-loss${s ? `?${s}` : ''}`);
  },
  async getStockLedger(params: { productId: string; from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    q.set('productId', params.productId);
    if (params.from) q.set('from', params.from);
    if (params.to) q.set('to', params.to);
    if (params.tz) q.set('tz', params.tz);
    return fetchAPI(`/reports/stock-ledger?${q}`);
  },
  async getPurchaseReport(params?: { from?: string; to?: string; supplierId?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.supplierId) q.set('supplierId', params.supplierId);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/purchases${s ? `?${s}` : ''}`);
  },
  async getPurchaseReturnsReport(params?: {
    from?: string;
    to?: string;
    supplierId?: string;
    tz?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.supplierId) q.set('supplierId', params.supplierId);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/purchase-returns${s ? `?${s}` : ''}`);
  },
  async getSaleReturnsReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/sale-returns${s ? `?${s}` : ''}`);
  },
  async getSalePurchaseReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/sale-purchase${s ? `?${s}` : ''}`);
  },
  async getProfitLossReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/profit-loss${s ? `?${s}` : ''}`);
  },
  async getAuditReport(params?: {
    from?: string;
    to?: string;
    entity?: string;
    action?: string;
    userId?: string;
    q?: string;
    limit?: number;
    offset?: number;
    tz?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.entity) q.set('entity', params.entity);
    if (params?.action) q.set('action', params.action);
    if (params?.userId) q.set('userId', params.userId);
    if (params?.q) q.set('q', params.q);
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.offset != null) q.set('offset', String(params.offset));
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/audit${s ? `?${s}` : ''}`);
  },
  async getItemProfitReport(params?: { from?: string; to?: string; tz?: string }) {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    if (params?.tz) q.set('tz', params.tz);
    const s = q.toString();
    return fetchAPI(`/reports/item-profit${s ? `?${s}` : ''}`);
  },
  async getAgingReport() {
    return fetchAPI('/reports/aging');
  },

  // Credit ledger
  async getCreditBalances() {
    return fetchAPI('/credit/balances');
  },

  async getCreditLedger(customerId: string) {
    return fetchAPI(`/credit/ledger/${customerId}`);
  },

  async createCreditPayment(payment: {
    customerId: string;
    amount: number;
    method?: string;
    notes?: string;
  }) {
    return fetchAPI('/credit/payments', {
      method: 'POST',
      body: JSON.stringify(payment),
    });
  },

  async deleteCreditPayment(id: string) {
    return fetchAPI(`/credit/payments/${id}`, { method: 'DELETE' });
  },

  // Day close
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

  async getDayCloseStatus(date: string) {
    return fetchAPI(`/day-closes/${date}`);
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

  // Settings
  async getInvoiceSettings() {
    return fetchAPI('/settings/invoice');
  },

  async updateInvoiceSettings(id: string, updates: {
    companyName?: string;
    address?: string;
    phone?: string;
    email?: string;
    footerText?: string;
    templateConfig?: Record<string, unknown>;
  }) {
    return fetchAPI(`/settings/invoice/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async getAboutSettings() {
    return fetchAPI('/settings/about');
  },

  async updateAboutSettings(id: string, updates: {
    logoUrl?: string | null;
    companyDescription?: string | null;
    additionalInfo?: string | null;
    developerFooterHtml?: string | null;
  }) {
    return fetchAPI(`/settings/about/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async uploadShopLogo(payload: { dataUrl: string; mimeType?: string }) {
    return fetchAPI('/settings/about/logo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }) as Promise<{ logoUrl: string }>;
  },

  async removeShopLogo() {
    return fetchAPI('/settings/about/logo', {
      method: 'DELETE',
    }) as Promise<{ logoUrl: null }>;
  },

  async fetchShopLogoBlob(): Promise<Blob> {
    const url = `${API_BASE_URL}/settings/about/logo`;
    const response = await fetch(url, { headers: getAuthHeaders() });
    handleAuthLicenseStatus(response, '/settings/about/logo');
    if (!response.ok) {
      throw new ApiError(
        messageForHttpStatus(response.status, 'Could not load shop logo'),
        response.status,
      );
    }
    return response.blob();
  },
};
