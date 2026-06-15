import { useState, useEffect, useCallback } from 'react';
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

export function useInvoiceSettings() {
  const [settings, setSettings] = useState<InvoiceSettings>(defaultSettings);
  const [loading, setLoading] = useState(true);

  const fetchSettings = useCallback(async () => {
    try {
      const data = await api.getInvoiceSettings();
      setSettings({
        id: data.id,
        companyName: data.companyName,
        address: data.address || '',
        phone: data.phone || '',
        email: data.email || '',
        footerText: data.footerText || '',
        templateConfig: mergePrintTemplate(data.templateConfig),
      });
    } catch (error) {
      console.error('Error fetching invoice settings:', error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const updateSettings = async (updates: Partial<InvoiceSettings>) => {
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

  return { settings, loading, updateSettings, refetch: fetchSettings };
}
