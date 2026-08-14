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
 * Active product branding from the locked edition (SHOP_TYPE / app info).
 * Locked shop JWT overrides display name / tagline / window title.
 */
export function useEditionBrand(): EditionBrand & { edition: EditionId } {
  const { info } = useAppInfo();
  const shopBrand = useShopBrand();

  return useMemo(() => {
    const edition = normalizeEdition(
      info?.shopType || info?.shopTypeMode || resolveBuildEdition()
    );
    const brand = getEditionBrand(edition);
    const shop = shopBrand.shop;
    if (!shop?.name) return { ...brand, edition };
    const tagline = shop.tagline || brand.tagline;
    const short = shop.shortName || shop.name;
    const shortTag = shop.shortTagline || tagline;
    return {
      ...brand,
      edition,
      name: shop.name,
      shortName: short,
      tagline,
      windowTitle: `${short} | ${shortTag}`,
    };
  }, [info?.shopType, info?.shopTypeMode, shopBrand.shop]);
}
