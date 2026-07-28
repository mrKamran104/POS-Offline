import { getEditionMeta } from '@/lib/shopType';

/** Public branding assets in `/public` — product name follows build edition. */
export const BRAND = {
  get name() {
    return getEditionMeta().productName;
  },
  shortName: 'Payilo',
  /** Sidebar / auth subtitle under the product name */
  tagline: 'Smart billing for every shop',
  /** Square mark — sidebar + app icon source (PNG transparent) */
  mark: '/PayiloLogo_1.png',
  /** Full wordmark — auth & marketing (PNG transparent) */
  wordmark: '/PayiloLogo.png',
  /** Social / OG preview (JPG, solid background) */
  ogImage: '/PayiloLogo.jpg',
  /** Browser tab & PWA — copy of mark via icons:prepare */
  favicon: '/favicon.ico',
  appleTouchIcon: '/apple-touch-icon.png',
};

export type BrandLogoVariant = 'mark' | 'wordmark' | 'icon';

export const BRAND_LOGO_SRC: Record<BrandLogoVariant, string> = {
  mark: BRAND.mark,
  wordmark: BRAND.wordmark,
  icon: BRAND.mark,
};
