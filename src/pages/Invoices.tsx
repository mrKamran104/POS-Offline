import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import { renderThermalReceiptHtml, renderA4InvoiceHtml, bumpThermalReprintCount } from '@/lib/print';
import { mergePrintTemplate } from '@/lib/print/types';
import { fbrInvoiceQrDataUrl } from '@/lib/print/fbrQrDataUrl';
import { formatPaymentSplitLabel, cashReceivedAndChange, stripSaleNoteMeta, PAYMENT_METHOD_OPTIONS, paymentMethodLabel } from '@/lib/paymentSplit';
import { api } from '@/lib/api';
import { BillDetailLines } from '@/components/sales/BillDetailLines';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Search,
  Printer,
  Trash2,
  FileText,
  AlertTriangle,
  RefreshCw,
  Eye,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  ArrowLeft,
  Pencil,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { SaleReturnsPanel, SaleReturnDialog } from '@/components/sales/SaleReturnsPanel';
import { useInvoiceReturnStatus } from '@/hooks/useInvoiceReturnStatus';
import { ListEmptyRow, ListErrorBanner, ListLoadingOverlay } from '@/components/list';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { Invoice } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';

type DateRange = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

const PAGE_SIZE = 100;

export default function Invoices() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { deleteInvoice } = usePOS();
  const { can, canAccessPage, isAdmin } = usePermissions();
  const { settings, logoUrl, settingsReady } = usePrintAssets();
  const { formatMoney, formatAmount, formatDate, dateKey, todayKey, subDaysFromKey, nowParts, timezone } =
    useShopLocale();
  const { enableDayClose } = useDayClosedStatus();
  const { toast } = useToast();
  const printTpl = mergePrintTemplate(settings?.templateConfig);
  const taxLabel = printTpl.taxLabel || 'VAT';
  const thermalWidth = printTpl.thermal.paperWidth === '58mm' ? '58mm' : '80mm';

  const showRegister = canAccessPage('invoices');
  const showReturns = canAccessPage('returns');

  const urlWantsReturn =
    searchParams.get('return') === '1' || searchParams.get('tab') === 'returns';

  const [returnMode, setReturnMode] = useState(
    () => (urlWantsReturn && showReturns) || (!showRegister && showReturns)
  );
  const [returnInvoice, setReturnInvoice] = useState<Invoice | null>(null);
  const [returnFocusHistory, setReturnFocusHistory] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [createDialogInvoice, setCreateDialogInvoice] = useState<Invoice | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [datePreset, setDatePreset] = useState<DateRange>('today');
  const [payFilter, setPayFilter] = useState<string>('all');
  const [fbrFilter, setFbrFilter] = useState<string>('all');
  const [fbrRetrying, setFbrRetrying] = useState(false);
  const [fromDate, setFromDate] = useState(() => subDaysFromKey(todayKey(), 30));
  const [toDate, setToDate] = useState(() => todayKey());
  const [page, setPage] = useState(0);
  const [pageItems, setPageItems] = useState<Invoice[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({
    count: 0,
    sales: 0,
    discount: 0,
    profit: 0,
    items: 0,
    returnTotal: 0,
  });
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const {
    target: deleteDialog,
    open: deleteOpen,
    ask: askDelete,
    close: closeDeleteDialog,
    onOpenChange: onDeleteOpenChange,
  } = useConfirmTarget<Invoice>();
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [returnsRefreshTick, setReturnsRefreshTick] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewTitle, setPreviewTitle] = useState('');
  const [previewVariant, setPreviewVariant] = useState<'a4' | 'thermal'>('a4');
  const requestIdRef = useRef(0);
  const returnInvoiceIdRef = useRef<string | null>(null);

  const clearReturnQuery = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('return');
    next.delete('invoice');
    next.delete('tab');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const setReturnQuery = useCallback(
    (invoiceId?: string | null) => {
      const next = new URLSearchParams(searchParams);
      next.set('return', '1');
      next.delete('tab');
      if (invoiceId) next.set('invoice', invoiceId);
      else next.delete('invoice');
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const startReturn = useCallback((inv: Invoice) => {
    setCreateDialogInvoice(inv);
    setCreateDialogOpen(true);
  }, []);

  const startReturnDetails = useCallback(
    (inv: Invoice) => {
      setReturnInvoice(inv);
      returnInvoiceIdRef.current = inv.id;
      setReturnFocusHistory(true);
      setReturnMode(true);
      setReturnQuery(inv.id);
    },
    [setReturnQuery]
  );

  const startReturnsHistory = useCallback(() => {
    setReturnInvoice(null);
    returnInvoiceIdRef.current = null;
    setReturnFocusHistory(false);
    setReturnMode(true);
    setReturnQuery(null);
  }, [setReturnQuery]);

  const backToRegister = useCallback(() => {
    setReturnMode(false);
    setReturnInvoice(null);
    returnInvoiceIdRef.current = null;
    setReturnFocusHistory(false);
    clearReturnQuery();
  }, [clearReturnQuery]);

  // Sync return mode from URL / permission-only returns access
  useEffect(() => {
    if (!showReturns) {
      if (returnMode) {
        setReturnMode(false);
        setReturnInvoice(null);
        returnInvoiceIdRef.current = null;
      }
      return;
    }

    if (!showRegister) {
      setReturnMode(true);
    }

    const wantReturn = searchParams.get('return') === '1' || searchParams.get('tab') === 'returns';
    if (!wantReturn) {
      if (returnMode && showRegister) {
        setReturnMode(false);
        setReturnInvoice(null);
        returnInvoiceIdRef.current = null;
        setReturnFocusHistory(false);
      }
      const saleId = searchParams.get('id');
      if (saleId) {
        setSelectedId(saleId);
      }
      return;
    }

    setReturnMode(true);

    const invoiceId = searchParams.get('invoice');
    if (!invoiceId) {
      if (returnInvoiceIdRef.current !== null) {
        setReturnInvoice(null);
        returnInvoiceIdRef.current = null;
      }
      return;
    }

    if (returnInvoiceIdRef.current === invoiceId) {
      return;
    }

    let cancelled = false;
    (async () => {
      const local =
        (selectedInvoice?.id === invoiceId ? selectedInvoice : null) ||
        pageItems.find((i) => i.id === invoiceId) ||
        null;
      if (local) {
        if (!cancelled) {
          setReturnInvoice(local);
          returnInvoiceIdRef.current = local.id;
          if (!returnFocusHistory) {
            setCreateDialogInvoice(local);
            setCreateDialogOpen(true);
          }
        }
        return;
      }
      try {
        const found = (await api.getInvoice(invoiceId)) as Invoice;
        if (!cancelled) {
          setReturnInvoice(found || null);
          returnInvoiceIdRef.current = found?.id ?? null;
          if (found && !returnFocusHistory) {
            setCreateDialogInvoice(found);
            setCreateDialogOpen(true);
          }
        }
      } catch {
        if (!cancelled) {
          setReturnInvoice(null);
          returnInvoiceIdRef.current = null;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, showRegister, showReturns]);

  const dateRange = useMemo(() => {
    const today = todayKey();
    const pad = (n: number) => String(n).padStart(2, '0');

    if (datePreset === 'today') {
      return { from: today, to: today };
    }

    if (datePreset === 'yesterday') {
      const day = subDaysFromKey(today, 1);
      return { from: day, to: day };
    }

    if (datePreset === 'week') {
      return { from: subDaysFromKey(today, 6), to: today };
    }

    if (datePreset === 'custom') {
      return { from: fromDate, to: toDate };
    }

    const { year, month } = nowParts();
    const monthStart = `${year}-${pad(month)}-01`;
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    const monthEnd = subDaysFromKey(`${nextYear}-${pad(nextMonth)}-01`, 1);
    return { from: monthStart, to: monthEnd };
  }, [datePreset, fromDate, toDate, todayKey, subDaysFromKey, nowParts]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const loadPage = useCallback(
    async (
      nextPage: number,
      q: string,
      from?: string,
      to?: string,
      tz?: string,
      pay?: string,
      fbr?: string
    ) => {
      const reqId = ++requestIdRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const result = await api.getInvoicesPage({
          q: q.trim() || undefined,
          from,
          to,
          tz,
          pay: pay && pay !== 'all' ? pay : undefined,
          fbr: fbr && fbr !== 'all' ? fbr : undefined,
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== requestIdRef.current) return;
        const items = (result.items || []) as Invoice[];
        setPageItems(items);
        setTotal(Number(result.total) || 0);
        const s = result.summary;
        setSummary({
          count: Number(s?.count ?? result.total) || 0,
          sales: Number(s?.sales) || 0,
          discount: Number(s?.discount) || 0,
          profit: Number(s?.profit) || 0,
          items: Number(s?.itemsPage) || 0,
          returnTotal: Number(s?.returnTotal) || 0,
        });
      } catch (error: unknown) {
        if (reqId !== requestIdRef.current) return;
        setListError(getErrorMessage(error, 'Failed to load invoices'));
        setPageItems([]);
        setTotal(0);
        setSummary({ count: 0, sales: 0, discount: 0, profit: 0, items: 0, returnTotal: 0 });
      } finally {
        if (reqId === requestIdRef.current) setListLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (returnMode || !showRegister) return;
    const delay = searchTerm.trim() ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone, payFilter, fbrFilter);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [
    returnMode,
    showRegister,
    page,
    searchTerm,
    dateRange.from,
    dateRange.to,
    timezone,
    payFilter,
    fbrFilter,
    loadPage,
  ]);

  const selected =
    selectedInvoice ||
    (selectedId ? pageItems.find((i) => i.id === selectedId) || null : null);
  const returnStatus = useInvoiceReturnStatus(selected?.id);

  useEffect(() => {
    if (!selectedId) {
      setSelectedInvoice(null);
      return;
    }
    const onPage = pageItems.find((i) => i.id === selectedId);
    if (onPage) {
      setSelectedInvoice(onPage);
      return;
    }
    let cancelled = false;
    void api
      .getInvoice(selectedId)
      .then((raw) => {
        if (cancelled) return;
        const inv = raw as Invoice;
        if (inv?.id) setSelectedInvoice(inv);
      })
      .catch(() => {
        if (!cancelled) setSelectedInvoice(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pageItems, selectedId]);

  const handlePrintReceipt = async (invoice: Invoice) => {
    if (!settingsReady || !settings) {
      toast({
        title: 'Shop settings not loaded',
        description: 'Wait a moment and try print again.',
        variant: 'destructive',
      });
      return;
    }
    setPreviewTitle(`Receipt ${invoice.invoiceNumber}`);
    setPreviewVariant('thermal');
    const tpl = mergePrintTemplate(settings.templateConfig);
    let fbrQr: string | null = null;
    if (tpl.fbr.enabled && invoice.fbrInvoiceNumber) {
      fbrQr = await fbrInvoiceQrDataUrl(invoice.fbrInvoiceNumber);
    }
    setPreviewHtml(
      renderThermalReceiptHtml(invoice, settings, logoUrl, { reprint: true, fbrQrDataUrl: fbrQr })
    );
    setPreviewOpen(true);
  };

  const handlePrintA4 = async (invoice: Invoice) => {
    if (!settingsReady || !settings) {
      toast({
        title: 'Shop settings not loaded',
        description: 'Wait a moment and try print again.',
        variant: 'destructive',
      });
      return;
    }
    setPreviewTitle(`Invoice ${invoice.invoiceNumber}`);
    setPreviewVariant('a4');
    const tpl = mergePrintTemplate(settings.templateConfig);
    let fbrQr: string | null = null;
    if (tpl.fbr.enabled && invoice.fbrInvoiceNumber) {
      fbrQr = await fbrInvoiceQrDataUrl(invoice.fbrInvoiceNumber);
    }
    setPreviewHtml(renderA4InvoiceHtml(invoice, settings, logoUrl, { fbrQrDataUrl: fbrQr }));
    setPreviewOpen(true);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone, payFilter, fbrFilter);
      toast({ title: 'Sale register refreshed' });
    } finally {
      setRefreshing(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteDialog) return;
    if (deletingRef.current) return;
    const recordDate = dateKey(deleteDialog.createdAt);
    const ok = await assertRecordDateOpen(recordDate, isAdmin, toast, {
      enableDayClose,
      actionLabel: 'Deleting',
    });
    if (!ok) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await deleteInvoice(deleteDialog.id);
      toast({ title: 'Invoice deleted', description: 'Stock restored to item master.' });
      if (selectedId === deleteDialog.id) {
        setSelectedId(null);
        setSelectedInvoice(null);
      }
      closeDeleteDialog();
      await loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone, payFilter, fbrFilter);
    } catch {
      toast({ title: 'Failed to delete invoice', variant: 'destructive' });
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  if (returnMode && showReturns) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar
          title="Returns"
          icon={RotateCcw}
          subtitle="Return register · Reprint invoice / delete"
          actions={
            <>
              {can('returns.create') && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8"
                  onClick={() => {
                    setCreateDialogInvoice(null);
                    setCreateDialogOpen(true);
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1" />
                  New Return
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => {
                  setRefreshing(true);
                  setReturnsRefreshTick((n) => n + 1);
                }}
                disabled={refreshing}
              >
                <RefreshCw className={cn('h-3.5 w-3.5 mr-1', refreshing && 'animate-spin')} />
                Refresh
              </Button>
              {showRegister && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8"
                  onClick={backToRegister}
                >
                  <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                  Back to Sales
                </Button>
              )}
            </>
          }
        />
        <SaleReturnsPanel
          initialInvoice={
            createDialogOpen
              ? createDialogInvoice
              : createDialogInvoice ?? (returnFocusHistory ? returnInvoice : null)
          }
          focusHistory={returnFocusHistory && !createDialogOpen}
          onBack={backToRegister}
          onClearInitial={() => {
            setCreateDialogInvoice(null);
            // Deep-linked create (?return=1&invoice=) — drop invoice from URL on Clear.
            // Keep history focus when browsing a bill's returns.
            if (!returnFocusHistory) {
              setReturnInvoice(null);
              returnInvoiceIdRef.current = null;
              setReturnQuery(null);
            }
          }}
          createOpen={createDialogOpen}
          onCreateOpenChange={(open) => {
            setCreateDialogOpen(open);
            if (!open) {
              window.setTimeout(() => setCreateDialogInvoice(null), 220);
            }
          }}
          onSaved={() => {
            void handleRefresh();
          }}
          refreshTick={returnsRefreshTick}
          onRefreshDone={() => {
            setRefreshing(false);
            toast({ title: 'Return register refreshed' });
          }}
        />
      </PageShell>
    );
  }

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Sales"
        icon={FileText}
        subtitle="Today's bills · Reprint / return"
        actions={
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1', refreshing && 'animate-spin')} />
              Refresh
            </Button>
            {showReturns && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={startReturnsHistory}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1" />
                Returns history
              </Button>
            )}
          </>
        }
      />

      {/* Filters */}
      <div className="shrink-0 rounded-md border bg-card p-2.5">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-7">
          <div className="col-span-2 space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
              Search
            </Label>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(0);
                }}
                placeholder="Invoice no. / customer / remarks..."
                className="h-9 pl-8"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
              Period
            </Label>
            <Select
              value={datePreset}
              onValueChange={(v) => {
                setDatePreset(v as DateRange);
                setPage(0);
              }}
            >
              <SelectTrigger className="h-9 w-full">
                <SelectValue placeholder="Period" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="yesterday">Yesterday</SelectItem>
                <SelectItem value="week">Last 7 Days</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
              Payment
            </Label>
            <Select
              value={payFilter}
              onValueChange={(v) => {
                setPayFilter(v);
                setPage(0);
              }}
            >
              <SelectTrigger className="h-9 w-full">
                <SelectValue placeholder="Payment" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {PAYMENT_METHOD_OPTIONS.map((opt) => (
                  <SelectItem key={opt.id} value={opt.id}>
                    {opt.label}
                  </SelectItem>
                ))}
                <SelectItem value="mixed">Mixed</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {printTpl.fbr.enabled && (
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
                FBR
              </Label>
              <Select
                value={fbrFilter}
                onValueChange={(v) => {
                  setFbrFilter(v);
                  setPage(0);
                }}
              >
                <SelectTrigger className="h-9 w-full">
                  <SelectValue placeholder="FBR" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="needs_attention">Needs retry</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value="submitted">Submitted</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          {datePreset === 'custom' && (
            <>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
                  From
                </Label>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(0);
                  }}
                  className="h-9"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
                  To
                </Label>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setPage(0);
                  }}
                  className="h-9"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Summary strip */}
      <div className="shrink-0 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Bills</p>
          <p className="text-lg font-bold tabular-nums">{summary.count}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Net sales</p>
          <p className="text-lg font-bold tabular-nums text-primary">
            {formatAmount(summary.sales)}
          </p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Discount</p>
          <p className="text-lg font-bold tabular-nums">{formatAmount(summary.discount)}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Returns</p>
          <p className="text-lg font-bold tabular-nums text-emerald-600">
            {formatAmount(summary.returnTotal)}
          </p>
        </div>
      </div>

      {listError && (
        <ListErrorBanner
          message={listError}
          onRetry={() =>
            void loadPage(
              page,
              searchTerm,
              dateRange.from,
              dateRange.to,
              timezone,
              payFilter,
              fbrFilter
            )
          }
        />
      )}

      {/* Master-detail */}
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.4fr_1fr]">
        {/* Invoice list */}
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card relative">
          {listLoading && <ListLoadingOverlay />}
          <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Invoice List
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
          <div className="app-h-scroll min-h-0 flex-1">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Invoice #</TableHead>
                  <TableHead className="h-8 text-xs">Date / Time</TableHead>
                  <TableHead className="h-8 text-xs">Customer</TableHead>
                  <TableHead className="h-8 text-center text-xs">Items</TableHead>
                  <TableHead className="h-8 text-xs">Pay</TableHead>
                  <TableHead className="h-8 text-right text-xs">Net Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageItems.length === 0 && !listLoading ? (
                  <ListEmptyRow
                    colSpan={6}
                    message={
                      listError
                        ? 'Could not load invoices.'
                        : 'No invoices found. Create sales from POS.'
                    }
                  />
                ) : (
                  pageItems.map((invoice) => (
                    <TableRow
                      key={invoice.id}
                      onClick={() => {
                        setSelectedId(invoice.id);
                        setSelectedInvoice(invoice);
                      }}
                      className={cn(
                        'cursor-pointer text-sm',
                        selectedId === invoice.id && 'bg-primary/10 hover:bg-primary/15'
                      )}
                    >
                      <TableCell className="py-1.5 font-mono text-xs font-semibold">
                        <span className="inline-flex items-center gap-1 flex-wrap">
                          {invoice.invoiceNumber}
                          {(invoice.returnCount || 0) > 0 ? (
                            <Badge
                              variant="secondary"
                              className="h-5 gap-0.5 px-1.5 text-[10px] font-semibold text-orange-700 dark:text-orange-400"
                              title={`${invoice.returnCount} return${invoice.returnCount === 1 ? '' : 's'}`}
                            >
                              <RotateCcw className="h-2.5 w-2.5" />
                              {invoice.returnCount}
                            </Badge>
                          ) : null}
                          {printTpl.fbr.enabled &&
                          invoice.fbrStatus &&
                          invoice.fbrStatus !== 'skipped' ? (
                            <Badge
                              variant="outline"
                              className={cn(
                                'h-5 px-1.5 text-[10px] font-semibold capitalize',
                                invoice.fbrStatus === 'submitted' &&
                                  'border-emerald-500/40 text-emerald-700 dark:text-emerald-400',
                                (invoice.fbrStatus === 'pending' ||
                                  invoice.fbrStatus === 'failed') &&
                                  'border-amber-500/50 text-amber-800 dark:text-amber-300'
                              )}
                              title={
                                invoice.fbrInvoiceNumber ||
                                invoice.fbrLastError ||
                                invoice.fbrStatus
                              }
                            >
                              FBR {invoice.fbrStatus}
                            </Badge>
                          ) : null}
                        </span>
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground whitespace-nowrap">
                        {formatDate(invoice.createdAt, 'datetime')}
                      </TableCell>
                      <TableCell className="py-1.5 font-medium truncate max-w-[140px]">
                        {invoice.customerName}
                      </TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums">
                        {invoice.items.length}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground whitespace-nowrap">
                        {paymentMethodLabel(invoice.paymentMethod)}
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatAmount(invoice.total)}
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

        {/* Bill detail */}
        <div className="flex min-h-0 min-w-0 flex-col rounded-md border bg-card overflow-hidden">
          <div className="border-b bg-muted/50 px-3 py-1.5 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Bill Detail
            </span>
            {selected && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {selected.invoiceNumber}
              </Badge>
            )}
          </div>

          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-muted-foreground">
              <Eye className="h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">Select an invoice</p>
              <p className="text-xs text-center">
                Click a row to view bill detail.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 border-b p-3 text-sm">
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Customer</p>
                  <p className="font-semibold truncate">{selected.customerName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Date</p>
                  <p className="font-medium text-xs">{formatDate(selected.createdAt, 'long')}</p>
                </div>
                {(selected.createdByName || selected.salesman)?.trim() && (
                  <div>
                    <p className="text-[10px] uppercase text-muted-foreground">Cashier</p>
                    <p className="font-medium truncate">
                      {(selected.createdByName || selected.salesman || '').trim()}
                    </p>
                  </div>
                )}
                <div className={(selected.createdByName || selected.salesman)?.trim() ? 'text-right' : undefined}>
                  <p className="text-[10px] uppercase text-muted-foreground">Payment</p>
                  <p className="font-medium text-xs truncate">
                    {formatPaymentSplitLabel(selected, formatMoney)}
                  </p>
                </div>
              </div>

              <BillDetailLines
                items={selected.items}
                subtotal={selected.subtotal}
                discount={selected.discount}
                tax={selected.tax}
                taxLabel={taxLabel}
                total={selected.total}
                received={cashReceivedAndChange(selected)?.received}
                change={cashReceivedAndChange(selected)?.change}
                remarks={stripSaleNoteMeta(selected.notes)}
                formatAmount={formatAmount}
              />

              <div className="shrink-0 border-t bg-muted/30 p-3 space-y-1.5 text-sm">
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    className="h-8"
                    onClick={() => void handlePrintReceipt(selected)}
                  >
                    <Printer className="h-3.5 w-3.5 mr-1" />
                    Receipt
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-8"
                    onClick={() => handlePrintA4(selected)}
                  >
                    <FileText className="h-3.5 w-3.5 mr-1" />
                    A4
                  </Button>
                  {selected.fbrStatus &&
                    selected.fbrStatus !== 'submitted' &&
                    selected.fbrStatus !== 'skipped' && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8"
                        disabled={fbrRetrying}
                        onClick={() => {
                          void (async () => {
                            setFbrRetrying(true);
                            try {
                              const updated = (await api.submitInvoiceToFbr(selected.id)) as Invoice;
                              setSelectedInvoice(updated);
                              setPageItems((prev) =>
                                prev.map((row) => (row.id === updated.id ? { ...row, ...updated } : row))
                              );
                              toast({
                                title:
                                  updated.fbrStatus === 'submitted'
                                    ? 'FBR submitted'
                                    : 'FBR still pending',
                                description:
                                  updated.fbrStatus === 'submitted'
                                    ? updated.fbrInvoiceNumber || 'Invoice posted to FBR'
                                    : updated.fbrLastError ||
                                      'Sale is saved locally — try again or check Settings token/NTN',
                                variant:
                                  updated.fbrStatus === 'submitted' ? undefined : 'destructive',
                              });
                            } catch (err) {
                              toast({
                                title: 'FBR submit failed',
                                description: getErrorMessage(
                                  err,
                                  'Sale stays local — check connection and Settings'
                                ),
                                variant: 'destructive',
                              });
                            } finally {
                              setFbrRetrying(false);
                            }
                          })();
                        }}
                      >
                        {fbrRetrying ? (
                          <RefreshCw className="mr-1 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="mr-1 h-3.5 w-3.5" />
                        )}
                        Retry FBR
                      </Button>
                    )}
                  {showReturns && returnStatus.count > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => startReturnDetails(selected)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                      View returns
                      <Badge variant="secondary" className="ml-1.5 h-5 px-1.5 text-[10px]">
                        {returnStatus.count}
                      </Badge>
                    </Button>
                  )}
                  {can('returns.create') && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => startReturn(selected)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                      New return
                    </Button>
                  )}
                  {can('invoices.edit') && returnStatus.count === 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => navigate(`/pos?invoice=${selected.id}`)}
                    >
                      <Pencil className="h-3.5 w-3.5 mr-1" />
                      Modify
                    </Button>
                  )}
                  {can('invoices.delete') && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-8"
                      onClick={() => askDelete(selected)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={previewTitle}
        html={previewHtml}
        variant={previewVariant}
        paperWidth={thermalWidth}
        onPrinted={() => {
          if (previewVariant === 'thermal' && selected?.id) {
            bumpThermalReprintCount(selected.id);
          }
        }}
      />

      <SaleReturnDialog
        open={createDialogOpen}
        onOpenChange={(open) => {
          setCreateDialogOpen(open);
          if (!open) {
            window.setTimeout(() => setCreateDialogInvoice(null), 220);
          }
        }}
        initialInvoice={createDialogInvoice}
        onSaved={() => {
          void handleRefresh();
        }}
      />

      <Dialog open={deleteOpen} onOpenChange={onDeleteOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-5 h-5" />
              Delete Invoice
            </DialogTitle>
            <DialogDescription>
              Delete invoice <strong>{deleteDialog?.invoiceNumber}</strong>? Stock will be
              restored to item master. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => closeDeleteDialog()}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? 'Deleting...' : 'Delete Invoice'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
