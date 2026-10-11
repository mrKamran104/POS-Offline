import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { DeviceInfo, LicenseStatus } from '@/types/electron';
import { isDesktopApp } from '@/lib/isDesktop';
import { LICENSE_REQUIRED_EVENT, notifyLicenseUnlocked } from '@/lib/licenseEvents';
import { maskLicenseKey } from '@/lib/licenseDisplay';
import { refreshTillProofHeaders, setTillIdentity } from '@/lib/api/client';

export interface LicenseContextValue {
  status: LicenseStatus | null;
  device: DeviceInfo | null;
  loading: boolean;
  isDesktop: boolean;
  needsActivation: boolean;
  needsValidation: boolean;
  isLocked: boolean;
  refresh: (options?: { quiet?: boolean }) => Promise<void>;
  /** Online check first; falls back to local if unreachable. Device remove → lock. */
  checkLicense: () => Promise<{
    source: 'online' | 'local';
    status: LicenseStatus | null;
    message?: string;
  }>;
  activate: (licenseKey: string, deviceLabel?: string) => Promise<LicenseStatus>;
  validateOnline: () => Promise<LicenseStatus>;
}

export const LicenseContext = createContext<LicenseContextValue | null>(null);

function sanitizeStatusForUi(status: LicenseStatus): LicenseStatus {
  if (!status.licenseKey) return status;
  return { ...status, licenseKey: maskLicenseKey(status.licenseKey) };
}

function isUnlockedStatus(status: LicenseStatus | null | undefined): boolean {
  return Boolean(status?.valid) && !status?.locked;
}

const LOCKED_ERROR_STATUS: LicenseStatus = {
  status: 'invalid',
  valid: false,
  locked: true,
  message: 'Could not read license status. Activate or re-validate to continue.',
};

/** Fast Refresh: this file exports only the Provider component (hooks live in useLicense.ts). */
export function LicenseProvider({ children }: { children: ReactNode }) {
  const isDesktop = isDesktopApp();
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [loading, setLoading] = useState(isDesktop);
  const wasLockedRef = useRef(false);

  const applyStatus = useCallback((next: LicenseStatus) => {
    const sanitized = sanitizeStatusForUi(next);
    const unlocked = isUnlockedStatus(sanitized);
    if (unlocked && wasLockedRef.current) {
      notifyLicenseUnlocked();
    }
    wasLockedRef.current = !unlocked;
    setStatus(sanitized);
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
        setTillIdentity(
          deviceInfo?.deviceId,
          typeof deviceInfo?.fingerprintMeta?.hostname === 'string'
            ? deviceInfo.fingerprintMeta.hostname
            : undefined
        );
        await refreshTillProofHeaders(true);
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
    }, 5 * 60 * 1000);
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

  useEffect(() => {
    if (!isDesktop || !window.electronAPI?.onLicenseStatus) return;
    return window.electronAPI.onLicenseStatus((next) => {
      applyStatus(next);
    });
  }, [isDesktop, applyStatus]);

  useEffect(() => {
    if (!isDesktop || !window.electronAPI?.tryLicenseOnlineCheck) return;
    const onOnline = () => {
      void window.electronAPI?.tryLicenseOnlineCheck?.().then((next) => {
        if (next) applyStatus(next);
      });
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [isDesktop, applyStatus]);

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

  const checkLicense = useCallback(async () => {
    if (!isDesktop || !window.electronAPI?.getLicenseStatus) {
      const skipped: LicenseStatus = { status: 'skipped', valid: true, locked: false };
      setStatus(skipped);
      return { source: 'local' as const, status: skipped };
    }

    setLoading(true);
    try {
      if (window.electronAPI.checkLicense) {
        const result = await window.electronAPI.checkLicense();
        if (result?.status) applyStatus(result.status);
        if (window.electronAPI.getDeviceInfo) {
          setDevice(await window.electronAPI.getDeviceInfo());
        }
        return {
          source: result.source === 'online' ? ('online' as const) : ('local' as const),
          status: result.status ?? null,
          message: result.message,
        };
      }

      // Older preload fallback
      const [licenseStatus, deviceInfo] = await Promise.all([
        window.electronAPI.getLicenseStatus(),
        window.electronAPI.getDeviceInfo(),
      ]);
      applyStatus(licenseStatus);
      setDevice(deviceInfo);
      return { source: 'local' as const, status: licenseStatus };
    } catch {
      applyStatus(LOCKED_ERROR_STATUS);
      return { source: 'local' as const, status: LOCKED_ERROR_STATUS };
    } finally {
      setLoading(false);
    }
  }, [isDesktop, applyStatus]);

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
      checkLicense,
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
      checkLicense,
      activate,
      validateOnline,
    ]
  );

  return <LicenseContext.Provider value={value}>{children}</LicenseContext.Provider>;
}
