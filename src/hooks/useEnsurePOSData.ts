import { useEffect } from 'react';
import { usePOS, type POSDataKey } from '@/contexts/POSContext';

/** Lazy-load heavy datasets when a page mounts (invoices, purchases, etc.). */
export function useEnsurePOSData(...keys: POSDataKey[]) {
  const { ensureLoaded } = usePOS();

  useEffect(() => {
    void ensureLoaded(keys);
    // keys are stable call-site literals
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ensureLoaded, keys.join(',')]);
}
