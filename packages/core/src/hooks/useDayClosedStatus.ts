import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useShopLocale } from '@/hooks/useShopLocale';

/** Soft day-close status for money pages (refreshes on focus). */
export function useDayClosedStatus() {
  const { todayKey, enableDayClose } = useShopLocale();
  const [dayClosed, setDayClosed] = useState(false);

  const refresh = useCallback(() => {
    if (!enableDayClose) {
      setDayClosed(false);
      return;
    }
    api
      .getDayCloseStatus(todayKey())
      .then((res) => setDayClosed(!!(res as { closed?: boolean })?.closed))
      .catch(() => {
        // Fail closed — treat unknown as closed so money UIs warn/block until status loads.
        setDayClosed(true);
      });
  }, [todayKey, enableDayClose]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refresh]);

  return { dayClosed, refreshDayClosed: refresh, enableDayClose };
}
