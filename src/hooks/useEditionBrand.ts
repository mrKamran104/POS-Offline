import { useMemo } from 'react';
import { useAppInfo } from '@/hooks/useAppInfo';
import { useShopBrand } from '@/contexts/ShopBrandContext';
import {
  getEditionBrand,
  normalizeEdition,
  resolveBuildEdition,
  type EditionBrand,
  type EditionId,
} from '@/lib/branding';

/**
 * Product chrome from JWT `app` (sidebar / login / window title).
 * Missing `app` → Payilo edition defaults. Receipts use `shop`, not this.
 */
export function useEditionBrand(): EditionBrand & { edition: EditionId } {
  const { info } = useAppInfo();
  const shopBrand = useShopBrand();

  return useMemo(() => {
    const edition = normalizeEdition(
      info?.shopType || info?.shopTypeMode || resolveBuildEdition()
    );
    const brand = getEditionBrand(edition);
    const app = shopBrand.app;
    if (!app?.name) return { ...brand, edition };
    const tagline = app.tagline || brand.tagline;
    return {
      ...brand,
      edition,
      name: app.name,
      shortName: app.shortName || brand.shortName,
      tagline,
      windowTitle: `${app.name} | ${tagline}`,
    };
  }, [info?.shopType, info?.shopTypeMode, shopBrand.app]);
}
