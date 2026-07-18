const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const AUTH_STORAGE_KEY = 'pos_auth_user';

function getAuthHeaders(): HeadersInit {
  try {
    const saved = localStorage.getItem(AUTH_STORAGE_KEY);
    if (saved) {
      const user = JSON.parse(saved);
      if (user?.id) {
        return { 'X-User-Id': user.id };
      }
    }
  } catch {
    // ignore
  }
  return {};
}

async function fetchAPI(endpoint: string, options: RequestInit = {}) {
  const url = `${API_BASE_URL}${endpoint}`;

  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      ...options.headers,
    },
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'An error occurred');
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
  async getProducts() {
    return fetchAPI('/products');
  },

  async getProduct(id: string) {
    return fetchAPI(`/products/${id}`);
  },

  async createProduct(product: {
    name: string;
    sku: string;
    costPrice: number;
    sellingPrice: number;
    stock: number;
    category?: string;
    description?: string;
    expiryDate?: string | null;
  }) {
    return fetchAPI('/products', {
      method: 'POST',
      body: JSON.stringify(product),
    });
  },

  async updateProduct(id: string, updates: {
    name?: string;
    sku?: string;
    costPrice?: number;
    sellingPrice?: number;
    stock?: number;
    category?: string;
    description?: string;
    expiryDate?: string | null;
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
  async getCustomers() {
    return fetchAPI('/customers');
  },

  async createCustomer(customer: {
    name: string;
    email?: string;
    phone: string;
    address?: string;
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
  async getInvoices() {
    return fetchAPI('/invoices');
  },

  async getInvoiceCount() {
    return fetchAPI('/invoices/count');
  },

  async createInvoice(invoice: {
    customerId?: string;
    customerName: string;
    items: any[];
    subtotal: number;
    discount: number;
    total: number;
    profit: number;
    notes?: string;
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

  async getReturnedQuantities(invoiceId: string) {
    return fetchAPI(`/returns/invoice/${invoiceId}`);
  },

  async createReturn(data: {
    invoiceId: string;
    items: { productId: string; productName: string; quantity: number }[];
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
    logoUrl?: string;
    companyDescription?: string;
    additionalInfo?: string;
    developerFooterHtml?: string;
  }) {
    return fetchAPI(`/settings/about/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },
};
