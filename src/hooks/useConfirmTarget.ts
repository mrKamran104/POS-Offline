import { useCallback, useRef, useState } from 'react';

/**
 * Confirm/delete dialog helper: keep target filled while the close animation runs
 * so name/number text does not flash empty before the dialog disappears.
 */
export function useConfirmTarget<T>(clearDelayMs = 220) {
  const [target, setTarget] = useState<T | null>(null);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);

  const ask = useCallback((row: T) => {
    setTarget(row);
    openRef.current = true;
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    openRef.current = false;
    setOpen(false);
    window.setTimeout(() => {
      if (!openRef.current) setTarget(null);
    }, clearDelayMs);
  }, [clearDelayMs]);

  const onOpenChange = useCallback(
    (next: boolean) => {
      if (next) {
        openRef.current = true;
        setOpen(true);
      } else {
        close();
      }
    },
    [close]
  );

  return { target, open, ask, close, onOpenChange };
}
