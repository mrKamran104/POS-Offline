import { useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { InvoiceSettings } from '@/types/pos';
import { DEFAULT_PRINT_TEMPLATE, mergePrintTemplate } from '@/lib/print/types';
import { LICENSE_UNLOCKED_EVENT } from '@/lib/licenseEvents';
import {
  InvoiceSettingsContext,
  type InvoiceSettingsContextType,
} from '@/contexts/invoiceSettingsContextBase';
import { useAuth } from '@/contexts/AuthContext';
import { resolveBuildEdition } from '@/lib/branding';

const defaultSettings: InvoiceSettings = {
  id: '',
  companyName: 'POS System',
  address: '',
  phone: '',
  email: '',
  footerText:
    resolveBuildEdition() === 'pharmacy'
      ? '1. Refunds are accepted only with the original receipt, within 7 days of purchase.\n2. No returns on sugar strips, unsealed syrups, inhalers, or fridge items.\n\nThank you for trusting us with your health.'
      : '1. Returns are accepted only with the original receipt, within 7 days of purchase.\n2. Opened, used, or perishable goods cannot be returned.\n\nThank you for shopping with us.',
  templateConfig: DEFAULT_PRINT_TEMPLATE,
};

export function InvoiceSettingsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [settings, setSettings] = useState<InvoiceSettings>(defaultSettings);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const fetchSettings = useCallback(async () => {
    setLoading(true);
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

  // Refetch when user signs in (provider mounts above routes; first fetch often 401).
  useEffect(() => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    void fetchSettings();
  }, [user?.id, fetchSettings]);

  useEffect(() => {
    const onUnlocked = () => {
      void fetchSettings();
    };
    window.addEventListener(LICENSE_UNLOCKED_EVENT, onUnlocked);
    return () => window.removeEventListener(LICENSE_UNLOCKED_EVENT, onUnlocked);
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

  const value: InvoiceSettingsContextType = {
    settings,
    loading,
    loadError,
    updateSettings,
    refetch: fetchSettings,
  };

  return (
    <InvoiceSettingsContext.Provider value={value}>{children}</InvoiceSettingsContext.Provider>
  );
}

export function useInvoiceSettings() {
  const context = useContext(InvoiceSettingsContext);
  if (!context) {
    throw new Error('useInvoiceSettings must be used within InvoiceSettingsProvider');
  }
  return context;
}
