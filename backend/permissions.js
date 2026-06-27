/** @typedef {'admin' | 'cashier'} AppRole */

/** @typedef {'dashboard'|'pos'|'products'|'customers'|'invoices'|'returns'|'analytics'|'about'|'profile'|'users'|'templates'|'settings'} PageId */

/** @typedef {'products.create'|'products.edit'|'products.delete'|'customers.create'|'customers.edit'|'customers.delete'|'invoices.delete'|'returns.create'|'returns.delete'|'view.profit'|'view.costPrice'|'discount.apply'} ActionId */

export const ALL_PAGES = [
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

export const ALL_ACTIONS = [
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

export const CASHIER_DEFAULT_PAGES = [
  'pos',
  'customers',
  'invoices',
  'returns',
  'about',
  'profile',
];

export const CASHIER_DEFAULT_ACTIONS = [
  'customers.create',
  'customers.edit',
  'returns.create',
  'discount.apply',
];

/**
 * @param {AppRole} role
 * @param {string | null | undefined} permissionsJson
 */
export function resolvePermissions(role, permissionsJson) {
  if (role === 'admin') {
    return { pages: [...ALL_PAGES], actions: [...ALL_ACTIONS] };
  }

  if (permissionsJson) {
    try {
      const parsed = JSON.parse(permissionsJson);
      if (Array.isArray(parsed.pages) && Array.isArray(parsed.actions)) {
        return {
          pages: parsed.pages.filter((p) => ALL_PAGES.includes(p)),
          actions: parsed.actions.filter((a) => ALL_ACTIONS.includes(a)),
        };
      }
    } catch {
      // fall through to defaults
    }
  }

  return {
    pages: [...CASHIER_DEFAULT_PAGES],
    actions: [...CASHIER_DEFAULT_ACTIONS],
  };
}

/**
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 * @param {PageId} page
 */
export function canAccessPage(perms, page) {
  return perms.pages.includes(page);
}

/**
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 * @param {ActionId} action
 */
export function canPerformAction(perms, action) {
  return perms.actions.includes(action);
}

/**
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 */
export function canReadProducts(perms) {
  return canAccessPage(perms, 'pos') || canAccessPage(perms, 'products');
}

/**
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 */
export function canReadCustomers(perms) {
  return canAccessPage(perms, 'pos') || canAccessPage(perms, 'customers');
}

/**
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 */
export function canReadInvoices(perms) {
  return (
    canAccessPage(perms, 'invoices') ||
    canAccessPage(perms, 'dashboard') ||
    canAccessPage(perms, 'analytics') ||
    canAccessPage(perms, 'returns')
  );
}

/**
 * @param {object} product
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 */
export function stripProduct(product, perms) {
  if (canPerformAction(perms, 'view.costPrice')) {
    return product;
  }
  const { costPrice, ...rest } = product;
  return rest;
}

/**
 * @param {object} invoice
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 */
export function stripInvoice(invoice, perms) {
  if (canPerformAction(perms, 'view.profit')) {
    return invoice;
  }
  const { profit, ...rest } = invoice;
  return rest;
}

/**
 * @param {unknown} pages
 * @param {unknown} actions
 */
export function sanitizePermissionsPayload(pages, actions) {
  return {
    pages: Array.isArray(pages) ? pages.filter((p) => ALL_PAGES.includes(p)) : [],
    actions: Array.isArray(actions) ? actions.filter((a) => ALL_ACTIONS.includes(a)) : [],
  };
}
