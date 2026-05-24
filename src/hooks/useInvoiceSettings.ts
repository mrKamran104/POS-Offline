import { useState, useEffect, useCallback } from 'react';
import { dbApi, initDatabase } from '@/lib/database';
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
    await initDatabase();
    const data = await dbApi.getInvoiceSettings();

    if (data) {
      setSettings({
        id: data.id,
        companyName: data.company_name,
        address: data.address || '',
        phone: data.phone || '',
        email: data.email || '',
        footerText: data.footer_text || '',
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const updateSettings = async (updates: Partial<InvoiceSettings>) => {
    const dbUpdates: Record<string, any> = {};
    if (updates.companyName !== undefined) dbUpdates.company_name = updates.companyName;
    if (updates.address !== undefined) dbUpdates.address = updates.address;
    if (updates.phone !== undefined) dbUpdates.phone = updates.phone;
    if (updates.email !== undefined) dbUpdates.email = updates.email;
    if (updates.footerText !== undefined) dbUpdates.footer_text = updates.footerText;

    await dbApi.updateInvoiceSettings(settings.id, dbUpdates);
    await fetchSettings();
  };

  return { settings, loading, updateSettings, refetch: fetchSettings };
}
