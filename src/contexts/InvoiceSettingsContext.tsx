import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { api } from '@/lib/api';
import { InvoiceSettings } from '@/types/pos';
import { DEFAULT_PRINT_TEMPLATE, mergePrintTemplate } from '@/lib/print/types';

const defaultSettings: InvoiceSettings = {
  id: '',
  companyName: 'POS System',
  address: '',
  phone: '',
  email: '',
  footerText: 'Thank you for your business!',
  templateConfig: DEFAULT_PRINT_TEMPLATE,
};

interface InvoiceSettingsContextType {
  settings: InvoiceSettings;
  loading: boolean;
  /** True when fetch failed or settings id is missing after load. */
  loadError: boolean;
  updateSettings: (updates: Partial<InvoiceSettings>) => Promise<void>;
  refetch: () => Promise<void>;
}

const InvoiceSettingsContext = createContext<InvoiceSettingsContextType | undefined>(undefined);

export function InvoiceSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<InvoiceSettings>(defaultSettings);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const fetchSettings = useCallback(async () => {
    try {
      const data = await api.getInvoiceSettings();
      if (!data?.id) {
        setLoadError(true);
        setLoading(false);
        return;
      }
      setSettings({
        id: data.id,
        companyName: data.companyName,
        address: data.address || '',
        phone: data.phone || '',
        email: data.email || '',
        footerText: data.footerText || '',
        templateConfig: mergePrintTemplate(data.templateConfig),
      });
      setLoadError(false);
    } catch (error) {
      console.error('Error fetching invoice settings:', error);
      setLoadError(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const updateSettings = async (updates: Partial<InvoiceSettings>) => {
    if (!settings.id) {
      throw new Error('Invoice settings not loaded');
    }
    await api.updateInvoiceSettings(settings.id, {
      companyName: updates.companyName ?? settings.companyName,
      address: updates.address ?? settings.address,
      phone: updates.phone ?? settings.phone,
      email: updates.email ?? settings.email,
      footerText: updates.footerText ?? settings.footerText,
      templateConfig: updates.templateConfig ?? settings.templateConfig,
    });
    await fetchSettings();
  };

  return (
    <InvoiceSettingsContext.Provider
      value={{ settings, loading, loadError, updateSettings, refetch: fetchSettings }}
    >
      {children}
    </InvoiceSettingsContext.Provider>
  );
}

export function useInvoiceSettings() {
  const context = useContext(InvoiceSettingsContext);
  if (!context) {
    throw new Error('useInvoiceSettings must be used within InvoiceSettingsProvider');
  }
  return context;
}
