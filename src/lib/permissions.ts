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
  | 'purchases.edit'
  | 'purchases.delete'
  | 'purchaseOrders.create'
  | 'purchaseOrders.edit'
  | 'purchaseOrders.delete'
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
  | 'invoices.edit'
  | 'invoices.delete'
  | 'returns.create'
  | 'returns.delete'
  | 'view.profit'
  | 'view.costPrice'
  | 'discount.apply'
  | 'pos.wholesale';

export interface UserPermissions {
  pages: PageId[];
  actions: ActionId[];
}

const ALL_PAGES: PageId[] = [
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

const ALL_ACTIONS: ActionId[] = [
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
  'purchases.edit',
  'purchases.delete',
  'purchaseOrders.create',
  'purchaseOrders.edit',
  'purchaseOrders.delete',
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
  'invoices.edit',
  'invoices.delete',
  'returns.create',
  'returns.delete',
  'view.profit',
  'view.costPrice',
  'discount.apply',
  'pos.wholesale',
];

/** Pages cashiers must never hold — mirrors backend/permissions.js ADMIN_ONLY_PAGES. */
const ADMIN_ONLY_PAGES: PageId[] = ['users', 'templates', 'settings'];

const ADMIN_PERMISSIONS: UserPermissions = {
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
      { id: 'products', label: 'Products', hint: 'Inventory · tabs: Master / Price List / Labels' },
      { id: 'customers', label: 'Customers', hint: 'Customer database · credit ledger & aging under same page' },
      { id: 'suppliers', label: 'Suppliers', hint: 'Supplier database' },
      { id: 'purchases', label: 'Purchases', hint: 'Buy stock · return from bill detail' },
      { id: 'purchaseReturns', label: 'Purchase Returns', hint: 'Return from purchase bill · history' },
      { id: 'payables', label: 'Supplier Payments', hint: 'Pay supplier balances' },
      { id: 'stockAdjust', label: 'Stock Adjust', hint: 'Damage / opening / manual stock' },
      { id: 'stockReport', label: 'Stock Report', hint: 'Qty & valuation' },
      { id: 'purchaseReport', label: 'Purchase Report', hint: 'Purchases by date/supplier' },
      { id: 'itemProfit', label: 'Item Profit Report', hint: 'Profit by item / category' },
      { id: 'profitLoss', label: 'Profit & Loss', hint: 'Period P&L · Tax Register is a tab on this page' },
      { id: 'agingReport', label: 'Customer Aging', hint: 'Reports → Customer Aging, or Customers → Aging' },
      { id: 'salePurchaseReport', label: 'Sale & Purchase', hint: 'Sales Report → Compare tab' },
      { id: 'auditReport', label: 'Audit Log', hint: 'User actions log' },
      { id: 'expenses', label: 'Expenses', hint: 'Shop expenses' },
      { id: 'labels', label: 'Barcode Labels tab', hint: 'Products → Labels (print thermal labels)' },
      { id: 'quotations', label: 'Quotations', hint: 'Estimate → convert to sale' },
      { id: 'priceList', label: 'Price List tab', hint: 'Products → Price List (bulk rates)' },
      { id: 'credit', label: 'Credit Ledger', hint: 'Customers → Account (collections & statement)' },
      { id: 'dayClose', label: 'Day Close', hint: 'End-of-day cash summary' },
      { id: 'invoices', label: 'Sales', hint: 'Sales history · print / export · return from bill detail' },
      { id: 'returns', label: 'Sale Returns', hint: 'Sales → Return from bill detail / Returns history' },
      { id: 'analytics', label: 'Sales Report', hint: 'Reports & charts' },
      { id: 'about', label: 'About', hint: 'Software information' },
      { id: 'profile', label: 'Profile', hint: 'Own account settings' },
      { id: 'users', label: 'Users', hint: 'Admin setup · create cashiers & page access' },
      { id: 'templates', label: 'Brand Studio', hint: 'Dev only · sign shop branding JWT' },
      { id: 'settings', label: 'Settings', hint: 'Admin setup · tax, day close, stock alerts' },
    ],
  },
  {
    id: 'actions',
    title: 'Actions & data',
    description: 'Create / edit / delete per area.',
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
      { id: 'purchases.edit', label: 'Edit saved purchases', hint: 'Notes, payment, due date' },
      { id: 'purchases.delete', label: 'Delete purchases' },
      { id: 'purchaseOrders.create', label: 'Create purchase orders' },
      { id: 'purchaseOrders.edit', label: 'Edit / cancel purchase orders' },
      { id: 'purchaseOrders.delete', label: 'Delete purchase orders' },
      { id: 'purchaseReturns.create', label: 'Create purchase returns' },
      { id: 'purchaseReturns.delete', label: 'Delete purchase returns' },
      { id: 'payables.pay', label: 'Pay suppliers' },
      { id: 'payables.deletePayment', label: 'Delete supplier payments' },
      { id: 'stockAdjust.create', label: 'Create stock adjustments' },
      { id: 'stockAdjust.delete', label: 'Delete stock adjustments' },
      { id: 'expenses.create', label: 'Create expenses' },
      { id: 'expenses.delete', label: 'Delete expenses' },
      { id: 'quotations.create', label: 'Create quotations' },
      { id: 'quotations.edit', label: 'Edit quotations', hint: 'Open quote in POS' },
      { id: 'quotations.delete', label: 'Delete quotations' },
      { id: 'quotations.convert', label: 'Convert quotation to sale' },
      { id: 'priceList.update', label: 'Bulk update prices' },
      { id: 'credit.pay', label: 'Collect credit payments' },
      { id: 'credit.deletePayment', label: 'Delete credit payments' },
      { id: 'dayClose.close', label: 'Close business day' },
      { id: 'dayClose.reopen', label: 'Reopen closed day' },
      { id: 'invoices.edit', label: 'Modify saved invoices', hint: 'Open bill in POS to edit' },
      { id: 'invoices.delete', label: 'Delete invoices' },
      { id: 'returns.create', label: 'Create returns' },
      { id: 'returns.delete', label: 'Delete returns' },
      { id: 'view.profit', label: 'View profit', hint: 'POS cart, invoices, margins' },
      { id: 'view.costPrice', label: 'View cost / trade price', hint: 'Trade price & margins' },
      { id: 'discount.apply', label: 'Apply discounts', hint: 'Discount field on POS' },
      { id: 'pos.wholesale', label: 'Wholesale prices', hint: 'Switch POS to wholesale rates' },
    ],
  },
];

/** Grouped module actions for the access sheet. */
export const PERMISSION_ACTION_MODULES: { module: string; ids: ActionId[] }[] = [
  {
    module: 'Products & pricing',
    ids: ['products.create', 'products.edit', 'products.delete', 'priceList.update'],
  },
  {
    module: 'Customers & credit',
    ids: ['customers.create', 'customers.edit', 'customers.delete', 'credit.pay', 'credit.deletePayment'],
  },
  {
    module: 'Suppliers & payables',
    ids: ['suppliers.create', 'suppliers.edit', 'suppliers.delete', 'payables.pay', 'payables.deletePayment'],
  },
  {
    module: 'Purchasing',
    ids: [
      'purchases.create',
      'purchases.edit',
      'purchases.delete',
      'purchaseOrders.create',
      'purchaseOrders.edit',
      'purchaseOrders.delete',
      'purchaseReturns.create',
      'purchaseReturns.delete',
    ],
  },
  {
    module: 'Sales & POS',
    ids: [
      'quotations.create',
      'quotations.edit',
      'quotations.delete',
      'quotations.convert',
      'invoices.edit',
      'invoices.delete',
      'returns.create',
      'returns.delete',
      'discount.apply',
      'pos.wholesale',
    ],
  },
  {
    module: 'Stock & expenses',
    ids: ['stockAdjust.create', 'stockAdjust.delete', 'expenses.create', 'expenses.delete'],
  },
  {
    module: 'Day close & sensitive',
    ids: ['dayClose.close', 'dayClose.reopen', 'view.profit', 'view.costPrice'],
  },
];

const ROUTE_PAGES: Record<string, PageId> = {
  '/pos': 'pos',
  '/products': 'products',
  '/customers': 'customers',
  '/suppliers': 'suppliers',
  '/purchases': 'purchases',
  '/supplier-payments': 'payables',
  '/vouchers': 'payables',
  '/stock-adjust': 'stockAdjust',
  '/stock-report': 'stockReport',
  '/purchase-report': 'purchaseReport',
  '/item-profit': 'itemProfit',
  '/profit-loss': 'profitLoss',
  '/tax-register': 'profitLoss',
  '/audit-log': 'auditReport',
  '/expenses': 'expenses',
  '/quotations': 'quotations',
  '/day-close': 'dayClose',
  '/sales': 'invoices',
  '/sales-report': 'analytics',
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
      pages: custom.pages.filter((p) => ALL_PAGES.includes(p) && !ADMIN_ONLY_PAGES.includes(p)),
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

/** Canonical path for each page (hub tabs use query strings). */
const PAGE_ROUTES: Partial<Record<PageId, string>> = {
  ...Object.fromEntries(Object.entries(ROUTE_PAGES).map(([route, page]) => [page, route])),
  purchaseReturns: '/purchases?return=1',
  returns: '/sales?return=1',
  credit: '/customers',
  agingReport: '/customers?view=aging',
  labels: '/products?tab=labels',
  priceList: '/products?tab=rates',
  salePurchaseReport: '/sales-report?tab=compare',
  profitLoss: '/profit-loss',
};

export function getDefaultRoute(
  role: AppRole | null | undefined,
  custom?: UserPermissions | null
): string {
  if (role === 'admin') return '/pos';
  const { pages } = resolvePermissions(role, custom);
  for (const page of DEFAULT_ROUTE_PRIORITY) {
    if (!import.meta.env.DEV && page === 'templates') continue;
    if (pages.includes(page) && PAGE_ROUTES[page]) {
      return PAGE_ROUTES[page]!;
    }
  }
  for (const page of pages) {
    if (PAGE_ROUTES[page]) return PAGE_ROUTES[page]!;
  }
  return '/profile';
}

export function parseUserPermissions(raw: unknown): UserPermissions | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as { pages?: unknown; actions?: unknown };
  if (!Array.isArray(data.pages) || !Array.isArray(data.actions)) return null;
  return {
    pages: data.pages.filter(
      (p): p is PageId => ALL_PAGES.includes(p as PageId) && !ADMIN_ONLY_PAGES.includes(p as PageId)
    ),
    actions: data.actions.filter((a): a is ActionId => ALL_ACTIONS.includes(a as ActionId)),
  };
}
