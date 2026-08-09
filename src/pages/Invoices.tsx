import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import { printThermalReceipt, printA4Invoice } from '@/lib/print';
import { formatPaymentSplitLabel } from '@/lib/paymentSplit';
import { formatSaleQtyLabel } from '@/lib/looseStock';
import { api } from '@/lib/api';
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
  ShoppingCart,
  Eye,
  Download,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  ArrowLeft,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { SaleReturnsPanel, SaleReturnDialog } from '@/components/sales/SaleReturnsPanel';
import { useInvoiceReturnStatus } from '@/hooks/useInvoiceReturnStatus';
import { ListEmptyRow, ListErrorBanner, ListLoadingOverlay } from '@/components/list';
import { Invoice } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';

type DateRange = 'today' | 'week' | 'month' | 'custom';

const PAGE_SIZE = 50;

export default function Invoices() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { deleteInvoice } = usePOS();
  const { can, canViewProfit, canAccessPage, isAdmin } = usePermissions();
  const { settings, logoUrl, settingsReady } = usePrintAssets();
  const { formatMoney, formatAmount, formatDate, dateKey, todayKey, subDaysFromKey, nowParts, timezone } =
    useShopLocale();
  const { enableDayClose } = useDayClosedStatus();
  const { toast } = useToast();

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
  const [datePreset, setDatePreset] = useState<DateRange>('month');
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
  });
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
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
    if (!wantReturn) return;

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
    async (nextPage: number, q: string, from?: string, to?: string, tz?: string) => {
      const reqId = ++requestIdRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const result = await api.getInvoicesPage({
          q: q.trim() || undefined,
          from,
          to,
          tz,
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
        });
      } catch (error: unknown) {
        if (reqId !== requestIdRef.current) return;
        setListError(getErrorMessage(error, 'Failed to load invoices'));
        setPageItems([]);
        setTotal(0);
        setSummary({ count: 0, sales: 0, discount: 0, profit: 0, items: 0 });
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
      void loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone);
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

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const { blob, filename, count } = await api.downloadInvoicesCsv({
        q: searchTerm.trim() || undefined,
        from: dateRange.from,
        to: dateRange.to,
        tz: timezone,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast({
        title: 'CSV exported',
        description: `${count} invoice${count === 1 ? '' : 's'} matching current filters`,
      });
    } catch (error: unknown) {
      toast({
        title: 'Export failed',
        description: getErrorMessage(error, 'Could not export CSV'),
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  };

  const handlePrintReceipt = async (invoice: Invoice) => {
    if (!settingsReady) {
      toast({
        title: 'Shop settings not loaded',
        description: 'Wait a moment and try print again.',
        variant: 'destructive',
      });
      return;
    }
    const printed = await printThermalReceipt(invoice, settings, logoUrl);
    if (!printed.ok) {
      toast({
        title: 'Print blocked',
        description: printed.error || 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
      return;
    }
    if (printed.usedDialogFallback) {
      toast({
        title: 'Direct print failed',
        description: printed.error || 'Opened the system print dialog instead.',
        variant: 'destructive',
      });
      return;
    }
    toast({ title: 'Thermal receipt sent to print' });
  };

  const handlePrintA4 = (invoice: Invoice) => {
    if (!printA4Invoice(invoice, settings, logoUrl)) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
      return;
    }
    toast({ title: 'A4 invoice opened for print' });
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone);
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
      setDeleteDialog(null);
      await loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone);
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
          title="Returns History"
          icon={RotateCcw}
          subtitle="Past sale returns · New Return opens a dialog"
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
            if (!open) setCreateDialogInvoice(null);
          }}
          onSaved={() => {
            void handleRefresh();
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
        subtitle="Select a bill for print / delete"
        actions={
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => navigate('/pos')}
            >
              <ShoppingCart className="h-3.5 w-3.5 mr-1" />
              New Sale
            </Button>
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
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => void handleExportCsv()}
              disabled={exporting || total === 0 || listLoading}
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5 mr-1" />
              )}
              {exporting ? 'Exporting…' : 'Export CSV'}
            </Button>
            {showReturns && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 text-muted-foreground"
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
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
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
                <SelectItem value="week">Last 7 Days</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
              </SelectContent>
            </Select>
          </div>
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
          <p className="text-[10px] uppercase text-muted-foreground">Bill sales</p>
          <p className="text-lg font-bold tabular-nums text-primary">
            {formatMoney(summary.sales)}
          </p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Discount</p>
          <p className="text-lg font-bold tabular-nums">{formatMoney(summary.discount)}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">
            {canViewProfit ? 'Gross Profit' : 'Items (page)'}
          </p>
          <p className="text-lg font-bold tabular-nums text-emerald-600">
            {canViewProfit ? formatMoney(summary.profit) : summary.items}
          </p>
        </div>
      </div>

      {listError && (
        <ListErrorBanner
          message={listError}
          onRetry={() => void loadPage(page, searchTerm, dateRange.from, dateRange.to)}
        />
      )}

      {/* Master-detail */}
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.2fr_1fr]">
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
                  <TableHead className="h-8 text-right text-xs">Net Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageItems.length === 0 && !listLoading ? (
                  <ListEmptyRow
                    colSpan={5}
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
                        <span className="inline-flex items-center gap-1">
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
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(invoice.total)}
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
                {selected.salesman?.trim() && (
                  <div>
                    <p className="text-[10px] uppercase text-muted-foreground">Salesman</p>
                    <p className="font-medium truncate">{selected.salesman.trim()}</p>
                  </div>
                )}
                <div className={selected.salesman?.trim() ? 'text-right' : undefined}>
                  <p className="text-[10px] uppercase text-muted-foreground">Payment</p>
                  <p className="font-medium text-xs truncate">
                    {formatPaymentSplitLabel(selected, formatMoney)}
                  </p>
                </div>
              </div>

              <div className="app-h-scroll min-h-0 flex-1">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 w-8 text-xs">#</TableHead>
                      <TableHead className="h-8 text-xs">Item</TableHead>
                      <TableHead className="h-8 w-14 text-center text-xs">Qty</TableHead>
                      <TableHead className="h-8 w-[5.5rem] text-right text-xs">Rate</TableHead>
                      <TableHead className="h-8 w-[5.5rem] text-right text-xs">Disc%</TableHead>
                      <TableHead className="h-8 w-[5.5rem] text-right text-xs">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selected.items.map((item, idx) => {
                      const lineGross = Number(item.total) || 0;
                      const lineDisc = Math.max(0, Number(item.discount) || 0);
                      const lineNet = Math.max(
                        0,
                        Math.round((lineGross - lineDisc) * 100) / 100
                      );
                      const discPct =
                        Number(item.discountPercent) > 0
                          ? Number(item.discountPercent)
                          : lineGross > 0 && lineDisc > 0.001
                            ? Math.round((lineDisc / lineGross) * 10000) / 100
                            : 0;
                      return (
                        <TableRow key={`${item.productId}-${idx}`} className="text-sm">
                          <TableCell className="py-1 text-xs text-muted-foreground">
                            {idx + 1}
                          </TableCell>
                          <TableCell className="py-1 font-medium">{item.productName}</TableCell>
                          <TableCell className="py-1 text-center tabular-nums">
                            {item.saleUnit && item.unitsPerPack
                              ? formatSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack)
                              : item.quantity}
                          </TableCell>
                          <TableCell className="py-1 text-right tabular-nums whitespace-nowrap">
                            {formatAmount(item.sellingPrice)}
                          </TableCell>
                          <TableCell className="py-1 text-right tabular-nums text-xs whitespace-nowrap">
                            {discPct > 0 ? (
                              <span title={lineDisc > 0 ? `−${formatAmount(lineDisc)}` : undefined}>
                                {discPct.toFixed(2)}%
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="py-1 text-right font-semibold tabular-nums whitespace-nowrap">
                            {formatAmount(lineNet)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="shrink-0 border-t bg-muted/40">
                <Table>
                  <TableBody>
                    <TableRow className="hover:bg-transparent border-0">
                      <TableCell className="w-8 py-2" />
                      <TableCell className="py-2" />
                      <TableCell className="w-14 py-2" />
                      <TableCell className="w-[5.5rem] py-2 text-right tabular-nums whitespace-nowrap font-medium">
                        {formatAmount(selected.subtotal)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'w-[5.5rem] py-2 text-right tabular-nums whitespace-nowrap font-medium',
                          selected.discount > 0 && 'text-destructive'
                        )}
                      >
                        {selected.discount > 0
                          ? `−${formatAmount(selected.discount)}`
                          : formatAmount(0)}
                      </TableCell>
                      <TableCell
                        className="w-[5.5rem] py-2 text-right tabular-nums whitespace-nowrap font-bold text-primary"
                        title={
                          (Number(selected.tax) || 0) > 0
                            ? `Tax ${formatAmount(selected.tax || 0)}`
                            : undefined
                        }
                      >
                        {formatAmount(selected.total)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>

              <div className="shrink-0 border-t bg-muted/30 p-3 space-y-1.5 text-sm">
                {(Number(selected.tax) || 0) > 0 && (
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Tax / VAT</span>
                    <span className="tabular-nums font-medium text-foreground">
                      {formatAmount(selected.tax || 0)}
                    </span>
                  </div>
                )}
                {canViewProfit && (
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Gross Profit</span>
                    <span className="text-emerald-600 font-semibold tabular-nums">
                      {formatAmount(selected.profit)}
                    </span>
                  </div>
                )}
                {selected.notes && (
                  <p className="text-[11px] text-muted-foreground pt-1 border-t">
                    {selected.notes}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5 pt-2">
                  <Button
                    size="sm"
                    className="h-8"
                    onClick={() => handlePrintReceipt(selected)}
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
                  {can('invoices.delete') && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-8"
                      onClick={() => setDeleteDialog(selected)}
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

      <SaleReturnDialog
        open={createDialogOpen}
        onOpenChange={(open) => {
          setCreateDialogOpen(open);
          if (!open) setCreateDialogInvoice(null);
        }}
        initialInvoice={createDialogInvoice}
        onSaved={() => {
          void handleRefresh();
        }}
      />

      <Dialog open={!!deleteDialog} onOpenChange={(open) => !open && setDeleteDialog(null)}>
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
              onClick={() => setDeleteDialog(null)}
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
