import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl, getAuthHeaders, refreshTillProofHeaders } from '@/lib/api/client';

export type ServerConnectionState = {
  /** false after a failed health check; true when last check succeeded. */
  online: boolean;
  checking: boolean;
  lastOkAt: number | null;
  retry: () => void;
};

const ONLINE_MS = 12_000;
const OFFLINE_MS = 3_000;

/**
 * Polls /api/health so tills show a clear banner when the main PC / API is down.
 */
export function useServerConnection(enabled = true): ServerConnectionState {
  const [online, setOnline] = useState(true);
  const [checking, setChecking] = useState(false);
  const [lastOkAt, setLastOkAt] = useState<number | null>(null);
  const onlineRef = useRef(true);
  const timerRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);

  const check = useCallback(async () => {
    if (!enabled || inFlightRef.current) return;
    inFlightRef.current = true;
    setChecking(true);
    try {
      const ctrl = new AbortController();
      const kill = window.setTimeout(() => ctrl.abort(), 4000);
      await refreshTillProofHeaders();
      const res = await fetch(`${getApiBaseUrl()}/health`, {
        method: 'GET',
        headers: { ...getAuthHeaders() },
        signal: ctrl.signal,
        cache: 'no-store',
      });
      window.clearTimeout(kill);
      if (res.ok) {
        onlineRef.current = true;
        setOnline(true);
        setLastOkAt(Date.now());
      } else {
        onlineRef.current = false;
        setOnline(false);
      }
    } catch {
      onlineRef.current = false;
      setOnline(false);
    } finally {
      inFlightRef.current = false;
      setChecking(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    const schedule = () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
      const delay = onlineRef.current ? ONLINE_MS : OFFLINE_MS;
      timerRef.current = window.setTimeout(() => {
        void check().finally(schedule);
      }, delay);
    };

    void check().finally(schedule);

    const onFocus = () => {
      void check();
    };
    const onOnline = () => {
      void check();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    return () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [enabled, check]);

  const retry = useCallback(() => {
    void check();
  }, [check]);

  return { online, checking, lastOkAt, retry };
}
