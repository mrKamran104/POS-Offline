export type AppRole = 'admin' | 'cashier';

export type PageId =
  | 'pos'
  | 'products'
  | 'customers'
  | 'suppliers'
  | 'purchases'
  | 'purchaseReturns'
  | 'payables'
  | 'stockAdjust'
  | 'stockReport'
  | 'purchaseReport'
  | 'itemProfit'
  | 'agingReport'
  | 'salePurchaseReport'
  | 'profitLoss'
  | 'auditReport'
  | 'expenses'
  | 'labels'
  | 'quotations'
  | 'priceList'
  | 'credit'
  | 'dayClose'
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
  | 'suppliers.create'
  | 'suppliers.edit'
  | 'suppliers.delete'
  | 'purchases.create'
  | 'purchases.delete'
  | 'purchaseReturns.create'
  | 'purchaseReturns.delete'
  | 'payables.pay'
  | 'payables.deletePayment'
  | 'stockAdjust.create'
  | 'stockAdjust.delete'
  | 'expenses.create'
  | 'expenses.delete'
  | 'quotations.create'
  | 'quotations.edit'
  | 'quotations.delete'
  | 'quotations.convert'
  | 'priceList.update'
  | 'credit.pay'
  | 'credit.deletePayment'
  | 'dayClose.close'
  | 'dayClose.reopen'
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
  'pos',
  'products',
  'customers',
  'suppliers',
  'purchases',
  'purchaseReturns',
  'payables',
  'stockAdjust',
  'stockReport',
  'purchaseReport',
  'itemProfit',
  'agingReport',
  'salePurchaseReport',
  'profitLoss',
  'auditReport',
  'expenses',
  'labels',
  'quotations',
  'priceList',
  'credit',
  'dayClose',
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
  'suppliers.create',
  'suppliers.edit',
  'suppliers.delete',
  'purchases.create',
  'purchases.delete',
  'purchaseReturns.create',
  'purchaseReturns.delete',
  'payables.pay',
  'payables.deletePayment',
  'stockAdjust.create',
  'stockAdjust.delete',
  'expenses.create',
  'expenses.delete',
  'quotations.create',
  'quotations.edit',
  'quotations.delete',
  'quotations.convert',
  'priceList.update',
  'credit.pay',
  'credit.deletePayment',
  'dayClose.close',
  'dayClose.reopen',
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
      { id: 'pos', label: 'POS', hint: 'Point of sale checkout' },
      { id: 'products', label: 'Item Master', hint: 'Inventory · tabs: Master / Price List / Labels' },
      { id: 'customers', label: 'Customer Master', hint: 'Customer database · credit ledger & aging under same page' },
      { id: 'suppliers', label: 'Supplier Master', hint: 'Supplier database' },
      { id: 'purchases', label: 'Purchases', hint: 'Buy stock · return from bill detail' },
      { id: 'purchaseReturns', label: 'Purchase Returns', hint: 'Return from purchase bill · history' },
      { id: 'payables', label: 'Supplier Payments', hint: 'Pay supplier balances' },
      { id: 'stockAdjust', label: 'Stock Adjustment', hint: 'Damage / opening / manual stock' },
      { id: 'stockReport', label: 'Stock Report', hint: 'Qty & valuation' },
      { id: 'purchaseReport', label: 'Purchase Report', hint: 'Purchases by date/supplier' },
      { id: 'itemProfit', label: 'Item Profit Report', hint: 'Profit by item / category' },
      { id: 'agingReport', label: 'Customer Aging', hint: 'Customer Master → Aging overview (receivables by days)' },
      { id: 'salePurchaseReport', label: 'Sale & Purchase', hint: 'Combined sales vs purchases' },
      { id: 'profitLoss', label: 'Profit / Loss', hint: 'Period P&L summary' },
      { id: 'auditReport', label: 'Audit Trail', hint: 'User actions log' },
      { id: 'expenses', label: 'Cash Book / Expense', hint: 'Shop expenses' },
      { id: 'labels', label: 'Barcode Labels tab', hint: 'Item Master → Labels (print thermal labels)' },
      { id: 'quotations', label: 'Quotation', hint: 'Estimate → convert to sale' },
      { id: 'priceList', label: 'Price List tab', hint: 'Item Master → Price List (bulk rates)' },
      { id: 'credit', label: 'Credit Ledger', hint: 'Customer Master → Account (collections & statement)' },
      { id: 'dayClose', label: 'Day Close', hint: 'End-of-day cash summary' },
      { id: 'invoices', label: 'Sale Register', hint: 'Sales history · print / export · return from bill detail' },
      { id: 'returns', label: 'Sale Returns', hint: 'Sale Register → Return from bill detail / Returns history' },
      { id: 'analytics', label: 'Sales Report', hint: 'Reports & charts' },
      { id: 'about', label: 'About', hint: 'Software information' },
      { id: 'profile', label: 'Profile', hint: 'Own account settings' },
      { id: 'users', label: 'Shop Accounts', hint: 'Admin setup · create cashiers & page access' },
      { id: 'templates', label: 'Invoice Setup', hint: 'Receipt / invoice / report layouts (from Settings)' },
      { id: 'settings', label: 'Settings', hint: 'Admin setup · currency, tax, day close, stock alerts' },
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
      { id: 'suppliers.create', label: 'Create suppliers' },
      { id: 'suppliers.edit', label: 'Edit suppliers' },
      { id: 'suppliers.delete', label: 'Delete suppliers' },
      { id: 'purchases.create', label: 'Create purchases' },
      { id: 'purchases.delete', label: 'Delete purchases' },
      { id: 'purchaseReturns.create', label: 'Create purchase returns' },
      { id: 'purchaseReturns.delete', label: 'Delete purchase returns' },
      { id: 'payables.pay', label: 'Pay suppliers' },
      { id: 'payables.deletePayment', label: 'Delete supplier payments' },
      { id: 'stockAdjust.create', label: 'Create stock adjustments' },
      { id: 'stockAdjust.delete', label: 'Delete stock adjustments' },
      { id: 'expenses.create', label: 'Create expenses' },
      { id: 'expenses.delete', label: 'Delete expenses' },
      { id: 'quotations.create', label: 'Create quotations' },
      { id: 'quotations.edit', label: 'Edit quotations' },
      { id: 'quotations.delete', label: 'Delete quotations' },
      { id: 'quotations.convert', label: 'Convert quotation to sale' },
      { id: 'priceList.update', label: 'Bulk update prices' },
      { id: 'credit.pay', label: 'Collect credit payments' },
      { id: 'credit.deletePayment', label: 'Delete credit payments' },
      { id: 'dayClose.close', label: 'Close business day' },
      { id: 'dayClose.reopen', label: 'Reopen closed day' },
      { id: 'invoices.delete', label: 'Delete invoices' },
      { id: 'returns.create', label: 'Create returns' },
      { id: 'returns.delete', label: 'Delete returns' },
      { id: 'view.profit', label: 'View profit', hint: 'POS cart, invoices, margins' },
      { id: 'view.costPrice', label: 'View cost / trade price', hint: 'Trade price & margins' },
      { id: 'discount.apply', label: 'Apply discounts', hint: 'Discount field on POS' },
    ],
  },
];

export const ROUTE_PAGES: Record<string, PageId> = {
  '/': 'pos',
  '/pos': 'pos',
  '/products': 'products',
  '/customers': 'customers',
  '/suppliers': 'suppliers',
  '/purchases': 'purchases',
  '/purchase-returns': 'purchaseReturns',
  '/payables': 'payables',
  '/stock-adjust': 'stockAdjust',
  '/stock-report': 'stockReport',
  '/purchase-report': 'purchaseReport',
  '/item-profit': 'itemProfit',
  '/aging': 'agingReport',
  '/sale-purchase-report': 'salePurchaseReport',
  '/profit-loss': 'profitLoss',
  '/audit-report': 'auditReport',
  '/expenses': 'expenses',
  '/labels': 'labels',
  '/quotations': 'quotations',
  '/price-list': 'priceList',
  '/credit': 'credit',
  '/day-close': 'dayClose',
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
  'customers',
  'invoices',
  'returns',
  'products',
  'purchases',
  'purchaseReturns',
  'suppliers',
  'payables',
  'stockAdjust',
  'stockReport',
  'purchaseReport',
  'itemProfit',
  'agingReport',
  'salePurchaseReport',
  'profitLoss',
  'auditReport',
  'expenses',
  'labels',
  'quotations',
  'priceList',
  'credit',
  'dayClose',
  'analytics',
  'templates',
  'settings',
  'users',
  'profile',
  'about',
];

/** Prefer `/` over `/pos` for the POS page. */
const PAGE_ROUTES: Partial<Record<PageId, string>> = {
  ...Object.fromEntries(
    Object.entries(ROUTE_PAGES)
      .filter(([route]) => route !== '/pos')
      .map(([route, page]) => [page, route])
  ),
  // Credit + aging live under Customer Master (legacy /credit /aging redirect).
  credit: '/customers',
  agingReport: '/customers?view=aging',
};

export function getDefaultRoute(
  role: AppRole | null | undefined,
  custom?: UserPermissions | null
): string {
  if (role === 'admin') return '/';
  const { pages } = resolvePermissions(role, custom);
  for (const page of DEFAULT_ROUTE_PRIORITY) {
    if (pages.includes(page) && PAGE_ROUTES[page]) {
      return PAGE_ROUTES[page]!;
    }
  }
  for (const page of pages) {
    if (PAGE_ROUTES[page]) return PAGE_ROUTES[page]!;
  }
  return '/auth';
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
