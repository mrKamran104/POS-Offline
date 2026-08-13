import { useEffect, useState } from 'react';
import type { PrintPageOrientation } from '@/lib/print';
import {
  renderJsreportHtml,
  type JsreportTablePayload,
} from '@/lib/reportJsreport';

export function useJsreportHtml(
  payload: JsreportTablePayload | null | undefined,
  orientation: PrintPageOrientation = 'portrait'
) {
  const [html, setHtml] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!payload) {
      setHtml('');
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    renderJsreportHtml(payload, orientation)
      .then((next) => {
        if (!cancelled) {
          setHtml(next);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHtml('');
          setError(err instanceof Error ? err.message : 'Report render failed');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [payload, orientation]);

  return { html, loading, error };
}
