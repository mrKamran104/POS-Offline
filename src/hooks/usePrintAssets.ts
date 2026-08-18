import { useEffect, useState } from 'react';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { useAboutSettings } from '@/hooks/useAboutSettings';
import { useShopBrand } from '@/contexts/ShopBrandContext';
import { applyBrandPrint } from '@/lib/applyBrandPrint';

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
    if (shopBrand.shop?.name) {
      setLogoUrl(null);
      return;
    }
    let cancelled = false;
    void resolveLogoUrl(about.logoUrl).then((resolved) => {
      if (!cancelled) setLogoUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [about.logoUrl, shopBrand.iconDataUrl, shopBrand.shop?.name]);

  const mergedSettings = settings
    ? shopBrand.shop?.name
      ? {
          ...settings,
          companyName: shopBrand.shop.name,
          phone: shopBrand.shop.phone || '',
          email: shopBrand.shop.email || '',
          address: shopBrand.shop.address || '',
          footerText: shopBrand.shop.footerText || '',
          templateConfig: applyBrandPrint(settings.templateConfig, shopBrand.print),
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
