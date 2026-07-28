import { createContext } from 'react';
import type { InvoiceSettings } from '@/types/pos';

export interface InvoiceSettingsContextType {
  settings: InvoiceSettings;
  loading: boolean;
  /** True when fetch failed or settings id is missing after load. */
  loadError: boolean;
  updateSettings: (updates: Partial<InvoiceSettings>) => Promise<void>;
  refetch: () => Promise<void>;
}

/** Keep this module free of print/types imports so HMR does not recreate the context. */
export const InvoiceSettingsContext = createContext<InvoiceSettingsContextType | undefined>(
  undefined
);
