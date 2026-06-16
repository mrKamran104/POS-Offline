/** Hard-coded product & developer info for the About page */
export const PRODUCT = {
  name: 'Payilo POS',
  tagline: 'Smart billing & sales management for shops',
  website: 'https://mrkamran.web.app/',
} as const;

export const DEVELOPER = {
  name: 'Kamran',
  url: 'https://mrkamran.web.app/',
  label: 'mrkamran.web.app',
  shortBio: 'Full-stack developer focused on practical business software for local shops.',
} as const;

export const PAYILO_LOGO = '/PayiloLogo.png';

/** Short summary — what this software is */
export const SOFTWARE_ABOUT =
  'Payilo POS is built for single-shop retail in Pakistan: ring up sales, track stock, manage customers, print thermal receipts, and review daily performance — all from one simple screen. Works in the browser or as an offline desktop app.';

export const SOFTWARE_FEATURES = [
  {
    title: 'Point of Sale',
    description: 'Quick checkout, discounts, and instant thermal receipts for customers.',
  },
  {
    title: 'Inventory & products',
    description: 'Add products, track stock, and get low-stock alerts before you run out.',
  },
  {
    title: 'Customers & invoices',
    description: 'Save customer details, view invoice history, and reprint anytime.',
  },
  {
    title: 'Returns',
    description: 'Process returns cleanly — stock and totals stay accurate.',
  },
  {
    title: 'Analytics & reports',
    description: 'See sales, profit, and trends. Print A4 reports for any date range.',
  },
  {
    title: 'Desktop & offline',
    description: 'Install on your shop PC — your data stays local and safe across updates.',
  },
] as const;
