/**
 * About / support copy — product names come from branding.ts (edition-aware).
 */
import { getCachedShopBrand } from '@/lib/shopBrand';
import {
  BRAND,
  BRAND_WEBSITE,
  BRAND_WEBSITE_LABEL,
  getEditionBrand,
  resolveBuildEdition,
} from '@/lib/branding';

export const DEVELOPER = {
  get name() {
    return getCachedShopBrand()?.app?.shortName?.trim() || BRAND.shortName;
  },
  url: BRAND_WEBSITE,
  label: BRAND_WEBSITE_LABEL,
  get shortBio() {
    return getEditionBrand(resolveBuildEdition()).shortBio;
  },
  supportLine:
    'For licensing, deployment assistance, staff onboarding, or product customisation, please contact us through the website.',
  ctaLabel: 'Contact & support',
};

export const PAYILO_LOGO = BRAND.wordmark;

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
      'Barcode-assisted invoicing, retail and wholesale pricing, held bills, and thermal / A4 printing after sale.',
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
      'Windows desktop installation, Invoice Setup (thermal + A4), and licensed distribution.',
  },
] as const;
