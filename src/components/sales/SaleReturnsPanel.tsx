import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { usePermissions } from '@/hooks/usePermissions';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { Invoice, InvoiceItem, ProductReturn, ReturnItem } from '@/types/pos';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import { proportionalReturnTax, prorateBillDiscount, proportionalLineDiscount } from '@/lib/tax';
import { formatSaleQtyLabel } from '@/lib/looseStock';
import { applyQtyAdjustKey } from '@/lib/qtyKeyboard';
import {
  RotateCcw,
  Search,
  Trash2,
  Eraser,
  Loader2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { sectionPanelClass, sectionHeaderClass, sectionIconClass } from '@/components/sectionPanelClasses';
import { BatchDetailLines } from '@/components/stock/BatchDetailLines';
import { sliceBatchAllocationsForReturn } from '@/lib/batchDisplay';
import { ListEmptyRow, ListErrorBanner, ListLoadingOverlay } from '@/components/list';

const PAGE_SIZE = 50;

type ReturnLine = ReturnItem & {
  maxQuantity: number;
  lineKey: string;
  lineIndex: number;
  soldQuantity: number;
  soldDiscount: number;
};

function invoiceLineKey(item: InvoiceItem, index: number): string {
  return item.lineId || `legacy:${index}:${item.productId || 'x'}`;
}

type SaleReturnsPanelProps = {
  initialInvoice?: Invoice | null;
  /** When true with initialInvoice, open history for that bill and select first return. */
  focusHistory?: boolean;
  onBack?: () => void;
  /** Parent should drop locked invoice (URL/state) so Clear fully resets. */
  onClearInitial?: () => void;
  /** Only render the create dialog (Sale Register overlay). */
  dialogOnly?: boolean;
  /** Controlled create-dialog open (dialogOnly or history page). */
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  /** Called after a return is saved successfully. */
  onSaved?: () => void;
};

/** Sale returns — history list on page, new return in a large scrollable dialog. */
export function SaleReturnsPanel({
  initialInvoice = null,
  focusHistory = false,
  onClearInitial,
  dialogOnly = false,
  createOpen: createOpenProp,
  onCreateOpenChange,
  onSaved,
}: SaleReturnsPanelProps) {
  useEnsurePOSData('returns', 'products');
  const { returns, addReturn, deleteReturn, products } = usePOS();
  const { can, isAdmin } = usePermissions();
  const canCreate = can('returns.create');
  const canDeleteReturns = can('returns.delete');
  const { formatMoney, formatAmount, formatDate, showBatchExpiry, dateKey } = useShopLocale();
  const { dayClosed, enableDayClose } = useDayClosedStatus();
  const { toast } = useToast();

  const productLocationById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products || []) {
      const loc = String(p.location || '').trim();
      if (p.id && loc) map.set(p.id, loc);
    }
    return map;
  }, [products]);

  const [searchInvoice, setSearchInvoice] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [returnedQty, setReturnedQty] = useState<Record<string, number>>({});
  const [invoiceReturnDiscount, setInvoiceReturnDiscount] = useState(0);
  /** Per invoice-line return qty (Abuzar-style: edit on the bill grid). */
  const [returnQtyByLine, setReturnQtyByLine] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSearchingInvoice, setIsSearchingInvoice] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductReturn | null>(null);
  const [lookupInvoices, setLookupInvoices] = useState<Invoice[]>([]);
  const [returnInvoice, setReturnInvoice] = useState<Invoice | null>(null);
  const [page, setPage] = useState(0);
  const [pageItems, setPageItems] = useState<ProductReturn[]>([]);
  const [total, setTotal] = useState(0);
  const [historySummary, setHistorySummary] = useState({ count: 0, lines: 0, refund: 0 });
  const [listLoading, setListLoading] = useState(!dialogOnly);
  const [listError, setListError] = useState<string | null>(null);
  const [listTick, setListTick] = useState(0);
  const [createOpenUncontrolled, setCreateOpenUncontrolled] = useState(
    () => !dialogOnly && !!initialInvoice && !focusHistory
  );
  const createOpen = createOpenProp ?? createOpenUncontrolled;
  const setCreateOpen = useCallback((open: boolean) => {
    onCreateOpenChange?.(open);
    if (createOpenProp === undefined) setCreateOpenUncontrolled(open);
  }, [onCreateOpenChange, createOpenProp]);
  const searchRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const deletingRef = useRef(false);
  const listRequestIdRef = useRef(0);
  /** Seed each initial invoice id once so Clear is not overwritten by the prop. */
  const seededInitialIdRef = useRef<string | null>(null);

  // Pre-load invoice from Sale Register bill detail (or URL deep link) — once per id.
  useEffect(() => {
    if (!initialInvoice) {
      seededInitialIdRef.current = null;
      return;
    }
    if (seededInitialIdRef.current === initialInvoice.id) return;
    seededInitialIdRef.current = initialInvoice.id;
    setSelectedInvoice(initialInvoice);
    setSearchInvoice(initialInvoice.invoiceNumber);
    setReturnQtyByLine({});
    setNotes('');
    setLookupInvoices([]);
    if (focusHistory) {
      setHistorySearch(initialInvoice.invoiceNumber);
      setCreateOpen(false);
    } else {
      setCreateOpen(true);
    }
  }, [initialInvoice, focusHistory, setCreateOpen]);

  // Debounced invoice picker search — queries the server instead of the full
  // in-memory invoice list (invoices are no longer preloaded on this page).
  useEffect(() => {
    const term = searchInvoice.trim();
    if (!term || selectedInvoice) {
      setLookupInvoices([]);
      return;
    }
    const handle = setTimeout(() => {
      api
        .getInvoicesPage({ q: term, limit: 40 })
        .then((res) => setLookupInvoices((res.items as Invoice[]) || []))
        .catch(() => {
          setLookupInvoices([]);
          toast({ title: 'Failed to search invoices', variant: 'destructive' });
        });
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInvoice, selectedInvoice, toast]);

  useEffect(() => {
    if (!selectedInvoice) {
      setReturnedQty({});
      setInvoiceReturnDiscount(0);
      setReturnQtyByLine({});
      return;
    }
    let cancelled = false;
    api
      .getReturnedQuantities(selectedInvoice.id)
      .then((data) => {
        if (cancelled) return;
        const returned = data.returned || {};
        setReturnedQty(returned);
        const prior = (data.returns || []).reduce(
          (s, r) => s + (Number(r.discount) || 0),
          0
        );
        setInvoiceReturnDiscount(prior);
        // Clamp any typed return qtys against fresh remaining caps.
        setReturnQtyByLine((prev) => {
          const next: Record<string, number> = {};
          let changed = false;
          for (const [key, qty] of Object.entries(prev)) {
            const itemIndex = selectedInvoice.items.findIndex(
              (it, idx) => invoiceLineKey(it, idx) === key
            );
            if (itemIndex < 0) {
              changed = true;
              continue;
            }
            const item = selectedInvoice.items[itemIndex];
            const already =
              returned[key] ?? (item.lineId ? 0 : returned[item.productId]) ?? 0;
            const max = Math.max(0, item.quantity - already);
            const clamped = Math.max(0, Math.min(max, Math.floor(Number(qty) || 0)));
            if (clamped > 0) next[key] = clamped;
            if (clamped !== qty) changed = true;
          }
          return changed || Object.keys(next).length !== Object.keys(prev).length
            ? next
            : prev;
        });
      })
      .catch(() => {
        // Fail closed: keep previous caps rather than treating as "nothing returned".
        if (!cancelled) {
          toast({
            title: 'Could not load prior returns',
            description: 'Return quantities may be wrong — try again before saving.',
            variant: 'destructive',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedInvoice, returns, toast]);

  const getMaxReturnable = (item: InvoiceItem, index: number) => {
    const key = invoiceLineKey(item, index);
    const already = returnedQty[key] ?? (item.lineId ? 0 : returnedQty[item.productId]) ?? 0;
    return Math.max(0, item.quantity - already);
  };

  const setReturnQty = (lineKey: string, qty: number, max: number) => {
    const next = Math.max(0, Math.min(max, Math.floor(Number(qty) || 0)));
    setReturnQtyByLine((prev) => {
      if (next <= 0) {
        if (!(lineKey in prev)) return prev;
        const copy = { ...prev };
        delete copy[lineKey];
        return copy;
      }
      if (prev[lineKey] === next) return prev;
      return { ...prev, [lineKey]: next };
    });
  };

  const returnAllRemaining = () => {
    if (!selectedInvoice) return;
    const next: Record<string, number> = {};
    selectedInvoice.items.forEach((item, index) => {
      const max = getMaxReturnable(item, index);
      if (max > 0) next[invoiceLineKey(item, index)] = max;
    });
    setReturnQtyByLine(next);
  };

  const returnLines: ReturnLine[] = useMemo(() => {
    if (!selectedInvoice) return [];
    const out: ReturnLine[] = [];
    selectedInvoice.items.forEach((item, index) => {
      const lineKey = invoiceLineKey(item, index);
      const qty = Math.max(0, Math.floor(Number(returnQtyByLine[lineKey]) || 0));
      if (!(qty > 0)) return;
      const maxQty = getMaxReturnable(item, index);
      const useQty = Math.min(qty, maxQty);
      if (!(useQty > 0)) return;
      out.push({
        productId: item.productId,
        productName: item.productName,
        lineId: item.lineId || lineKey,
        lineKey,
        lineIndex: index,
        quantity: useQty,
        costPrice: item.costPrice,
        sellingPrice: item.sellingPrice,
        total: Math.round(useQty * item.sellingPrice * 100) / 100,
        discount: proportionalLineDiscount(item, useQty),
        maxQuantity: maxQty,
        soldQuantity: item.quantity,
        soldDiscount: Number(item.discount) || 0,
        saleUnit: item.saleUnit,
        unitsPerPack: item.unitsPerPack,
      });
    });
    return out;
    // getMaxReturnable closes over returnedQty — include it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedInvoice, returnQtyByLine, returnedQty]);

  const refundItemsGross = returnLines.reduce((sum, c) => sum + c.total, 0);
  const itemsCount = returnLines.reduce((sum, c) => sum + c.quantity, 0);
  const priorReturnDiscount = invoiceReturnDiscount;
  const invoiceHasLineDisc = Boolean(
    selectedInvoice?.items?.some((i) => (Number(i.discount) || 0) > 0.001)
  );
  const refundDiscount = selectedInvoice
    ? invoiceHasLineDisc
      ? Math.min(
          Math.round(returnLines.reduce((s, c) => s + (Number(c.discount) || 0), 0) * 100) / 100,
          Math.max(
            0,
            Math.round(((Number(selectedInvoice.discount) || 0) - priorReturnDiscount) * 100) / 100
          ),
          refundItemsGross
        )
      : prorateBillDiscount(
          selectedInvoice.subtotal,
          selectedInvoice.discount,
          refundItemsGross,
          priorReturnDiscount
        )
    : 0;
  const returnTaxEstimate = selectedInvoice
    ? proportionalReturnTax(selectedInvoice, refundItemsGross)
    : 0;
  const refundNet = Math.max(0, Math.round((refundItemsGross - refundDiscount) * 100) / 100);
  const refundWithTaxHint = refundNet + returnTaxEstimate;

  const resetCreateForm = () => {
    seededInitialIdRef.current = initialInvoice?.id ?? seededInitialIdRef.current;
    setSelectedInvoice(null);
    setSearchInvoice('');
    setLookupInvoices([]);
    setReturnQtyByLine({});
    setNotes('');
    setReturnedQty({});
    setInvoiceReturnDiscount(0);
    setReturnInvoice(null);
    onClearInitial?.();
  };

  const handleSubmitReturn = async () => {
    if (submittingRef.current) return;
    if (!canCreate) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    if (!selectedInvoice) {
      toast({ title: 'Select invoice first', variant: 'destructive' });
      return;
    }
    if (returnLines.length === 0) {
      toast({ title: 'Enter return qty on at least one line', variant: 'destructive' });
      return;
    }
    if (dayClosed) {
      if (!isAdmin) {
        toast({
          title: 'Day already closed',
          description: 'Saving is blocked until an admin reopens Day Close.',
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: 'Day already closed',
        description: 'Return will still save — reopen the day from Day Close if needed.',
      });
    }

    const refund = refundWithTaxHint;
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const { returnNumber } = await addReturn({
        invoiceId: selectedInvoice.id,
        items: returnLines.map((c) => ({
          productId: c.productId,
          productName: c.productName,
          quantity: c.quantity,
          lineId: c.lineId,
          lineIndex: c.lineIndex,
        })),
        notes: notes || undefined,
      });

      resetCreateForm();
      setCreateOpen(false);
      setListTick((t) => t + 1);
      onSaved?.();
      toast({
        title: `Saved ${returnNumber}`,
        description: `Refund ${formatMoney(refund)} · Stock restored`,
      });
    } catch (error: unknown) {
      const message = getErrorMessage(error, 'Failed to process return');
      toast({ title: message, variant: 'destructive' });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDeleteReturn = async () => {
    if (!deleteTarget) return;
    if (deletingRef.current) return;
    const recordDate = dateKey(deleteTarget.createdAt);
    const ok = await assertRecordDateOpen(recordDate, isAdmin, toast, {
      enableDayClose,
      actionLabel: 'Deleting',
    });
    if (!ok) return;
    deletingRef.current = true;
    try {
      await deleteReturn(deleteTarget.id);
      toast({ title: 'Return deleted', description: 'Stock & sales adjusted' });
      if (selectedReturnId === deleteTarget.id) setSelectedReturnId(null);
      setDeleteTarget(null);
      setListTick((t) => t + 1);
    } catch {
      toast({ title: 'Failed to delete return', variant: 'destructive' });
    } finally {
      deletingRef.current = false;
    }
  };

  const focusInvoiceId = focusHistory && initialInvoice ? initialInvoice.id : undefined;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const loadHistoryPage = useCallback(
    async (nextPage: number, q: string, invoiceId?: string) => {
      const reqId = ++listRequestIdRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const result = await api.getReturnsPage({
          q: invoiceId ? undefined : q.trim() || undefined,
          invoiceId,
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== listRequestIdRef.current) return;
        const items = result.items || [];
        const nextTotal = Number(result.total) || 0;
        const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
        if (nextPage > maxPage && nextTotal > 0) {
          setPage(maxPage);
          return;
        }
        setPageItems(items);
        setTotal(nextTotal);
        const s = result.summary;
        setHistorySummary({
          count: Number(s?.count ?? result.total) || 0,
          refund: Number(s?.refund) || 0,
          lines: Number(s?.lines) || 0,
        });
      } catch (error: unknown) {
        if (reqId !== listRequestIdRef.current) return;
        setListError(getErrorMessage(error, 'Failed to load returns'));
        setPageItems([]);
        setTotal(0);
        setHistorySummary({ count: 0, lines: 0, refund: 0 });
      } finally {
        if (reqId === listRequestIdRef.current) setListLoading(false);
      }
    },
    []
  );

  // Reset to first page when search / bill focus changes.
  useEffect(() => {
    if (dialogOnly) return;
    setPage(0);
  }, [dialogOnly, historySearch, focusInvoiceId]);

  useEffect(() => {
    if (dialogOnly) return;
    const delay = historySearch.trim() && !focusInvoiceId ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadHistoryPage(page, historySearch, focusInvoiceId);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [dialogOnly, page, historySearch, focusInvoiceId, listTick, loadHistoryPage]);

  // From bill detail "View returns": select first return for this invoice.
  useEffect(() => {
    if (!focusHistory || !initialInvoice) return;
    if (pageItems.length === 0) {
      setSelectedReturnId(null);
      return;
    }
    setSelectedReturnId((prev) => {
      if (prev && pageItems.some((r) => r.id === prev)) return prev;
      return pageItems[0].id;
    });
    const t = window.setTimeout(() => {
      historyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
    return () => window.clearTimeout(t);
  }, [focusHistory, initialInvoice, pageItems]);

  const selectedReturn = useMemo(
    () => pageItems.find((r) => r.id === selectedReturnId) || null,
    [pageItems, selectedReturnId]
  );

  useEffect(() => {
    if (!selectedReturn) {
      setReturnInvoice(null);
      return;
    }
    if (selectedInvoice?.id === selectedReturn.invoiceId) {
      setReturnInvoice(selectedInvoice);
      return;
    }
    let cancelled = false;
    api
      .getInvoicesPage({ q: selectedReturn.invoiceNumber, limit: 10 })
      .then((res) => {
        if (cancelled) return;
        const inv =
          ((res.items as Invoice[]) || []).find((i) => i.id === selectedReturn.invoiceId) || null;
        setReturnInvoice(inv);
      })
      .catch(() => {
        if (!cancelled) setReturnInvoice(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedReturn, selectedInvoice]);

  const batchSourceInvoice = selectedInvoice ?? returnInvoice;

  const pickInvoiceBySearch = async () => {
    const term = searchInvoice.trim();
    if (!term) {
      searchRef.current?.focus();
      return;
    }
    setIsSearchingInvoice(true);
    try {
      const res = await api.getInvoicesPage({ q: term, limit: 40 });
      const items = (res.items as Invoice[]) || [];
      const lower = term.toLowerCase();
      const exact = items.find((i) => i.invoiceNumber.toLowerCase() === lower) || items[0];
      if (!exact) {
        toast({ title: 'Invoice not found', variant: 'destructive' });
        return;
      }
      setSelectedInvoice(exact);
      setSearchInvoice(exact.invoiceNumber);
      setReturnQtyByLine({});
    } catch {
      toast({ title: 'Failed to search invoices', variant: 'destructive' });
    } finally {
      setIsSearchingInvoice(false);
    }
  };

  useEffect(() => {
    if (!createOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (e.key === 'F8') {
        e.preventDefault();
        resetCreateForm();
        searchRef.current?.focus();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSubmitReturn();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOpen, deleteTarget, selectedInvoice, returnLines, isSubmitting, canCreate, dayClosed, refundWithTaxHint, notes]);

  const createDialog = (
    <Dialog
      open={createOpen}
      onOpenChange={(open) => {
        setCreateOpen(open);
        if (!open) {
          resetCreateForm();
          onClearInitial?.();
        } else {
          window.setTimeout(() => searchRef.current?.focus(), 50);
        }
      }}
    >
      <DialogContent className="flex h-[min(92vh,920px)] w-[min(1100px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:rounded-lg">
        <DialogHeader className="shrink-0 space-y-1 border-b px-4 py-3 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <RotateCcw className="h-4 w-4" />
            New Sale Return
          </DialogTitle>
          <DialogDescription>
            Load invoice · type Return qty on each line · Process (F9).
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3">
      {/* Invoice lookup */}
      <div className="shrink-0 rounded-md border bg-card p-2.5">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_auto_1fr]">
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
              Invoice No. (F2)
            </Label>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={searchInvoice}
                onChange={(e) => setSearchInvoice(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void pickInvoiceBySearch();
                  }
                }}
                placeholder="Type invoice # then Enter"
                className="h-9 pl-8 font-mono"
              />
            </div>
          </div>
          <div className="flex items-end gap-2">
            <Button
              type="button"
              className="h-9 min-w-[140px]"
              onClick={() => void pickInvoiceBySearch()}
              disabled={isSearchingInvoice}
            >
              {isSearchingInvoice ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : null}
              Load Invoice
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9"
              onClick={() => {
                resetCreateForm();
                searchRef.current?.focus();
              }}
            >
              <Eraser className="h-3.5 w-3.5 mr-1" />
              Clear
            </Button>
          </div>
          <div className="rounded border bg-muted/30 px-3 py-1.5 text-sm min-h-[52px] flex flex-col justify-center">
            {selectedInvoice ? (
              <>
                <p className="font-semibold truncate">
                  {selectedInvoice.invoiceNumber} · {selectedInvoice.customerName}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {formatDate(selectedInvoice.createdAt, 'datetime')} · Bill{' '}
                  {formatMoney(selectedInvoice.total)}
                </p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">No invoice loaded</p>
            )}
          </div>
        </div>

        {/* Quick invoice pick list when searching */}
        {!selectedInvoice && searchInvoice.trim() && lookupInvoices.length > 0 && (
          <div className="mt-2 max-h-40 overflow-auto rounded border">
            <Table>
              <TableBody>
                {lookupInvoices.map((inv) => (
                  <TableRow
                    key={inv.id}
                    className="cursor-pointer text-sm"
                    onClick={() => {
                      setSelectedInvoice(inv);
                      setSearchInvoice(inv.invoiceNumber);
                      setReturnQtyByLine({});
                    }}
                  >
                    <TableCell className="py-1.5 font-mono text-xs font-semibold">
                      {inv.invoiceNumber}
                    </TableCell>
                    <TableCell className="py-1.5">{inv.customerName}</TableCell>
                    <TableCell className="py-1.5 text-right tabular-nums">
                      {formatMoney(inv.total)}
                    </TableCell>
                    <TableCell className="py-1.5 text-xs text-muted-foreground whitespace-nowrap">
                      {formatDate(inv.createdAt, 'short')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Single bill grid — return qty on each line */}
      <div
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
          sectionPanelClass('return')
        )}
      >
        <div
          className={cn(
            'flex shrink-0 items-center justify-between gap-2',
            sectionHeaderClass('return')
          )}
        >
          <span className="flex items-center gap-2">
            <RotateCcw className={cn('h-3.5 w-3.5 shrink-0', sectionIconClass('return'))} aria-hidden />
            Bill lines · enter Return qty
          </span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground normal-case font-normal">
              Lines <b className="text-foreground">{returnLines.length}</b> · Qty{' '}
              <b className="text-foreground">{itemsCount}</b>
            </span>
            {selectedInvoice && canCreate && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={returnAllRemaining}
              >
                Return all remaining
              </Button>
            )}
          </div>
        </div>
        <div className="app-h-scroll min-h-0 flex-1">
          {!selectedInvoice ? (
            <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
              Load an invoice to start return
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Item</TableHead>
                  <TableHead className="h-8 text-xs">Location</TableHead>
                  {showBatchExpiry && (
                    <TableHead className="h-8 text-xs hidden lg:table-cell">Batch / Expiry</TableHead>
                  )}
                  <TableHead className="h-8 text-center text-xs">Sold</TableHead>
                  <TableHead className="h-8 text-center text-xs">Already</TableHead>
                  <TableHead className="h-8 text-center text-xs">Left</TableHead>
                  <TableHead className="h-8 w-[5.5rem] text-right text-xs">Rate</TableHead>
                  <TableHead className="h-8 w-14 text-right text-xs">Disc%</TableHead>
                  <TableHead className="h-8 w-[88px] text-center text-xs">Return</TableHead>
                  <TableHead className="h-8 w-[5.5rem] text-right text-xs">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {selectedInvoice.items.map((item, index) => {
                  const lineKey = invoiceLineKey(item, index);
                  const max = getMaxReturnable(item, index);
                  const already =
                    returnedQty[lineKey] ??
                    (item.lineId ? 0 : returnedQty[item.productId]) ??
                    0;
                  const retQty = Math.max(0, Math.floor(Number(returnQtyByLine[lineKey]) || 0));
                  const useQty = Math.min(retQty, max);
                  const lineGross = Math.round(useQty * item.sellingPrice * 100) / 100;
                  const lineDisc = invoiceHasLineDisc
                    ? proportionalLineDiscount(item, useQty)
                    : 0;
                  const lineAmt = Math.max(
                    0,
                    Math.round((lineGross - lineDisc) * 100) / 100
                  );
                  const soldGross = Math.round(item.quantity * item.sellingPrice * 100) / 100;
                  const soldDisc = Math.max(0, Number(item.discount) || 0);
                  const discPct =
                    Number(item.discountPercent) > 0
                      ? Number(item.discountPercent)
                      : soldGross > 0 && soldDisc > 0.001
                        ? Math.round((soldDisc / soldGross) * 10000) / 100
                        : 0;
                  /** Show restore batches in Batch column only (not under item name). */
                  const batchLines =
                    showBatchExpiry && useQty > 0
                      ? sliceBatchAllocationsForReturn(item.batchAllocations, useQty, already, {
                          saleUnit: item.saleUnit,
                          unitsPerPack: item.unitsPerPack,
                        })
                      : item.batchAllocations;
                  return (
                    <TableRow
                      key={lineKey}
                      className={cn('text-sm', max < 1 && 'opacity-50')}
                    >
                      <TableCell className="py-1.5">
                        <p className="font-medium leading-tight">{item.productName}</p>
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground">
                        {productLocationById.get(item.productId) || '—'}
                      </TableCell>
                      {showBatchExpiry && (
                        <TableCell className="py-1.5 hidden lg:table-cell align-middle">
                          <BatchDetailLines
                            allocations={batchLines}
                            formatDate={formatDate}
                          />
                        </TableCell>
                      )}
                      <TableCell className="py-1.5 text-center tabular-nums">
                        {item.saleUnit && item.unitsPerPack
                          ? formatSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack)
                          : item.quantity}
                      </TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums">
                        {item.saleUnit && item.unitsPerPack
                          ? formatSaleQtyLabel(already, item.saleUnit, item.unitsPerPack)
                          : already}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'py-1.5 text-center tabular-nums font-semibold',
                          max < 1 && 'text-destructive'
                        )}
                      >
                        {item.saleUnit && item.unitsPerPack
                          ? formatSaleQtyLabel(max, item.saleUnit, item.unitsPerPack)
                          : max}
                      </TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums whitespace-nowrap">
                        {formatAmount(item.sellingPrice)}
                      </TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums text-xs whitespace-nowrap">
                        {discPct > 0 ? (
                          <span title={soldDisc > 0 ? `−${formatAmount(soldDisc)} on sale` : undefined}>
                            {discPct.toFixed(2)}%
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="py-1.5">
                        <Input
                          type="text"
                          inputMode="numeric"
                          disabled={max < 1 || !canCreate}
                          value={retQty > 0 ? String(retQty) : ''}
                          placeholder="0"
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^\d]/g, '');
                            setReturnQty(lineKey, raw === '' ? 0 : parseInt(raw, 10) || 0, max);
                          }}
                          onFocus={(e) => e.target.select()}
                          onKeyDown={(e) => {
                            const next = applyQtyAdjustKey(e, retQty || 0, {
                              min: 0,
                              max,
                              step: 1,
                            });
                            if (next != null) setReturnQty(lineKey, next, max);
                          }}
                          className="no-spinner mx-auto h-7 w-16 border text-center text-sm font-semibold tabular-nums"
                          title={max < 1 ? 'Nothing left to return' : `Return qty · max ${max} · +/−`}
                        />
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums text-orange-600 whitespace-nowrap">
                        {useQty > 0 ? formatAmount(lineAmt) : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>

        <div className="shrink-0 border-t bg-muted/40">
          <Table>
            <TableBody>
              <TableRow className="hover:bg-transparent border-0">
                <TableCell className="py-2" />
                <TableCell className="py-2" />
                {showBatchExpiry && <TableCell className="py-2 hidden lg:table-cell" />}
                <TableCell className="py-2" />
                <TableCell className="py-2" />
                <TableCell className="py-2" />
                <TableCell className="w-[5.5rem] py-2 text-right tabular-nums whitespace-nowrap font-medium">
                  {formatAmount(refundItemsGross)}
                </TableCell>
                <TableCell
                  className={cn(
                    'w-14 py-2 text-right tabular-nums whitespace-nowrap font-medium',
                    refundDiscount > 0 && 'text-destructive'
                  )}
                >
                  {refundDiscount > 0
                    ? `−${formatAmount(refundDiscount)}`
                    : formatAmount(0)}
                </TableCell>
                <TableCell className="w-[88px] py-2" />
                <TableCell className="w-[5.5rem] py-2 text-right tabular-nums whitespace-nowrap font-bold text-orange-600">
                  {formatAmount(refundWithTaxHint)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>

        <div className="border-t bg-muted/30 p-3 space-y-2 shrink-0">
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
              Remarks
            </Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Return reason (optional)"
              className="h-9 text-sm"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] uppercase text-muted-foreground">Refund Amount</p>
              <p className="text-2xl font-black tabular-nums text-orange-600 leading-none">
                {formatAmount(refundWithTaxHint)}
              </p>
              {returnTaxEstimate > 0 && (
                <p className="mt-1 text-[10px] text-muted-foreground tabular-nums">
                  Includes tax share +{formatAmount(returnTaxEstimate)}
                </p>
              )}
            </div>
            {canCreate && (
              <Button
                type="button"
                size="lg"
                className="h-11 min-w-[160px] font-bold bg-orange-600 hover:bg-orange-700"
                disabled={!selectedInvoice || returnLines.length === 0 || isSubmitting}
                onClick={() => void handleSubmitReturn()}
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4 mr-2" />
                )}
                {isSubmitting ? 'Saving…' : 'Process (F9)'}
              </Button>
            )}
          </div>
        </div>
      </div>
        </div>
      </DialogContent>
    </Dialog>
  );

  const deleteDialog = (
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-5 h-5" />
              Delete Return?
            </DialogTitle>
            <DialogDescription>
              Delete <strong>{deleteTarget?.returnNumber}</strong>? Stock will reverse and sales
              totals will update.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDeleteReturn}>
              Delete Return
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );

  if (dialogOnly) {
    return (
      <>
        {createDialog}
        {deleteDialog}
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
      {/* Return register */}
      <div className="shrink-0 grid gap-2 sm:grid-cols-3">
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Returns</p>
          <p className="text-lg font-bold tabular-nums">{historySummary.count}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Lines</p>
          <p className="text-lg font-bold tabular-nums">{historySummary.lines}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Total Refund</p>
          <p className="text-lg font-bold tabular-nums text-orange-600">
            {formatMoney(historySummary.refund)}
          </p>
        </div>
      </div>

      {listError && (
        <ListErrorBanner
          message={listError}
          onRetry={() => void loadHistoryPage(page, historySearch, focusInvoiceId)}
        />
      )}

      <div
        ref={historyRef}
        className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.2fr_1fr]"
      >
        <div className="relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          {listLoading && <ListLoadingOverlay />}
          <div className="flex shrink-0 flex-col gap-2 border-b bg-muted/50 px-3 py-1.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Return Register
              </span>
              <span className="text-xs text-muted-foreground">
                {total === 0 ? (
                  '0'
                ) : (
                  <>
                    {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{' '}
                    <b className="text-foreground">{total}</b>
                  </>
                )}
              </span>
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search return / invoice..."
                className="h-7 pl-7 text-xs"
                disabled={!!focusInvoiceId}
              />
            </div>
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Return #</TableHead>
                  <TableHead className="h-8 text-xs">Invoice</TableHead>
                  <TableHead className="h-8 text-xs">Customer</TableHead>
                  <TableHead className="h-8 text-right text-xs">Refund</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageItems.length === 0 && !listLoading ? (
                  <ListEmptyRow
                    colSpan={5}
                    message={listError ? 'Could not load returns.' : 'No returns yet'}
                  />
                ) : (
                  pageItems.map((ret) => (
                    <TableRow
                      key={ret.id}
                      onClick={() => setSelectedReturnId(ret.id)}
                      className={cn(
                        'cursor-pointer text-sm',
                        selectedReturnId === ret.id && 'bg-orange-500/10 hover:bg-orange-500/15'
                      )}
                    >
                      <TableCell className="py-1.5 font-mono text-xs font-semibold text-orange-600">
                        {ret.returnNumber}
                      </TableCell>
                      <TableCell className="py-1.5 font-mono text-xs">{ret.invoiceNumber}</TableCell>
                      <TableCell className="py-1.5 truncate max-w-[120px]">{ret.customerName}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums text-orange-600">
                        -{formatMoney(ret.total)}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {formatDate(ret.createdAt, 'short')}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {total > 0 && (
            <div className="shrink-0 flex items-center justify-between gap-2 border-t bg-muted/40 px-2 py-1">
              <span className="text-xs text-muted-foreground">
                Page {page + 1} of {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7"
                  disabled={listLoading || page <= 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Prev
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7"
                  disabled={listLoading || page >= totalPages - 1}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="shrink-0 border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Return Detail
            </span>
          </div>
          {!selectedReturn ? (
            <div className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
              Select a return from register
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 border-b p-3 text-sm">
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Return #</p>
                  <p className="font-mono font-semibold text-orange-600">{selectedReturn.returnNumber}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Against Invoice</p>
                  <p className="font-mono font-semibold">{selectedReturn.invoiceNumber}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Customer</p>
                  <p className="font-semibold truncate">{selectedReturn.customerName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Refund</p>
                  <p className="text-lg font-black text-orange-600 tabular-nums">
                    {formatAmount(selectedReturn.total)}
                  </p>
                  <div className="mt-0.5 flex justify-end gap-3 text-[10px] text-muted-foreground tabular-nums">
                    {(Number(selectedReturn.discount) || 0) > 0 && (
                      <span className="text-destructive">
                        Disc −{formatAmount(selectedReturn.discount || 0)}
                      </span>
                    )}
                    {(Number(selectedReturn.tax) || 0) > 0 && (
                      <span>Tax +{formatAmount(selectedReturn.tax || 0)}</span>
                    )}
                  </div>
                </div>
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 text-xs">Item</TableHead>
                      <TableHead className="h-8 text-center text-xs">Qty</TableHead>
                      <TableHead className="h-8 text-right text-xs">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedReturn.items.map((item, idx) => {
                      const sold =
                        batchSourceInvoice?.items.find(
                          (s) => item.lineId && s.lineId === item.lineId
                        ) ||
                        batchSourceInvoice?.items.find((s) => s.productId === item.productId);
                      const restore =
                        item.batchAllocations?.length
                          ? item.batchAllocations
                          : sliceBatchAllocationsForReturn(
                              sold?.batchAllocations,
                              item.quantity,
                              0,
                              {
                                saleUnit: sold?.saleUnit || item.saleUnit,
                                unitsPerPack: sold?.unitsPerPack || item.unitsPerPack,
                              }
                            );
                      return (
                      <TableRow key={`${item.lineId || item.productId}-${idx}`} className="text-sm">
                        <TableCell className="py-1">
                          <p className="font-medium">{item.productName}</p>
                          {showBatchExpiry && restore.length > 0 && (
                            <BatchDetailLines allocations={restore} formatDate={formatDate} className="mt-0.5" />
                          )}
                        </TableCell>
                        <TableCell className="py-1 text-center tabular-nums">
                          {(sold?.saleUnit || item.saleUnit) &&
                          (sold?.unitsPerPack || item.unitsPerPack)
                            ? formatSaleQtyLabel(
                                item.quantity,
                                (sold?.saleUnit || item.saleUnit)!,
                                (sold?.unitsPerPack || item.unitsPerPack)!
                              )
                            : item.quantity}
                        </TableCell>
                        <TableCell className="py-1 text-right tabular-nums">
                          {formatMoney(item.total)}
                        </TableCell>
                      </TableRow>
                    );})}
                  </TableBody>
                </Table>
              </div>
              <div className="border-t p-2 flex justify-between items-center gap-2">
                <p className="text-[11px] text-muted-foreground truncate">
                  {selectedReturn.notes || formatDate(selectedReturn.createdAt, 'long')}
                </p>
                {canDeleteReturns && (
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-8 shrink-0"
                    onClick={() => setDeleteTarget(selectedReturn)}
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    Delete
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {createDialog}
      {deleteDialog}
    </div>
  );
}

/** Overlay dialog for New Return from Sale Register (no history chrome). */
export function SaleReturnDialog({
  open,
  onOpenChange,
  initialInvoice = null,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialInvoice?: Invoice | null;
  onSaved?: () => void;
}) {
  return (
    <SaleReturnsPanel
      dialogOnly
      createOpen={open}
      onCreateOpenChange={onOpenChange}
      initialInvoice={initialInvoice}
      onSaved={onSaved}
    />
  );
}
