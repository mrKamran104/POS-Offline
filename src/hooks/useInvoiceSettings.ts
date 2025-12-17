import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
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
    const { data, error } = await supabase
      .from('invoice_settings')
      .select('*')
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('Error fetching invoice settings:', error);
      return;
    }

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

    const { error } = await supabase
      .from('invoice_settings')
      .update(dbUpdates)
      .eq('id', settings.id);

    if (error) throw error;
    await fetchSettings();
  };

  return { settings, loading, updateSettings, refetch: fetchSettings };
}
