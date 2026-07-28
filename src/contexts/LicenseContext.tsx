import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { DeviceInfo, LicenseStatus } from '@/types/electron';
import { isDesktopApp } from '@/lib/isDesktop';
import { LICENSE_REQUIRED_EVENT, notifyLicenseUnlocked } from '@/lib/licenseEvents';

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

function isUnlockedStatus(status: LicenseStatus | null | undefined): boolean {
  return Boolean(status?.valid) && !status?.locked;
}

const LOCKED_ERROR_STATUS: LicenseStatus = {
  status: 'invalid',
  valid: false,
  locked: true,
  message: 'Could not read license status. Activate or re-validate to continue.',
};

export function LicenseProvider({ children }: { children: ReactNode }) {
  const isDesktop = isDesktopApp();
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [loading, setLoading] = useState(isDesktop);
  const wasLockedRef = useRef(false);

  const applyStatus = useCallback((next: LicenseStatus) => {
    const unlocked = isUnlockedStatus(next);
    if (unlocked && wasLockedRef.current) {
      notifyLicenseUnlocked();
    }
    wasLockedRef.current = !unlocked;
    setStatus(next);
  }, []);

  const refresh = useCallback(
    async (options?: { quiet?: boolean }) => {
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
        applyStatus(licenseStatus);
        setDevice(deviceInfo);
      } catch {
        // Fail closed — never treat a broken IPC read as unlocked.
        applyStatus(LOCKED_ERROR_STATUS);
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [isDesktop, applyStatus]
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!isDesktop) return;
    const id = window.setInterval(() => {
      void refresh({ quiet: true });
    }, 30 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [isDesktop, refresh]);

  useEffect(() => {
    if (!isDesktop) return;
    const onRequired = () => {
      applyStatus(LOCKED_ERROR_STATUS);
      void refresh({ quiet: true });
    };
    window.addEventListener(LICENSE_REQUIRED_EVENT, onRequired);
    return () => window.removeEventListener(LICENSE_REQUIRED_EVENT, onRequired);
  }, [isDesktop, applyStatus, refresh]);

  const activate = useCallback(
    async (licenseKey: string, deviceLabel?: string) => {
      if (!window.electronAPI?.activateLicense) {
        throw new Error('License activation is only available in the desktop app');
      }
      const result = await window.electronAPI.activateLicense(licenseKey, deviceLabel);
      applyStatus(result);
      const deviceInfo = await window.electronAPI.getDeviceInfo();
      setDevice(deviceInfo);
      return result;
    },
    [applyStatus]
  );

  const validateOnline = useCallback(async () => {
    if (!window.electronAPI?.validateLicenseOnline) {
      throw new Error('Online validation is only available in the desktop app');
    }
    const result = await window.electronAPI.validateLicenseOnline();
    applyStatus(result);
    return result;
  }, [applyStatus]);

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
