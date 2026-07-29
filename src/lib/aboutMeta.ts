/** Product & support copy for the About page */
export const PRODUCT = {
  name: 'Payilo POS',
  tagline: 'Professional point of sale for single-shop retail',
  website: 'https://payilo.vercel.app/',
} as const;

export const DEVELOPER = {
  name: 'Payilo',
  url: 'https://payilo.vercel.app/',
  label: 'payilo.vercel.app',
  shortBio:
    'Payilo POS is developed for retail operations that require reliable billing, inventory control, and reporting — including offline use on a shop computer.',
  supportLine:
    'For licensing, deployment assistance, staff onboarding, or product customisation, please contact us through the website.',
  ctaLabel: 'Contact & support',
} as const;

/** Hardcoded on every sale receipt (thermal + A4). Not editable in Templates. */
export const RECEIPT_BRANDING_LINE = 'Powered by Payilo POS | Visit payilo.vercel.app';

export const PAYILO_LOGO = '/PayiloLogo.png';

export const SOFTWARE_ABOUT =
  'Payilo POS is an offline-capable retail system for a single shop. It covers sales invoicing, inventory, purchasing, customer credit, and operational reports, with thermal and A4 printing and local data storage on your machine.';

export const SOFTWARE_HIGHLIGHTS = [
  'Offline capable',
  'Local data storage',
  'Thermal & A4 printing',
  'Single-shop deployment',
] as const;

export const SOFTWARE_FEATURES = [
  {
    title: 'Sales & checkout',
    description:
      'Barcode-assisted invoicing, retail and wholesale pricing, held bills, and receipt printing after sale.',
  },
  {
    title: 'Inventory management',
    description:
      'Item master, alternate barcodes, price maintenance, stock adjustments, and low-stock alerts.',
  },
  {
    title: 'Purchasing & payables',
    description:
      'Supplier purchases, purchase returns, outstanding balances, and payment recording.',
  },
  {
    title: 'Customers & credit',
    description:
      'Customer records for repeat trade, credit sales, collections, and aging analysis.',
  },
  {
    title: 'Reporting & close of day',
    description:
      'Sales, stock, purchase, and profitability reports, with optional end-of-day cash reconciliation.',
  },
  {
    title: 'Desktop operations',
    description:
      'Windows desktop installation, print templates, and licensed distribution.',
  },
] as const;
