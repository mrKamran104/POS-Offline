import { useMemo } from 'react';
import { useAppInfo } from '@/hooks/useAppInfo';
import {
  getEditionBrand,
  normalizeEdition,
  resolveBuildEdition,
  type EditionBrand,
  type EditionId,
} from '@/lib/branding';

/**
 * Active product branding from the locked edition (SHOP_TYPE / app info).
 * Do not use invoice-settings shopType here — logged-out defaults and stale DB
 * rows can still say "pharmacy" while the build is Retail.
 */
export function useEditionBrand(): EditionBrand & { edition: EditionId } {
  const { info } = useAppInfo();

  return useMemo(() => {
    const edition = normalizeEdition(
      info?.shopType || info?.shopTypeMode || resolveBuildEdition()
    );
    const brand = getEditionBrand(edition);
    return { ...brand, edition };
  }, [info?.shopType, info?.shopTypeMode]);
}
