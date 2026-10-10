import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Loader2, Trash2, RefreshCw } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useAuth } from '@/contexts/AuthContext';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { getErrorMessage } from '@/lib/errors';
import { formatLooseStockDisplay } from '@/lib/looseStock';
import { ListEmptyRow, ListLoadingOverlay } from '@/components/list';

type ExpiredRow = {
  id: string;
  productId?: string;
  name: string;
  sku: string;
  stock: number;
  looseQty?: number;
  unitsPerPack?: number;
  batchNo?: string;
  expiryDate?: string | null;
};

type Props = {
  onDisposed?: (
    productId: string,
    quantityDelta: number,
    looseDelta?: number,
    product?: { id: string; stock: number; looseQty?: number }
  ) => void;
  hideDayBanner?: boolean;
};

export function ExpiredDisposalPanel({ onDisposed, hideDayBanner = false }: Props) {
  const { formatDate } = useShopLocale();
  const { isAdmin } = useAuth();
  const { dayClosed } = useDayClosedStatus();
  const { toast } = useToast();
  const [rows, setRows] = useState<ExpiredRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [disposingId, setDisposingId] = useState<string | null>(null);
  const disposingRef = useRef(false);
  const {
    target: confirmRow,
    open: confirmOpen,
    ask: askDispose,
    close: closeDisposeConfirm,
    onOpenChange: onDisposeOpenChange,
  } = useConfirmTarget<ExpiredRow>();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = (await api.getStockReport('expired')) as { rows?: ExpiredRow[] };
      setRows(res.rows || []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const qtyLabel = (row: ExpiredRow) => {
    const pack = Number(row.unitsPerPack) || 0;
    const loose = Number(row.looseQty) || 0;
    if (pack > 1) {
      return formatLooseStockDisplay(row.stock, loose, pack, 'Pcs');
    }
    return String(row.stock);
  };

  const dispose = async (row: ExpiredRow) => {
    if (disposingRef.current) return;
    const strips = Number(row.stock) || 0;
    const loose = Number(row.looseQty) || 0;
    if (strips <= 0 && loose <= 0) return;
    if (dayClosed) {
      if (!isAdmin) {
        toast({
          title: 'Day already closed',
          description: 'Disposal is blocked until an admin reopens Day Close.',
          variant: 'destructive',
        });
        closeDisposeConfirm();
        return;
      }
      toast({
        title: 'Day already closed',
        description: 'Disposal will still run — reopen day close if this date should stay open.',
      });
    }
    const productId = row.productId || row.id;
    const batchId = row.productId && row.id !== row.productId ? row.id : undefined;
    disposingRef.current = true;
    setDisposingId(row.id);
    closeDisposeConfirm();
    try {
      const created = (await api.createStockDisposal({
        productId,
        quantityDelta: strips ? -strips : 0,
        looseQtyDelta: loose ? -loose : undefined,
        batchId,
        notes: batchId
          ? `Expired disposal · ${row.batchNo || '—'} · ${row.expiryDate?.slice(0, 10) || '—'}`
          : `Expired disposal · ${row.expiryDate?.slice(0, 10) || '—'}`,
      })) as { product?: { id: string; stock: number; looseQty?: number } };
      toast({
        title: 'Expired stock removed',
        description: `${row.name} · −${qtyLabel(row)}`,
      });
      await load();
      onDisposed?.(productId, -strips, loose ? -loose : undefined, created.product);
    } catch (error: unknown) {
      toast({
        title: 'Disposal failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      disposingRef.current = false;
      setDisposingId(null);
    }
  };

  if (loading && !rows.length) {
    return (
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border bg-card">
        <ListLoadingOverlay />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-destructive/25 bg-card">
      {dayClosed && !hideDayBanner && (
        <div className="shrink-0 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          {isAdmin
            ? 'Today is day-closed — disposal still runs; reopen Day Close if this date should stay open.'
            : 'Today is day-closed — disposal is blocked. Ask an admin to reopen Day Close.'}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 border-b border-destructive/20 bg-destructive/5 px-3 py-1.5">
        <p className="text-xs font-bold uppercase tracking-wide text-destructive">
          Expired on shelf · {rows.length}
        </p>
        <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => void load()}>
          {loading ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
          Refresh
        </Button>
      </div>
      <div className="relative min-h-0 flex-1">
        {loading && rows.length > 0 && <ListLoadingOverlay />}
        <div className="app-h-scroll min-h-0 h-full">
          <Table>
            <TableHeader>
              <TableRow className="bg-destructive/5 hover:bg-destructive/5">
                <TableHead className="h-8 text-xs">Item</TableHead>
                <TableHead className="h-8 text-xs hidden sm:table-cell">Batch</TableHead>
                <TableHead className="h-8 text-xs">Expiry</TableHead>
                <TableHead className="h-8 text-xs text-center">Qty</TableHead>
                <TableHead className="h-8 w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {!rows.length ? (
                <ListEmptyRow colSpan={5} message="No expired stock on the shelf." />
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id} className="text-sm">
                    <TableCell className="py-1.5">
                      <p className="font-medium leading-tight">{row.name}</p>
                      <p className="text-[10px] text-muted-foreground font-mono">{row.sku || '—'}</p>
                    </TableCell>
                    <TableCell className="py-1.5 font-mono hidden sm:table-cell">{row.batchNo || '—'}</TableCell>
                    <TableCell className="py-1.5 tabular-nums text-destructive font-medium">
                      {row.expiryDate ? formatDate(String(row.expiryDate).slice(0, 10), 'date') : '—'}
                    </TableCell>
                    <TableCell className="py-1.5 text-center font-semibold tabular-nums">
                      {qtyLabel(row)}
                    </TableCell>
                    <TableCell className="py-1.5 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="h-7 px-2 text-[11px]"
                        disabled={disposingId === row.id || (dayClosed && !isAdmin)}
                        onClick={() => askDispose(row)}
                      >
                        {disposingId === row.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            <Trash2 className="h-3 w-3 mr-1" />
                            Dispose
                          </>
                        )}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={onDisposeOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Dispose expired stock?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove <strong>{confirmRow ? qtyLabel(confirmRow) : ''}</strong> of{' '}
              <strong>{confirmRow?.name}</strong>
              {confirmRow?.batchNo ? ` (batch ${confirmRow.batchNo})` : ''} from stock? This posts
              an expired disposal adjustment.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => confirmRow && void dispose(confirmRow)}
            >
              Dispose
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
