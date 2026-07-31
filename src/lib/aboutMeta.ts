/**
 * About / support copy — product names come from branding.ts (edition-aware).
 */
import {
  BRAND,
  BRAND_WEBSITE,
  BRAND_WEBSITE_LABEL,
  getEditionBrand,
  getEditionReceiptLine,
  resolveBuildEdition,
  type EditionId,
} from '@/lib/branding';

export function getProductMeta(edition?: unknown) {
  const b = getEditionBrand(edition ?? resolveBuildEdition());
  return {
    name: b.name,
    tagline: b.aboutTagline,
    website: BRAND_WEBSITE,
  };
}

/** @deprecated Prefer getProductMeta(edition) — defaults to build edition. */
export const PRODUCT = getProductMeta();

export const DEVELOPER = {
  name: BRAND.shortName,
  url: BRAND_WEBSITE,
  label: BRAND_WEBSITE_LABEL,
  get shortBio() {
    return getEditionBrand(resolveBuildEdition()).shortBio;
  },
  supportLine:
    'For licensing, deployment assistance, staff onboarding, or product customisation, please contact us through the website.',
  ctaLabel: 'Contact & support',
};

/** @deprecated Prefer getEditionReceiptLine(shopType). */
export const RECEIPT_BRANDING_LINE = getEditionReceiptLine(resolveBuildEdition());

export const PAYILO_LOGO = BRAND.wordmark;

export function getSoftwareAbout(edition?: unknown): string {
  return getEditionBrand(edition ?? resolveBuildEdition()).aboutBlurb;
}

/** @deprecated Prefer getSoftwareAbout(edition). */
export const SOFTWARE_ABOUT = getSoftwareAbout();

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

export type { EditionId };
