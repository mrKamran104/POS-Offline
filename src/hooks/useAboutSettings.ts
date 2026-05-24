import { useState, useEffect } from 'react';
import { api } from '@/lib/api';

export interface AboutSettings {
  id: string;
  logoUrl: string | null;
  companyDescription: string | null;
  additionalInfo: string | null;
  developerFooterHtml: string | null;
}

export function useAboutSettings() {
  const [settings, setSettings] = useState<AboutSettings>({
    id: '',
    logoUrl: null,
    companyDescription: 'Welcome to our Point of Sale system.',
    additionalInfo: null,
    developerFooterHtml: null,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      const data = await api.getAboutSettings();
      setSettings({
        id: data.id,
        logoUrl: data.logoUrl,
        companyDescription: data.companyDescription,
        additionalInfo: data.additionalInfo,
        developerFooterHtml: data.developerFooterHtml,
      });
    } catch (error) {
      console.error('Error fetching about settings:', error);
    }
    setLoading(false);
  };

  const updateSettings = async (updates: Partial<Omit<AboutSettings, 'id'>>) => {
    await api.updateAboutSettings(settings.id, {
      logoUrl: updates.logoUrl,
      companyDescription: updates.companyDescription,
      additionalInfo: updates.additionalInfo,
      developerFooterHtml: updates.developerFooterHtml,
    });
    await fetchSettings();
  };

  return { settings, loading, updateSettings, refetch: fetchSettings };
}
