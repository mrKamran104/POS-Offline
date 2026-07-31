import { useEffect, useState } from 'react';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { useAboutSettings } from '@/hooks/useAboutSettings';
import { resolveLogoUrl } from '@/lib/logoAsset';

/** Invoice/print settings + resolved logo for receipts and A4 documents */
export function usePrintAssets() {
  const { settings, loading, loadError, updateSettings, refetch } = useInvoiceSettings();
  const { settings: about, loading: aboutLoading } = useAboutSettings();
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void resolveLogoUrl(about.logoUrl).then((resolved) => {
      if (!cancelled) setLogoUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [about.logoUrl]);

  return {
    settings,
    logoUrl,
    loading: loading || aboutLoading,
    loadError,
    settingsReady: Boolean(settings?.id) && !loadError,
    updateSettings,
    refetch,
  };
}
