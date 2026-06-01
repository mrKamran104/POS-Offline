import { useCallback, useEffect, useState } from 'react';
import type { LicenseStatus, DeviceInfo } from '@/types/electron';

export function useLicense() {
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const isDesktop = Boolean(window.electronAPI?.isDesktop);

  const refresh = useCallback(async () => {
    if (!window.electronAPI?.getLicenseStatus) {
      setStatus({ status: 'skipped', valid: true, locked: false });
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [licenseStatus, deviceInfo] = await Promise.all([
        window.electronAPI.getLicenseStatus(),
        window.electronAPI.getDeviceInfo(),
      ]);
      setStatus(licenseStatus);
      setDevice(deviceInfo);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const activate = async (token: string) => {
    if (!window.electronAPI?.activateLicense) {
      throw new Error('License activation is only available in the desktop app');
    }
    const result = await window.electronAPI.activateLicense(token);
    setStatus(result);
    return result;
  };

  const registerDevice = async (shopName?: string) => {
    if (!window.electronAPI?.registerDevice) return;
    await window.electronAPI.registerDevice(shopName);
  };

  const needsActivation = isDesktop && status && !status.valid && status.status !== 'skipped';
  const isLocked = isDesktop && Boolean(status?.locked);

  return {
    status,
    device,
    loading,
    isDesktop,
    needsActivation,
    isLocked,
    refresh,
    activate,
    registerDevice,
  };
}
