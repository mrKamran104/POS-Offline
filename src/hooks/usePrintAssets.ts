import { useEffect, useState } from 'react';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { useAboutSettings } from '@/hooks/useAboutSettings';
import { useShopBrand } from '@/contexts/ShopBrandContext';
import { resolveLogoUrl } from '@/lib/logoAsset';

/** Invoice/print settings + resolved logo for receipts and A4 documents */
export function usePrintAssets() {
  const { settings, loading, loadError, updateSettings, refetch } = useInvoiceSettings();
  const { settings: about, loading: aboutLoading } = useAboutSettings();
  const shopBrand = useShopBrand();
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (shopBrand.iconDataUrl) {
      setLogoUrl(shopBrand.iconDataUrl);
      return;
    }
    let cancelled = false;
    void resolveLogoUrl(about.logoUrl).then((resolved) => {
      if (!cancelled) setLogoUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [about.logoUrl, shopBrand.iconDataUrl]);

  const mergedSettings = settings
    ? shopBrand.locked && shopBrand.shop
      ? {
          ...settings,
          companyName: shopBrand.shop.name,
          phone: shopBrand.shop.phone || settings.phone,
          email: shopBrand.shop.email || settings.email,
          address: shopBrand.shop.address || settings.address,
        }
      : settings
    : settings;

  return {
    settings: mergedSettings,
    logoUrl,
    loading: loading || aboutLoading,
    loadError,
    settingsReady: Boolean(settings?.id) && !loadError,
    updateSettings,
    refetch,
  };
}
