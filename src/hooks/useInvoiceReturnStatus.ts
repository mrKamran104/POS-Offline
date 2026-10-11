import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export type InvoiceReturnStatus = {
  count: number;
  returnedQty: number;
  returnedTotal: number;
  loading: boolean;
  /** True when the status request failed — do not treat count 0 as “no returns”. */
  error?: boolean;
};

/** Lightweight summary for Sales bill-detail actions (no bulky UI). */
export function useInvoiceReturnStatus(invoiceId: string | null | undefined): InvoiceReturnStatus {
  const [state, setState] = useState<InvoiceReturnStatus>({
    count: 0,
    returnedQty: 0,
    returnedTotal: 0,
    loading: false,
    error: false,
  });

  useEffect(() => {
    if (!invoiceId) {
      setState({ count: 0, returnedQty: 0, returnedTotal: 0, loading: false, error: false });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: false }));
    api
      .getReturnedQuantities(invoiceId)
      .then((res) => {
        if (cancelled) return;
        const summary = res.summary || {
          count: Array.isArray(res.returns) ? res.returns.length : 0,
          returnedQty: 0,
          returnedTotal: 0,
        };
        setState({
          count: summary.count,
          returnedQty: summary.returnedQty,
          returnedTotal: summary.returnedTotal,
          loading: false,
          error: false,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setState({ count: 0, returnedQty: 0, returnedTotal: 0, loading: false, error: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceId]);

  return state;
}
