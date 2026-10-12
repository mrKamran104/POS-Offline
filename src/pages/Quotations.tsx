import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Search,
  Trash2,
  FileText,
  ArrowRightLeft,
  Eye,
  Ban,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShoppingCart,
  Pencil,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { ListEmptyRow, ListErrorBanner, ListLoadingOverlay } from '@/components/list';
import { BillDetailLines } from '@/components/sales/BillDetailLines';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { mergePrintTemplate } from '@/lib/print/types';
import { renderA4QuotationHtml } from '@/lib/print';
import type { Quotation } from '@/types/pos';
import { cn } from '@/lib/utils';
import { stripSaleNoteMeta } from '@/lib/paymentSplit';

type DateRange = 'today' | 'yesterday' | 'week' | 'month' | 'custom';
type QuoteStatusFilter = 'all' | 'open' | 'converted' | 'cancelled';

const PAGE_SIZE = 100;

export default function Quotations() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = usePermissions();
  const {
    formatAmount,
    formatDate,
    timezone,
    todayKey,
    subDaysFromKey,
    nowParts,
  } = useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<QuoteStatusFilter>('open');
  const [datePreset, setDatePreset] = useState<DateRange>('month');
  const [fromDate, setFromDate] = useState(() => subDaysFromKey(todayKey(), 30));
  const [toDate, setToDate] = useState(() => todayKey());
  const [page, setPage] = useState(0);
  const [list, setList] = useState<Quotation[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({
    openCount: 0,
    openValue: 0,
    convertedCount: 0,
    convertedValue: 0,
  });
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));
  const [selectedQuote, setSelectedQuote] = useState<Quotation | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const {
    target: deleteTarget,
    open: deleteOpen,
    ask: askDelete,
    close: closeDeleteDialog,
    onOpenChange: onDeleteOpenChange,
  } = useConfirmTarget<Quotation>();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewTitle, setPreviewTitle] = useState('Quotation');
  const requestIdRef = useRef(0);

  const taxTpl = mergePrintTemplate(settings?.templateConfig);
  const taxLabel = taxTpl.taxLabel || 'VAT';

  const dateRange = useMemo(() => {
    const today = todayKey();
    const pad = (n: number) => String(n).padStart(2, '0');
    if (datePreset === 'today') return { from: today, to: today };
    if (datePreset === 'yesterday') {
      const day = subDaysFromKey(today, 1);
      return { from: day, to: day };
    }
    if (datePreset === 'week') return { from: subDaysFromKey(today, 6), to: today };
    if (datePreset === 'custom') return { from: fromDate, to: toDate };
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
      status?: QuoteStatusFilter
    ) => {
      const reqId = ++requestIdRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const result = await api.getQuotationsPage({
          q: q.trim() || undefined,
          from,
          to,
          tz,
          status,
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== requestIdRef.current) return;
        const items = (result.items || []) as Quotation[];
        setList(items);
        setTotal(Number(result.total) || 0);
        const s = result.summary;
        setSummary({
          openCount: Number(s?.openCount) || 0,
          openValue: Number(s?.openValue) || 0,
          convertedCount: Number(s?.convertedCount) || 0,
          convertedValue: Number(s?.convertedValue) || 0,
        });
      } catch (error: unknown) {
        if (reqId !== requestIdRef.current) return;
        setListError(getErrorMessage(error, 'Failed to load quotations'));
        setList([]);
        setTotal(0);
        setSummary({ openCount: 0, openValue: 0, convertedCount: 0, convertedValue: 0 });
      } finally {
        if (reqId === requestIdRef.current) setListLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const delay = searchTerm.trim() ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone, statusFilter);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [page, searchTerm, dateRange.from, dateRange.to, timezone, statusFilter, loadPage]);

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (selectedId) next.set('id', selectedId);
    else next.delete('id');
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [selectedId, searchParams, setSearchParams]);

  const selected =
    selectedQuote || (selectedId ? list.find((q) => q.id === selectedId) || null : null);

  useEffect(() => {
    if (!selectedId) {
      setSelectedQuote(null);
      return;
    }
    const onPage = list.find((q) => q.id === selectedId);
    if (onPage) {
      setSelectedQuote(onPage);
      return;
    }
    let cancelled = false;
    void api
      .getQuotation(selectedId)
      .then((raw) => {
        if (cancelled) return;
        const q = raw as Quotation;
        if (q?.id) setSelectedQuote(q);
      })
      .catch(() => {
        if (!cancelled) setSelectedQuote(null);
      });
    return () => {
      cancelled = true;
    };
  }, [list, selectedId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone, statusFilter);
      toast({ title: 'Quotations refreshed' });
    } finally {
      setRefreshing(false);
    }
  };

  const openInPos = (q: Quotation, sell = false) => {
    if (q.status !== 'open') {
      toast({
        title: sell ? 'Only open quotes can be converted' : 'Only open quotes can be edited',
        variant: 'destructive',
      });
      return;
    }
    navigate(
      sell
        ? `/pos?quote=${encodeURIComponent(q.id)}&sell=1`
        : `/pos?quote=${encodeURIComponent(q.id)}`
    );
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('quotations.delete')) return;
    try {
      await api.deleteQuotation(deleteTarget.id);
      toast({ title: 'Quotation deleted' });
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
        setSelectedQuote(null);
      }
      await loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone, statusFilter);
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      closeDeleteDialog();
    }
  };

  const handleCancel = async (q: Quotation) => {
    if (!can('quotations.edit')) return;
    try {
      await api.updateQuotation(q.id, { status: 'cancelled' });
      toast({ title: 'Quote cancelled' });
      await loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone, statusFilter);
    } catch (error: unknown) {
      toast({
        title: 'Cancel failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
  };

  const printQuote = (q: Quotation) => {
    if (!settings) {
      toast({
        title: 'Preview failed',
        description: 'Shop print settings not loaded yet.',
        variant: 'destructive',
      });
      return;
    }
    setPreviewTitle(`Quotation ${q.quotationNumber}`);
    setPreviewOpen(true);
    setPreviewLoading(false);
    setPreviewHtml(renderA4QuotationHtml(q, settings, logoUrl));
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Quotations"
        icon={FileText}
        subtitle="Open quotes · Convert or update from POS"
        actions={
          <>
            {can('quotations.create') && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => navigate('/pos')}
              >
                <ShoppingCart className="h-3.5 w-3.5 mr-1" />
                New Quote
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
            >
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1', refreshing && 'animate-spin')} />
              Refresh
            </Button>
          </>
        }
      />

      <div className="shrink-0 rounded-md border bg-card p-2.5">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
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
                placeholder="Quote # / customer / notes…"
                className="h-9 pl-8"
              />
            </div>
          </div>
          <div className="col-span-2 space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
              Status
            </Label>
            <div className="flex h-9 items-center gap-1">
              {(
                [
                  ['open', 'Open'],
                  ['converted', 'Converted'],
                  ['cancelled', 'Cancelled'],
                  ['all', 'All'],
                ] as const
              ).map(([id, label]) => (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={statusFilter === id ? 'default' : 'outline'}
                  className="h-8 px-2.5 text-xs"
                  onClick={() => {
                    setStatusFilter(id);
                    setPage(0);
                  }}
                >
                  {label}
                </Button>
              ))}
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

      <div className="shrink-0 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Open</p>
          <p className="text-lg font-bold tabular-nums text-emerald-600">{summary.openCount}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Open value</p>
          <p className="text-lg font-bold tabular-nums text-primary">
            {formatAmount(summary.openValue)}
          </p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Converted</p>
          <p className="text-lg font-bold tabular-nums">{summary.convertedCount}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Converted value</p>
          <p className="text-lg font-bold tabular-nums">{formatAmount(summary.convertedValue)}</p>
        </div>
      </div>

      {listError && (
        <ListErrorBanner
          message={listError}
          onRetry={() => void loadPage(page, searchTerm, dateRange.from, dateRange.to, timezone, statusFilter)}
        />
      )}

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.4fr_1fr]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card relative">
          {listLoading && <ListLoadingOverlay />}
          <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Quote List
            </span>
            <span className="text-[11px] text-muted-foreground">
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
                  <TableHead className="h-8 text-xs">Quote #</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                  <TableHead className="h-8 text-xs">Customer</TableHead>
                  <TableHead className="h-8 text-center text-xs hidden md:table-cell">Items</TableHead>
                  <TableHead className="h-8 text-xs">Status</TableHead>
                  <TableHead className="h-8 text-right text-xs">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.length === 0 && !listLoading ? (
                  <ListEmptyRow
                    colSpan={6}
                    message={
                      listError
                        ? 'Could not load quotations.'
                        : statusFilter === 'open'
                          ? 'No open quotations. Save from POS with F4.'
                          : 'No quotations in this period.'
                    }
                  />
                ) : (
                  list.map((q) => (
                    <TableRow
                      key={q.id}
                      onClick={() => {
                        setSelectedId(q.id);
                        setSelectedQuote(q);
                      }}
                      className={cn(
                        'cursor-pointer text-sm',
                        q.status === 'converted' && 'text-muted-foreground',
                        q.status === 'cancelled' && 'opacity-70',
                        q.status === 'open' && 'font-medium',
                        selectedId === q.id && 'bg-primary/10 hover:bg-primary/15'
                      )}
                    >
                      <TableCell className="py-1.5 font-mono text-xs font-semibold">
                        {q.quotationNumber}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                        {formatDate(q.createdAt, 'datetime')}
                      </TableCell>
                      <TableCell className="py-1.5">{q.customerName}</TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums text-xs hidden md:table-cell">
                        {q.items?.length || 0}
                      </TableCell>
                      <TableCell className="py-1.5">
                        <Badge
                          variant={
                            q.status === 'converted'
                              ? 'secondary'
                              : q.status === 'cancelled'
                                ? 'outline'
                                : 'default'
                          }
                          className="h-5 text-[10px] capitalize"
                        >
                          {q.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatAmount(q.total)}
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

        <div className="flex min-h-0 min-w-0 flex-col rounded-md border bg-card overflow-hidden">
          <div className="border-b bg-muted/50 px-3 py-1.5 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Bill Detail
            </span>
            {selected && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {selected.quotationNumber}
              </Badge>
            )}
          </div>

          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-muted-foreground">
              <Eye className="h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">Select a quotation</p>
              <p className="text-xs text-center">Click a row to view bill detail.</p>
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
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Status</p>
                  <p className="font-medium capitalize">{selected.status}</p>
                </div>
              </div>

              <BillDetailLines
                items={selected.items}
                subtotal={selected.subtotal}
                discount={selected.discount}
                tax={selected.tax}
                taxLabel={taxLabel}
                total={selected.total}
                remarks={stripSaleNoteMeta(selected.notes)}
                formatAmount={formatAmount}
              />

              <div className="shrink-0 border-t bg-muted/30 p-3 space-y-1.5 text-sm">
                <div className="flex flex-wrap gap-1.5">
                  {selected.status === 'open' && can('quotations.convert') && (
                    <Button
                      size="sm"
                      className="h-8"
                      onClick={() => openInPos(selected, true)}
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5 mr-1" />
                      Convert
                    </Button>
                  )}
                  {selected.status === 'open' && can('quotations.edit') && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-8"
                      onClick={() => openInPos(selected)}
                    >
                      <Pencil className="h-3.5 w-3.5 mr-1" />
                      Update
                    </Button>
                  )}
                  {selected.status === 'converted' && selected.convertedInvoiceId && (
                    <Button
                      type="button"
                      size="sm"
                      className="h-8"
                      onClick={() => navigate(`/sales?id=${selected.convertedInvoiceId}`)}
                    >
                      Open invoice
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={selected.status === 'open' ? 'outline' : 'secondary'}
                    className="h-8"
                    onClick={() => printQuote(selected)}
                  >
                    <Eye className="h-3.5 w-3.5 mr-1" />
                    Preview
                  </Button>
                  {selected.status === 'open' && can('quotations.edit') && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => void handleCancel(selected)}
                    >
                      <Ban className="h-3.5 w-3.5 mr-1" />
                      Cancel
                    </Button>
                  )}
                  {selected.status !== 'converted' && can('quotations.delete') && (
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
        loading={previewLoading}
      />

      <AlertDialog open={deleteOpen} onOpenChange={onDeleteOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete quotation?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.quotationNumber}</strong>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDelete()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
