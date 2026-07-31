import { useContext } from 'react';
import {
  LicenseContext,
  type LicenseContextValue,
} from '@/contexts/LicenseContext';

export function useLicense() {
  const ctx = useContext(LicenseContext);
  if (!ctx) {
    throw new Error('useLicense must be used within LicenseProvider');
  }
  return ctx;
}

/** Web build: no license provider — hook returns permissive defaults. */
export function useLicenseOptional(): LicenseContextValue {
  const ctx = useContext(LicenseContext);
  if (ctx) return ctx;

  return {
    status: { status: 'skipped', valid: true, locked: false },
    device: null,
    loading: false,
    isDesktop: false,
    needsActivation: false,
    needsValidation: false,
    isLocked: false,
    refresh: async () => {},
    checkLicense: async () => ({
      source: 'local' as const,
      status: { status: 'skipped', valid: true, locked: false },
    }),
    activate: async () => ({ status: 'skipped', valid: true, locked: false }),
    validateOnline: async () => ({ status: 'skipped', valid: true, locked: false }),
  };
}
