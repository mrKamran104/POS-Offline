/** Human titles for layout chrome / status bar */
export const ROUTE_TITLES: Record<string, string> = {
  '/': 'Sale Invoice',
  '/pos': 'Sale Invoice',
  '/customers': 'Customer Master',
  '/suppliers': 'Supplier Definition',
  '/purchases': 'Purchases',
  '/purchase-returns': 'Purchase Returns',
  '/payables': 'Supplier Payments',
  '/stock-adjust': 'Stock Adjustment',
  '/stock-report': 'Stock Report',
  '/purchase-report': 'Purchase Report',
  '/item-profit': 'Item Profit Report',
  '/aging': 'Customer Master',
  '/expenses': 'Cash Book / Expense',
  '/labels': 'Barcode Labels',
  '/quotations': 'Quotation',
  '/price-list': 'Price List',
  '/credit': 'Customer Master',
  '/day-close': 'Day Close',
  '/invoices': 'Sale Register',
  '/returns': 'Sale Register',
  '/products': 'Item Master',
  '/analytics': 'Sales Report',
  '/about': 'About',
  '/profile': 'Profile',
  '/users': 'Shop Accounts',
  '/templates': 'Invoice Setup',
  '/settings': 'Settings',
  '/auth': 'Sign In',
  '/license': 'License',
};

export function getRouteTitle(pathname: string): string {
  return ROUTE_TITLES[pathname] || 'Payilo POS';
}
