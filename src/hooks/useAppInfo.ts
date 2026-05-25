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

  const openDataFolder = () => {
    window.electronAPI?.openDataFolder?.();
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
    isDesktop: Boolean(window.electronAPI?.isDesktop),
  };
}
