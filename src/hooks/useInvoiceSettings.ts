import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { InvoiceSettings } from '@/types/pos';

const defaultSettings: InvoiceSettings = {
  id: '',
  companyName: 'POS System',
  address: '',
  phone: '',
  email: '',
  footerText: 'Thank you for your business!',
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
      companyName: updates.companyName,
      address: updates.address,
      phone: updates.phone,
      email: updates.email,
      footerText: updates.footerText,
    });
    await fetchSettings();
  };

  return { settings, loading, updateSettings, refetch: fetchSettings };
}
