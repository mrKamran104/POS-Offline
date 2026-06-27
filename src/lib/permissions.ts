export type AppRole = 'admin' | 'cashier';

export type PageId =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'customers'
  | 'invoices'
  | 'returns'
  | 'analytics'
  | 'about'
  | 'profile'
  | 'users'
  | 'templates'
  | 'settings';

export type ActionId =
  | 'products.create'
  | 'products.edit'
  | 'products.delete'
  | 'customers.create'
  | 'customers.edit'
  | 'customers.delete'
  | 'invoices.delete'
  | 'returns.create'
  | 'returns.delete'
  | 'view.profit'
  | 'view.costPrice'
  | 'discount.apply';

export interface UserPermissions {
  pages: PageId[];
  actions: ActionId[];
}

export const ALL_PAGES: PageId[] = [
  'dashboard',
  'pos',
  'products',
  'customers',
  'invoices',
  'returns',
  'analytics',
  'about',
  'profile',
  'users',
  'templates',
  'settings',
];

export const ALL_ACTIONS: ActionId[] = [
  'products.create',
  'products.edit',
  'products.delete',
  'customers.create',
  'customers.edit',
  'customers.delete',
  'invoices.delete',
  'returns.create',
  'returns.delete',
  'view.profit',
  'view.costPrice',
  'discount.apply',
];

export const ADMIN_PERMISSIONS: UserPermissions = {
  pages: [...ALL_PAGES],
  actions: [...ALL_ACTIONS],
};

export const CASHIER_DEFAULT_PERMISSIONS: UserPermissions = {
  pages: ['pos', 'customers', 'invoices', 'returns', 'about', 'profile'],
  actions: ['customers.create', 'customers.edit', 'returns.create', 'discount.apply'],
};

export const PERMISSION_SECTIONS: {
  id: 'pages' | 'actions';
  title: string;
  description: string;
  items: { id: PageId | ActionId; label: string; hint?: string }[];
}[] = [
  {
    id: 'pages',
    title: 'Page access',
    description: 'Which sections appear in the sidebar and can be opened.',
    items: [
      { id: 'dashboard', label: 'Dashboard', hint: 'Sales overview & stats' },
      { id: 'pos', label: 'POS', hint: 'Point of sale checkout' },
      { id: 'products', label: 'Products', hint: 'Inventory management' },
      { id: 'customers', label: 'Customers', hint: 'Customer database' },
      { id: 'invoices', label: 'Invoices', hint: 'Sales history' },
      { id: 'returns', label: 'Returns', hint: 'Process & view returns' },
      { id: 'analytics', label: 'Analytics', hint: 'Reports & charts' },
      { id: 'about', label: 'About', hint: 'Software information' },
      { id: 'profile', label: 'Profile', hint: 'Own account settings' },
      { id: 'users', label: 'Users', hint: 'Shop accounts (admin only)' },
      { id: 'templates', label: 'Templates', hint: 'Print templates' },
      { id: 'settings', label: 'Settings', hint: 'Shop configuration' },
    ],
  },
  {
    id: 'actions',
    title: 'Actions & data',
    description: 'Create, delete, and sensitive data this user can access.',
    items: [
      { id: 'products.create', label: 'Create products' },
      { id: 'products.edit', label: 'Edit products' },
      { id: 'products.delete', label: 'Delete products' },
      { id: 'customers.create', label: 'Create customers' },
      { id: 'customers.edit', label: 'Edit customers' },
      { id: 'customers.delete', label: 'Delete customers' },
      { id: 'invoices.delete', label: 'Delete invoices' },
      { id: 'returns.create', label: 'Create returns' },
      { id: 'returns.delete', label: 'Delete returns' },
      { id: 'view.profit', label: 'View profit', hint: 'POS cart, invoices, margins' },
      { id: 'view.costPrice', label: 'View cost price', hint: 'Product cost & margins' },
      { id: 'discount.apply', label: 'Apply discounts', hint: 'Discount field on POS' },
    ],
  },
];

export const ROUTE_PAGES: Record<string, PageId> = {
  '/': 'dashboard',
  '/pos': 'pos',
  '/products': 'products',
  '/customers': 'customers',
  '/invoices': 'invoices',
  '/returns': 'returns',
  '/analytics': 'analytics',
  '/about': 'about',
  '/profile': 'profile',
  '/users': 'users',
  '/templates': 'templates',
  '/settings': 'settings',
};

export function resolvePermissions(
  role: AppRole | null | undefined,
  custom?: UserPermissions | null
): UserPermissions {
  if (role === 'admin') {
    return ADMIN_PERMISSIONS;
  }

  if (custom && Array.isArray(custom.pages) && Array.isArray(custom.actions)) {
    return {
      pages: custom.pages.filter((p) => ALL_PAGES.includes(p)),
      actions: custom.actions.filter((a) => ALL_ACTIONS.includes(a)),
    };
  }

  return CASHIER_DEFAULT_PERMISSIONS;
}

export function canAccessPage(
  role: AppRole | null | undefined,
  page: PageId,
  custom?: UserPermissions | null
): boolean {
  return resolvePermissions(role, custom).pages.includes(page);
}

export function canPerformAction(
  role: AppRole | null | undefined,
  action: ActionId,
  custom?: UserPermissions | null
): boolean {
  return resolvePermissions(role, custom).actions.includes(action);
}

const DEFAULT_ROUTE_PRIORITY: PageId[] = [
  'pos',
  'dashboard',
  'customers',
  'invoices',
  'returns',
  'products',
  'analytics',
  'profile',
  'about',
];

export function getDefaultRoute(
  role: AppRole | null | undefined,
  custom?: UserPermissions | null
): string {
  if (role === 'admin') return '/';
  const { pages } = resolvePermissions(role, custom);
  for (const page of DEFAULT_ROUTE_PRIORITY) {
    if (pages.includes(page)) {
      const route = Object.entries(ROUTE_PAGES).find(([, p]) => p === page)?.[0];
      if (route) return route;
    }
  }
  return '/profile';
}

export function getPageForPath(pathname: string): PageId | undefined {
  return ROUTE_PAGES[pathname];
}

export function parseUserPermissions(raw: unknown): UserPermissions | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as { pages?: unknown; actions?: unknown };
  if (!Array.isArray(data.pages) || !Array.isArray(data.actions)) return null;
  return {
    pages: data.pages.filter((p): p is PageId => ALL_PAGES.includes(p as PageId)),
    actions: data.actions.filter((a): a is ActionId => ALL_ACTIONS.includes(a as ActionId)),
  };
}
