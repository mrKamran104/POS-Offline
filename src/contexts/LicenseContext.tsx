import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { DeviceInfo, LicenseStatus } from '@/types/electron';
import { isDesktopApp } from '@/lib/isDesktop';

interface LicenseContextValue {
  status: LicenseStatus | null;
  device: DeviceInfo | null;
  loading: boolean;
  isDesktop: boolean;
  needsActivation: boolean;
  needsValidation: boolean;
  isLocked: boolean;
  refresh: (options?: { quiet?: boolean }) => Promise<void>;
  activate: (licenseKey: string, deviceLabel?: string) => Promise<LicenseStatus>;
  validateOnline: () => Promise<LicenseStatus>;
}

const LicenseContext = createContext<LicenseContextValue | null>(null);

export function LicenseProvider({ children }: { children: ReactNode }) {
  const isDesktop = isDesktopApp();
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [loading, setLoading] = useState(isDesktop);

  const refresh = useCallback(async (options?: { quiet?: boolean }) => {
    if (!isDesktop || !window.electronAPI?.getLicenseStatus) {
      setStatus({ status: 'skipped', valid: true, locked: false });
      setLoading(false);
      return;
    }

    const quiet = Boolean(options?.quiet);
    if (!quiet) setLoading(true);
    try {
      const [licenseStatus, deviceInfo] = await Promise.all([
        window.electronAPI.getLicenseStatus(),
        window.electronAPI.getDeviceInfo(),
      ]);
      setStatus(licenseStatus);
      setDevice(deviceInfo);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [isDesktop]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Soft refresh after main-process opportunistic validate may have updated the token
  useEffect(() => {
    if (!isDesktop) return;
    const id = window.setInterval(() => {
      void refresh({ quiet: true });
    }, 30 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [isDesktop, refresh]);

  const activate = useCallback(async (licenseKey: string, deviceLabel?: string) => {
    if (!window.electronAPI?.activateLicense) {
      throw new Error('License activation is only available in the desktop app');
    }
    const result = await window.electronAPI.activateLicense(licenseKey, deviceLabel);
    setStatus(result);
    const deviceInfo = await window.electronAPI.getDeviceInfo();
    setDevice(deviceInfo);
    return result;
  }, []);

  const validateOnline = useCallback(async () => {
    if (!window.electronAPI?.validateLicenseOnline) {
      throw new Error('Online validation is only available in the desktop app');
    }
    const result = await window.electronAPI.validateLicenseOnline();
    setStatus(result);
    return result;
  }, []);

  const needsActivation = isDesktop && status?.status === 'missing';
  const needsValidation =
    isDesktop &&
    (status?.status === 'validation_required' ||
      status?.status === 'clock_tamper' ||
      status?.status === 'grace');
  const isLocked = isDesktop && Boolean(status?.locked);

  const value = useMemo(
    () => ({
      status,
      device,
      loading,
      isDesktop,
      needsActivation,
      needsValidation,
      isLocked,
      refresh,
      activate,
      validateOnline,
    }),
    [
      status,
      device,
      loading,
      isDesktop,
      needsActivation,
      needsValidation,
      isLocked,
      refresh,
      activate,
      validateOnline,
    ]
  );

  return <LicenseContext.Provider value={value}>{children}</LicenseContext.Provider>;
}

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
    activate: async () => ({ status: 'skipped', valid: true, locked: false }),
    validateOnline: async () => ({ status: 'skipped', valid: true, locked: false }),
  };
}
