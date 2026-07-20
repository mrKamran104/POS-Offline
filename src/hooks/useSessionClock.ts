import { useEffect, useMemo, useState } from 'react';
import { useShopLocale } from '@/hooks/useShopLocale';
import { parseStoredTimestamp } from '@/lib/shopLocale';

export function formatSessionDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export type SessionClock = {
  loginLabel: string;
  /** Full datetime for profile strip */
  loginDateLabel: string;
  elapsed: string;
};

/** Live session clock from loginAt (server session created_at). */
export function useSessionClock(loginAt: string | null, tickMs = 1000): SessionClock | null {
  const { formatDate } = useShopLocale();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!loginAt) return;
    const id = window.setInterval(() => setNow(Date.now()), tickMs);
    return () => window.clearInterval(id);
  }, [loginAt, tickMs]);

  return useMemo(() => {
    if (!loginAt) return null;
    const start = parseStoredTimestamp(loginAt).getTime();
    if (!Number.isFinite(start)) return null;
    return {
      loginLabel: formatDate(loginAt, 'time'),
      loginDateLabel: formatDate(loginAt, 'datetime'),
      elapsed: formatSessionDuration(now - start),
    };
  }, [loginAt, now, formatDate]);
}
