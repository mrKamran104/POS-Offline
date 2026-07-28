import { getEditionMeta } from '@/lib/shopType';

/** Human titles for layout chrome / status bar */
export const ROUTE_TITLES: Record<string, string> = {
  '/pos': 'Point of Sale',
  '/customers': 'Customers',
  '/suppliers': 'Suppliers',
  '/purchases': 'Purchases',
  '/supplier-payments': 'Supplier Payments',
  '/stock-adjust': 'Stock Adjust',
  '/stock-report': 'Stock Report',
  '/purchase-report': 'Purchase Report',
  '/item-profit': 'Item Profit',
  '/expenses': 'Expenses',
  '/quotations': 'Quotations',
  '/day-close': 'Day Close',
  '/sales': 'Sales',
  '/products': 'Products',
  '/sales-report': 'Sales Report',
  '/profit-loss': 'Profit & Loss',
  '/audit-log': 'Audit Log',
  '/about': 'About',
  '/profile': 'Profile',
  '/users': 'Users',
  '/templates': 'Invoice Setup',
  '/settings': 'Settings',
  '/auth': 'Sign In',
  '/license': 'License',
};

export function getRouteTitle(pathname: string): string {
  return ROUTE_TITLES[pathname] || getEditionMeta().productName;
}
