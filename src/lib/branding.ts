import { getCachedShopBrand } from '@/lib/shopBrand';

/**
 * Single source of truth for product branding.
 * Change names/taglines here — fallback when JWT has no `app` block.
 * Receipts use JWT `shop`. Sidebar / login / window title use JWT `app`.
 *
 * Editions (from SHOP_TYPE / VITE_SHOP_TYPE):
 *   pharmacy → Payilo Pharmacy  (default)
 *   general  → Payilo Retail
 */
export type EditionId = 'pharmacy' | 'general';

/** Default when env / metadata missing. */
const DEFAULT_EDITION: EditionId = 'pharmacy';

export const BRAND_WEBSITE = 'https://payilo.vercel.app/';
export const BRAND_WEBSITE_LABEL = 'payilo.vercel.app';

export type EditionBrand = {
  id: EditionId;
  /** Window, sidebar, About, installer display name */
  name: string;
  shortName: string;
  /** Under the product name in auth / sidebar */
  tagline: string;
  /** Electron / browser document title (`Name | Tagline`) */
  windowTitle: string;
  /** Fixed line on thermal + A4 prints */
  receiptLine: string;
  aboutTagline: string;
  aboutBlurb: string;
  shortBio: string;
  /** electron-builder artifact stem (no spaces) */
  installerStem: string;
};

function withWindowTitle<T extends Omit<EditionBrand, 'windowTitle'>>(brand: T): EditionBrand {
  return {
    ...brand,
    windowTitle: `${brand.name} | ${brand.tagline}`,
  };
}

/**
 * Edit edition copy here only.
 */
const EDITION_BRANDS: Record<EditionId, EditionBrand> = {
  pharmacy: withWindowTitle({
    id: 'pharmacy',
    name: 'Payilo Pharmacy',
    shortName: 'Payilo',
    tagline: 'Smart Billing for Pharmacies',
    receiptLine: `Powered by Payilo Pharmacy | Visit ${BRAND_WEBSITE_LABEL}`,
    aboutTagline: 'Professional pharmacy POS for medical stores',
    aboutBlurb:
      'Payilo Pharmacy is an offline-capable system for medical stores. It covers sales invoicing, batch & expiry stock, purchasing, and operational reports, with thermal and A4 printing and local data on your machine.',
    shortBio:
      'Payilo Pharmacy is developed for medical stores that need reliable billing, batch & expiry control, and offline use on a shop computer.',
    installerStem: 'PayiloPharmacy',
  }),
  general: withWindowTitle({
    id: 'general',
    name: 'Payilo Retail',
    shortName: 'Payilo',
    tagline: 'Smart billing for every shop',
    receiptLine: `Powered by Payilo Retail | Visit ${BRAND_WEBSITE_LABEL}`,
    aboutTagline: 'Professional point of sale for single-shop retail',
    aboutBlurb:
      'Payilo Retail is an offline-capable retail system for a single shop. It covers sales invoicing, inventory, purchasing, customer credit, and operational reports, with thermal and A4 printing and local data storage on your machine.',
    shortBio:
      'Payilo Retail is developed for retail operations that require reliable billing, inventory control, and reporting — including offline use on a shop computer.',
    installerStem: 'PayiloRetail',
  }),
};

/** Assets shared by both editions (`/public`). */
const BRAND_ASSETS = {
  mark: '/PayiloLogo_1.png',
  wordmark: '/PayiloLogo.png',
  ogImage: '/PayiloLogo.jpg',
  favicon: '/favicon.ico',
  appleTouchIcon: '/apple-touch-icon.png',
} as const;

/**
 * Normalize any raw shop / build mode to an edition.
 * Legacy `choose` / empty → default pharmacy.
 */
export function normalizeEdition(raw: unknown): EditionId {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'general' || v === 'retail' || v === 'grocery' || v === 'kiryana') return 'general';
  if (v === 'pharmacy' || v === 'medical') return 'pharmacy';
  return DEFAULT_EDITION;
}

export function getEditionBrand(edition?: unknown): EditionBrand {
  return EDITION_BRANDS[normalizeEdition(edition)];
}

/** Product display name for the active edition. */
export function getEditionProductName(edition?: unknown): string {
  return getEditionBrand(edition).name;
}

/** Fallback when shop company name is empty (reports / labels). */
export function getEditionShopFallback(edition?: unknown): string {
  return getEditionBrand(edition).name;
}

export function getEditionReceiptLine(edition?: unknown): string {
  return getEditionBrand(edition).receiptLine;
}

export type PrintPromoKind = 'thermal' | 'a4' | 'report';

/** Locked `app` promo for that surface; empty hides Payilo. No JWT → Payilo line from branding.ts. */
export function getReceiptPromoLine(
  edition?: unknown,
  kind: PrintPromoKind = 'report'
): string {
  const cached = getCachedShopBrand();
  const pick = (promoThermal?: string, promoA4?: string, promoReport?: string) => {
    if (kind === 'thermal') return promoThermal || '';
    if (kind === 'a4') return promoA4 || '';
    return promoReport || '';
  };
  if (cached?.app?.name) {
    return pick(cached.app.promoThermal, cached.app.promoA4, cached.app.promoReport);
  }
  if (cached?.shop?.name) {
    return pick(cached.shop.promoThermal, cached.shop.promoA4, cached.shop.promoReport);
  }
  return getEditionReceiptLine(edition);
}

/**
 * Build-time edition from Vite env (set in vite.config from SHOP_TYPE).
 * Use before appInfo loads (auth splash, static BRAND).
 */
export function resolveBuildEdition(): EditionId {
  try {
    const vite = (import.meta as ImportMeta & { env?: Record<string, string> }).env;
    return normalizeEdition(vite?.VITE_SHOP_TYPE || DEFAULT_EDITION);
  } catch {
    return DEFAULT_EDITION;
  }
}

const buildBrand = getEditionBrand(resolveBuildEdition());

/**
 * Static brand for the baked edition (icons + default copy).
 * Prefer `getEditionBrand(shopType)` when runtime edition is known.
 */
export const BRAND = {
  name: buildBrand.name,
  shortName: buildBrand.shortName,
  tagline: buildBrand.tagline,
  windowTitle: buildBrand.windowTitle,
  receiptLine: buildBrand.receiptLine,
  aboutTagline: buildBrand.aboutTagline,
  aboutBlurb: buildBrand.aboutBlurb,
  shortBio: buildBrand.shortBio,
  installerStem: buildBrand.installerStem,
  website: BRAND_WEBSITE,
  websiteLabel: BRAND_WEBSITE_LABEL,
  ...BRAND_ASSETS,
};

export type BrandLogoVariant = 'mark' | 'wordmark' | 'icon';

export const BRAND_LOGO_SRC: Record<BrandLogoVariant, string> = {
  mark: BRAND.mark,
  wordmark: BRAND.wordmark,
  icon: BRAND.mark,
};
