import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export interface AboutSettings {
  id: string;
  logoUrl: string | null;
  companyDescription: string | null;
  additionalInfo: string | null;
  developerFooterHtml: string | null;
}

export function useAboutSettings() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<AboutSettings>({
    id: '',
    logoUrl: null,
    companyDescription: 'Welcome to our Point of Sale system.',
    additionalInfo: null,
    developerFooterHtml: null,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user) {
      fetchSettings();
    }
  }, [user]);

  const fetchSettings = async () => {
    const { data, error } = await supabase
      .from('about_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    
    if (error) {
      console.error('Error fetching about settings:', error);
      setLoading(false);
      return;
    }
    
    if (data) {
      setSettings({
        id: data.id,
        logoUrl: data.logo_url,
        companyDescription: data.company_description,
        additionalInfo: data.additional_info,
        developerFooterHtml: data.developer_footer_html,
      });
    }
    setLoading(false);
  };

  const updateSettings = async (updates: Partial<Omit<AboutSettings, 'id'>>) => {
    const dbUpdates: Record<string, any> = {};
    if (updates.logoUrl !== undefined) dbUpdates.logo_url = updates.logoUrl;
    if (updates.companyDescription !== undefined) dbUpdates.company_description = updates.companyDescription;
    if (updates.additionalInfo !== undefined) dbUpdates.additional_info = updates.additionalInfo;
    if (updates.developerFooterHtml !== undefined) dbUpdates.developer_footer_html = updates.developerFooterHtml;

    const { error } = await supabase
      .from('about_settings')
      .update(dbUpdates)
      .eq('id', settings.id);

    if (error) throw error;
    
    setSettings(prev => ({ ...prev, ...updates }));
  };

  return { settings, loading, updateSettings, refetch: fetchSettings };
}
