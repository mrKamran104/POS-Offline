import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { useAboutSettings } from '@/hooks/useAboutSettings';

/** Invoice/print settings + optional logo for A4 documents */
export function usePrintAssets() {
  const { settings, loading, updateSettings, refetch } = useInvoiceSettings();
  const { settings: about, loading: aboutLoading } = useAboutSettings();
  return {
    settings,
    logoUrl: about.logoUrl,
    loading: loading || aboutLoading,
    updateSettings,
    refetch,
  };
}
