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
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      const data = await api.getAboutSettings();
      if (!data?.id) {
        setLoadError(true);
        setLoading(false);
        return;
      }
      setSettings({
        id: data.id,
        logoUrl: data.logoUrl,
        companyDescription: data.companyDescription,
        additionalInfo: data.additionalInfo,
        developerFooterHtml: data.developerFooterHtml,
      });
      setLoadError(false);
    } catch (error) {
      console.error('Error fetching about settings:', error);
      setLoadError(true);
    }
    setLoading(false);
  };

  const updateSettings = async (updates: Partial<Omit<AboutSettings, 'id'>>) => {
    if (!settings.id) {
      throw new Error('About settings not loaded');
    }
    const payload: Record<string, string | null> = {};
    if (Object.prototype.hasOwnProperty.call(updates, 'logoUrl')) {
      payload.logoUrl = updates.logoUrl ?? null;
    }
    if (Object.prototype.hasOwnProperty.call(updates, 'companyDescription')) {
      payload.companyDescription = updates.companyDescription ?? null;
    }
    if (Object.prototype.hasOwnProperty.call(updates, 'additionalInfo')) {
      payload.additionalInfo = updates.additionalInfo ?? null;
    }
    if (Object.prototype.hasOwnProperty.call(updates, 'developerFooterHtml')) {
      payload.developerFooterHtml = updates.developerFooterHtml ?? null;
    }
    await api.updateAboutSettings(settings.id, payload);
    await fetchSettings();
  };

  return { settings, loading, loadError, updateSettings, refetch: fetchSettings };
}
