/** @typedef {'admin' | 'cashier'} AppRole */

/** @typedef {'pos'|'products'|'customers'|'suppliers'|'purchases'|'purchaseReturns'|'payables'|'stockAdjust'|'stockReport'|'purchaseReport'|'itemProfit'|'agingReport'|'salePurchaseReport'|'profitLoss'|'auditReport'|'expenses'|'labels'|'quotations'|'priceList'|'credit'|'dayClose'|'invoices'|'returns'|'analytics'|'about'|'profile'|'users'|'templates'|'settings'} PageId */

/** @typedef {'products.create'|'products.edit'|'products.delete'|'customers.create'|'customers.edit'|'customers.delete'|'suppliers.create'|'suppliers.edit'|'suppliers.delete'|'purchases.create'|'purchases.edit'|'purchases.delete'|'purchaseOrders.create'|'purchaseOrders.edit'|'purchaseOrders.delete'|'purchaseReturns.create'|'purchaseReturns.delete'|'payables.pay'|'payables.deletePayment'|'stockAdjust.create'|'stockAdjust.delete'|'expenses.create'|'expenses.delete'|'quotations.create'|'quotations.edit'|'quotations.delete'|'quotations.convert'|'priceList.update'|'credit.pay'|'credit.deletePayment'|'dayClose.close'|'dayClose.reopen'|'invoices.edit'|'invoices.delete'|'returns.create'|'returns.delete'|'view.profit'|'view.costPrice'|'discount.apply'|'pos.wholesale'} ActionId */

export const ALL_PAGES = [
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

export const ALL_ACTIONS = [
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

// Pages that only an admin may ever hold — cashiers must never receive these via
// permission edits, even through a crafted API payload (mirrors ADMIN_ONLY_PAGES in
// src/pages/Users.tsx, which only enforces this in the UI).
export const ADMIN_ONLY_PAGES = ['users', 'templates', 'settings'];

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
          pages: parsed.pages.filter((p) => ALL_PAGES.includes(p) && !ADMIN_ONLY_PAGES.includes(p)),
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
  return (
    canAccessPage(perms, 'pos') ||
    canAccessPage(perms, 'products') ||
    canAccessPage(perms, 'purchases') ||
    canAccessPage(perms, 'purchaseReturns') ||
    canAccessPage(perms, 'stockAdjust') ||
    canAccessPage(perms, 'stockReport') ||
    canAccessPage(perms, 'itemProfit') ||
    canAccessPage(perms, 'labels') ||
    canAccessPage(perms, 'quotations') ||
    canAccessPage(perms, 'priceList') ||
    canAccessPage(perms, 'dayClose')
  );
}

/**
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 */
export function canReadCustomers(perms) {
  return (
    canAccessPage(perms, 'pos') ||
    canAccessPage(perms, 'customers') ||
    canAccessPage(perms, 'credit') ||
    canAccessPage(perms, 'agingReport') ||
    canAccessPage(perms, 'quotations')
  );
}

/**
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 */
export function canReadSuppliers(perms) {
  return (
    canAccessPage(perms, 'suppliers') ||
    canAccessPage(perms, 'purchases') ||
    canAccessPage(perms, 'purchaseReturns') ||
    canAccessPage(perms, 'payables') ||
    canAccessPage(perms, 'purchaseReport')
  );
}

/**
 * @param {{ pages: PageId[], actions: ActionId[] }} perms
 */
export function canReadInvoices(perms) {
  return (
    canAccessPage(perms, 'invoices') ||
    canAccessPage(perms, 'pos') ||
    canAccessPage(perms, 'analytics') ||
    canAccessPage(perms, 'returns') ||
    canAccessPage(perms, 'credit') ||
    canAccessPage(perms, 'dayClose') ||
    canAccessPage(perms, 'itemProfit') ||
    canAccessPage(perms, 'agingReport')
  );
}

/**
 * Strip invoice fields the user cannot see.
 */
function stripLineCostFields(item) {
  if (!item || typeof item !== 'object') return item;
  const copy = { ...item };
  delete copy.costPrice;
  if (Array.isArray(copy.batchAllocations)) {
    copy.batchAllocations = copy.batchAllocations.map((a) => {
      if (!a || typeof a !== 'object') return a;
      const alloc = { ...a };
      delete alloc.costPrice;
      return alloc;
    });
  }
  return copy;
}

/**
 * Strip invoice fields the user cannot see.
 */
export function stripInvoice(invoice, perms) {
  if (!invoice) return invoice;
  const out = { ...invoice };
  if (!canPerformAction(perms, 'view.profit')) {
    delete out.profit;
  }
  if (!canPerformAction(perms, 'view.costPrice') && Array.isArray(out.items)) {
    out.items = out.items.map(stripLineCostFields);
  }
  return out;
}

/**
 * Strip product fields (cost price) the user cannot see — e.g. a cashier's
 * network tab / devtools should never expose the buy price behind the UI's
 * hidden Cost column.
 */
export function stripProduct(product, perms) {
  if (!product) return product;
  if (canPerformAction(perms, 'view.costPrice')) return product;
  const out = { ...product };
  delete out.costPrice;
  // Wholesale is cost-adjacent; keep it only when cashier may sell wholesale at POS.
  if (!canPerformAction(perms, 'pos.wholesale')) {
    delete out.wholesalePrice;
  }
  return out;
}

/** Strip cost from a batch row when caller lacks view.costPrice. */
export function stripBatch(batch, perms) {
  if (!batch) return batch;
  if (canPerformAction(perms, 'view.costPrice')) return batch;
  const out = { ...batch };
  delete out.costPrice;
  return out;
}

/**
 * Strip sale-return fields the user cannot see (cost on lines + profitReversed).
 */
export function stripReturn(ret, perms) {
  if (!ret) return ret;
  const out = { ...ret };
  if (!canPerformAction(perms, 'view.profit')) {
    delete out.profitReversed;
  }
  if (!canPerformAction(perms, 'view.costPrice') && Array.isArray(out.items)) {
    out.items = out.items.map(stripLineCostFields);
  }
  return out;
}

/**
 * @param {unknown} pages
 * @param {unknown} actions
 */
export function sanitizePermissionsPayload(pages, actions) {
  const safePages = Array.isArray(pages)
    ? pages.filter((p) => ALL_PAGES.includes(p) && !ADMIN_ONLY_PAGES.includes(p))
    : [];
  const safeActions = Array.isArray(actions)
    ? actions.filter((a) => ALL_ACTIONS.includes(a))
    : [];

  if (!safePages.includes('pos') && !safePages.includes('profile')) {
    const err = new Error('Cashier must have at least POS or Profile access.');
    err.statusCode = 400;
    throw err;
  }

  return { pages: safePages, actions: safeActions };
}
