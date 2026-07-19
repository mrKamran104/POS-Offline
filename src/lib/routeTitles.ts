/** Human titles for layout chrome / status bar */
export const ROUTE_TITLES: Record<string, string> = {
  '/': 'Sale Invoice',
  '/pos': 'Sale Invoice',
  '/customers': 'Customer Definition',
  '/suppliers': 'Supplier Definition',
  '/purchases': 'Purchase / Stock In',
  '/purchase-returns': 'Purchase Return',
  '/payables': 'Supplier Payments',
  '/stock-adjust': 'Stock Adjustment',
  '/stock-report': 'Stock Report',
  '/purchase-report': 'Purchase Report',
  '/item-profit': 'Item Profit Report',
  '/aging': 'Customer Aging',
  '/expenses': 'Cash Book / Expense',
  '/labels': 'Barcode Labels',
  '/quotations': 'Quotation',
  '/price-list': 'Price List',
  '/credit': 'Credit Ledger',
  '/day-close': 'Day Close',
  '/invoices': 'Sale Register',
  '/returns': 'Sale Return',
  '/products': 'Item Master',
  '/analytics': 'Sales Report',
  '/about': 'About',
  '/profile': 'Profile',
  '/users': 'Shop Accounts',
  '/templates': 'Templates',
  '/settings': 'Settings',
  '/auth': 'Sign In',
  '/license': 'License',
};

export function getRouteTitle(pathname: string): string {
  return ROUTE_TITLES[pathname] || 'Payilo POS';
}
