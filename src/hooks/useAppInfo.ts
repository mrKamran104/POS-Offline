import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import type { AppInfo, UpdateStatusPayload } from '@/types/electron';

export function useAppInfo() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      if (window.electronAPI?.getAppInfo) {
        const data = await window.electronAPI.getAppInfo();
        setInfo(data);
      } else {
        const data = await api.getAppInfo();
        setInfo(data);
      }
    } catch {
      setInfo({ appVersion: import.meta.env.VITE_APP_VERSION || '1.0.0' });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!window.electronAPI?.onUpdateStatus) return;
    return window.electronAPI.onUpdateStatus(setUpdateStatus);
  }, []);

  const checkForUpdates = async () => {
    if (window.electronAPI?.checkForUpdates) {
      return window.electronAPI.checkForUpdates();
    }
    return { status: 'web', message: 'Use the desktop app for automatic updates' };
  };

  const downloadUpdate = async () => {
    if (window.electronAPI?.downloadUpdate) {
      return window.electronAPI.downloadUpdate();
    }
  };

  const installUpdate = async () => {
    if (window.electronAPI?.installUpdate) {
      return window.electronAPI.installUpdate();
    }
  };

  const openDataFolder = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!window.electronAPI?.openDataFolder) {
      return { ok: false, error: 'Desktop app required' };
    }
    const result = await window.electronAPI.openDataFolder();
    if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
      return { ok: false, error: result.error || 'Could not open data folder' };
    }
    return { ok: true };
  };

  const backupDatabase = async (): Promise<{
    ok: boolean;
    path?: string;
    cancelled?: boolean;
    error?: string;
  }> => {
    if (!window.electronAPI?.backupDatabase) {
      return { ok: false, error: 'Desktop app required' };
    }
    return window.electronAPI.backupDatabase();
  };

  return {
    info,
    loading,
    updateStatus,
    refresh,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    openDataFolder,
    backupDatabase,
    isDesktop: Boolean(window.electronAPI?.isDesktop),
    platform: info?.platform || (typeof navigator !== 'undefined' ? navigator.platform : undefined),
    isWindows: info?.platform === 'win32',
    isMac: info?.platform === 'darwin',
  };
}
