import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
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
  CalendarCheck,
  RefreshCw,
  Lock,
  Unlock,
  Banknote,
  Eye,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { buildDayCloseReportHtml } from '@/lib/print';
import { ListEmptyRow, ListLoadingOverlay } from '@/components/list';
import type { DayClose, DayCloseSummary } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { FormFieldTip } from '@/components/FormFieldTip';
import { getEditionShopFallback } from '@/lib/branding';

function CashField({
  label,
  tip,
  trailing,
  className,
  children,
}: {
  label: string;
  tip?: string;
  trailing?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <div className="flex items-center justify-between gap-2 min-h-[16px]">
        <div className="flex items-center gap-1 min-w-0">
          <Label className="text-xs font-semibold">{label}</Label>
          {tip ? <FormFieldTip text={tip} /> : null}
        </div>
        {trailing}
      </div>
      {children}
    </div>
  );
}

function DrawerValue({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'h-9 flex items-center rounded-md border bg-muted/40 px-3 text-sm font-semibold tabular-nums',
        className
      )}
    >
      {children}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn('rounded-md border bg-card px-3 py-2.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">{label}</p>
        {hint ? (
          <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">{hint}</span>
        ) : null}
      </div>
      <p className="text-lg font-bold tabular-nums leading-tight mt-0.5">{value}</p>
    </div>
  );
}

function varianceMeta(diff: number | null, formatAmount: (n: number) => string) {
  if (diff == null) {
    return { title: 'Variance', signed: '—', history: '—', tone: 'neutral' as const };
  }
  if (Math.abs(diff) < 0.005) {
    return { title: 'Balanced', signed: formatAmount(0), history: 'Balanced', tone: 'ok' as const };
  }
  if (diff > 0) {
    return {
      title: 'Over',
      signed: `+${formatAmount(diff)}`,
      history: `Over ${formatAmount(diff)}`,
      tone: 'over' as const,
    };
  }
  return {
    title: 'Short',
    signed: formatAmount(diff),
    history: `Short ${formatAmount(Math.abs(diff))}`,
    tone: 'short' as const,
  };
}

function cashStr(n: number) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toFixed(2) : '0.00';
}

/** Calendar key `2026-08-15` → `15-Aug-2026`. */
function formatDayKey(key: string | undefined) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || '').slice(0, 10));
  if (!m) return key || '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(m[2]) - 1];
  return month ? `${m[3]}-${month}-${m[1]}` : key || '—';
}

const PAGE_SIZE = 100;

export default function DayClosePage() {
  const { can, canViewProfit } = usePermissions();
  const { formatAmount, formatDate, timezone, todayKey, enableDayClose, enableCustomers, enablePurchases, enableSuppliers, shopType } = useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [date, setDate] = useState(todayKey());
  const [summary, setSummary] = useState<
    (DayCloseSummary & { closed?: DayClose | null; previousClosingCash?: number }) | null
  >(null);
  const [history, setHistory] = useState<DayClose[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyReqRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [openingCash, setOpeningCash] = useState('0');
  const [closingCash, setClosingCash] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewTitle, setPreviewTitle] = useState('Day Close');
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const {
    target: reopenTarget,
    open: reopenOpen,
    ask: askReopen,
    close: closeReopenDialog,
    onOpenChange: onReopenOpenChange,
  } = useConfirmTarget<DayClose>();

  const loadSummary = useCallback(
    async (resetForm = false) => {
      setLoading(true);
      try {
        const sum = await api.getDayCloseSummary(date, timezone);
        setSummary(sum);
        if (sum?.closed) {
          setOpeningCash(cashStr(sum.closed.openingCash ?? 0));
          setClosingCash(cashStr(sum.closed.closingCash ?? 0));
          setNotes(sum.closed.notes || '');
        } else if (resetForm) {
          const open = Number(sum?.previousClosingCash) || 0;
          const est = Number(sum?.estimatedCash) || 0;
          setOpeningCash(cashStr(open));
          setClosingCash(cashStr(Math.max(0, open + est)));
          setNotes('');
        }
      } catch (error: unknown) {
        toast({
          title: 'Failed to load day summary',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
      }
    },
    [date, timezone, toast]
  );

  const loadHistory = useCallback(
    async (nextPage: number) => {
      const reqId = ++historyReqRef.current;
      setHistoryLoading(true);
      try {
        const result = await api.getDayClosesPage({
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== historyReqRef.current) return;
        const total = Number(result.total) || 0;
        const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
        if (nextPage > maxPage) {
          setHistoryPage(maxPage);
          return;
        }
        setHistory((result.items || []) as DayClose[]);
        setHistoryTotal(total);
      } catch (error: unknown) {
        if (reqId !== historyReqRef.current) return;
        toast({
          title: 'Failed to load close history',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
        setHistory([]);
        setHistoryTotal(0);
      } finally {
        if (reqId === historyReqRef.current) setHistoryLoading(false);
      }
    },
    [toast]
  );

  const load = useCallback(
    async (resetForm = false) => {
      await Promise.all([loadSummary(resetForm), loadHistory(historyPage)]);
    },
    [loadSummary, loadHistory, historyPage]
  );

  useEffect(() => {
    void loadSummary(true);
  }, [date, timezone]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void loadHistory(historyPage);
  }, [historyPage]); // eslint-disable-line react-hooks/exhaustive-deps

  const historyPages = Math.max(1, Math.ceil(historyTotal / PAGE_SIZE) || 1);

  const isClosed = !!summary?.closed;
  /** Frozen sheet when closed — do not mix with live post-close activity. */
  const sheet: DayCloseSummary | null = isClosed
    ? ((summary?.closed?.summary as DayCloseSummary) || summary)
    : summary;
  const openingNum = isClosed
    ? summary?.closed?.openingCash ?? 0
    : parseFloat(openingCash) || 0;
  const closingNum = isClosed
    ? summary?.closed?.closingCash ?? 0
    : closingCash === ''
      ? NaN
      : parseFloat(closingCash) || 0;
  const estimatedCash = sheet?.estimatedCash || 0;
  const expectedCash = openingNum + estimatedCash;
  const cashDifference = Number.isFinite(closingNum) ? closingNum - expectedCash : null;
  const variance = varianceMeta(cashDifference, formatAmount);
  const liveDrift =
    isClosed && summary
      ? Math.abs((summary.estimatedCash || 0) - estimatedCash) > 0.02 ||
        Math.abs((summary.salesTotal || 0) - (sheet?.salesTotal || 0)) > 0.02
      : false;
  const nonCashTenders =
    (sheet?.byPayment?.card || 0) +
    (sheet?.byPayment?.bank || 0) +
    (sheet?.byPayment?.cheque || 0) +
    (sheet?.byPayment?.jazzcash || 0) +
    (sheet?.byPayment?.easypaisa || 0);
  const nonCashHint =
    [
      (sheet?.byPayment?.card || 0) > 0 ? `Card ${formatAmount(sheet!.byPayment.card)}` : null,
      (sheet?.byPayment?.bank || 0) > 0 ? `Bank ${formatAmount(sheet!.byPayment.bank)}` : null,
      (sheet?.byPayment?.cheque || 0) > 0 ? `Cheque ${formatAmount(sheet!.byPayment.cheque)}` : null,
      (sheet?.byPayment?.jazzcash || 0) > 0 ? `JazzCash ${formatAmount(sheet!.byPayment.jazzcash)}` : null,
      (sheet?.byPayment?.easypaisa || 0) > 0
        ? `EasyPaisa ${formatAmount(sheet!.byPayment.easypaisa)}`
        : null,
      (sheet?.mixedCount || 0) > 0 ? `${sheet!.mixedCount} mixed` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'Non-cash tenders';

  const openDailySheetPreview = (opts: Parameters<typeof buildDayCloseReportHtml>[0]) => {
    setPreviewTitle(`Day Close ${formatDayKey(opts.businessDate)}`);
    setPreviewHtml(buildDayCloseReportHtml(opts));
    setPreviewOpen(true);
  };

  const previewOpts = (
    sheetData: DayCloseSummary,
    extra: {
      businessDate: string;
      openingCash: number;
      closingCash: number | null;
      expectedCash: number;
      cashDifference: number | null;
      isClosed: boolean;
      notes?: string;
      closedBy?: string;
    }
  ): Parameters<typeof buildDayCloseReportHtml>[0] => ({
    shopName: settings?.companyName || getEditionShopFallback(shopType),
    address: settings?.address,
    phone: settings?.phone,
    email: settings?.email,
    logoUrl,
    summary: sheetData,
    includeProfit: canViewProfit,
    enableCustomers,
    enablePurchases,
    enableSuppliers,
    ...extra,
  });

  const handlePrintDailySheet = () => {
    if (!sheet) return;
    openDailySheetPreview(
      previewOpts(sheet, {
        businessDate: date,
        openingCash: openingNum,
        closingCash: Number.isFinite(closingNum) ? closingNum : null,
        expectedCash,
        cashDifference,
        isClosed,
        notes: notes.trim() || summary?.closed?.notes,
        closedBy: summary?.closed?.closedBy,
      })
    );
  };

  const previewHistoryRow = (row: DayClose) => {
    const snap = row.summary as DayCloseSummary;
    if (!snap) return;
    const openSnap = Number(row.openingCash) || 0;
    const closeSnap = Number(row.closingCash);
    const est = Number(snap.estimatedCash) || 0;
    const expected = openSnap + est;
    openDailySheetPreview(
      previewOpts(snap, {
        businessDate: row.businessDate,
        openingCash: openSnap,
        closingCash: Number.isFinite(closeSnap) ? closeSnap : null,
        expectedCash: expected,
        cashDifference: Number.isFinite(closeSnap) ? closeSnap - expected : null,
        isClosed: true,
        notes: row.notes,
        closedBy: row.closedBy,
      })
    );
  };

  const handleClose = async (printAfter = true) => {
    if (!can('dayClose.close')) return;
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    try {
      const countedRaw = closingCash.trim();
      const countedNum = countedRaw === '' ? NaN : Math.round(Number(countedRaw) * 100) / 100;
      if (countedRaw !== '' && !Number.isFinite(countedNum)) {
        toast({
          title: 'Invalid closing cash',
          description: 'Enter a number, or leave blank to use expected.',
          variant: 'destructive',
        });
        setConfirmClose(false);
        return;
      }
      const openingNumRaw = Math.round((parseFloat(openingCash) || 0) * 100) / 100;
      if (openingNumRaw < 0 || (countedRaw !== '' && countedNum < 0)) {
        toast({
          title: 'Cash cannot be negative',
          description: 'Enter opening/closing cash as 0 or a positive amount.',
          variant: 'destructive',
        });
        setConfirmClose(false);
        return;
      }
      const closed = (await api.createDayClose({
        businessDate: date,
        timeZone: timezone,
        openingCash: openingNumRaw,
        closingCash: countedRaw === '' ? undefined : countedNum,
        notes: notes.trim() || undefined,
      })) as DayClose;
      setNotes('');
      setHistoryPage(0);
      await Promise.all([loadSummary(), loadHistory(0)]);
      toast({
        title: 'Day closed',
        description: printAfter
          ? `Business date ${formatDayKey(date)} · open daily sheet preview`
          : `Business date ${formatDayKey(date)}`,
      });
      if (printAfter && closed?.summary) {
        const snap = closed.summary as DayCloseSummary;
        const openSnap = Number(closed.openingCash) || 0;
        const closeSnap = Number(closed.closingCash);
        const est = Number(snap.estimatedCash) || 0;
        const expected = openSnap + est;
        const diff = Number.isFinite(closeSnap) ? closeSnap - expected : null;
        openDailySheetPreview(
          previewOpts(snap, {
            businessDate: closed.businessDate || date,
            openingCash: openSnap,
            closingCash: Number.isFinite(closeSnap) ? closeSnap : null,
            expectedCash: expected,
            cashDifference: diff,
            isClosed: true,
            notes: closed.notes,
            closedBy: closed.closedBy,
          })
        );
      }
    } catch (error: unknown) {
      toast({
        title: 'Close failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      closingRef.current = false;
      setClosing(false);
      setConfirmClose(false);
    }
  };

  const handleReopen = async () => {
    if (!reopenTarget || !can('dayClose.reopen')) return;
    try {
      await api.reopenDayClose(reopenTarget.id);
      toast({ title: 'Day reopened' });
      await Promise.all([loadSummary(true), loadHistory(historyPage)]);
    } catch (error: unknown) {
      toast({
        title: 'Reopen failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      closeReopenDialog();
    }
  };

  const syncClosingFromEstimate = () => {
    const open = parseFloat(openingCash) || 0;
    const est = sheet?.estimatedCash || 0;
    setClosingCash(cashStr(Math.max(0, open + est)));
  };

  const pickBusinessDate = (next: string) => {
    const today = todayKey();
    // Never let the date picker land on a future shop calendar day — closing one
    // would silently lock cashiers out of POS once that date arrives.
    setDate(next && next > today ? today : next);
    setClosingCash('');
  };

  if (!enableDayClose) {
    return <Navigate to="/pos" replace />;
  }

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Day Close"
        icon={CalendarCheck}
        subtitle={isClosed ? 'Closed snapshot · Cash drawer' : 'End-of-day register · Cash drawer'}
        actions={
          <>
            <Input
              type="date"
              value={date}
              max={todayKey()}
              onChange={(e) => pickBusinessDate(e.target.value)}
              className="h-8 w-[10.5rem]"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={loading || historyLoading}
              onClick={() => void load()}
            >
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1', (loading || historyLoading) && 'animate-spin')} />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={!sheet}
              onClick={handlePrintDailySheet}
            >
              <Eye className="h-3.5 w-3.5 mr-1" />
              Preview
            </Button>
            {can('dayClose.close') && !isClosed && (
              <Button
                type="button"
                size="sm"
                className="h-8 font-bold"
                disabled={loading}
                onClick={() => setConfirmClose(true)}
              >
                <Lock className="h-3.5 w-3.5 mr-1" />
                Close & Preview
              </Button>
            )}
            {isClosed && (
              <Badge className="h-8 px-3" variant="secondary">
                <CalendarCheck className="h-3.5 w-3.5 mr-1" />
                Closed
              </Badge>
            )}
            {isClosed && can('dayClose.reopen') && summary?.closed && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => askReopen(summary.closed as DayClose)}
              >
                <Unlock className="h-3.5 w-3.5 mr-1" />
                Reopen
              </Button>
            )}
          </>
        }
      />

      {loading && !summary ? (
        <div className="relative flex h-40 items-center justify-center">
          <ListLoadingOverlay />
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col gap-2">
          {loading && <ListLoadingOverlay />}
          {liveDrift && (
            <p className="text-xs text-amber-700 dark:text-amber-400 shrink-0 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-1.5">
              Showing closed snapshot. Activity after close is not included — reopen to recount.
            </p>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 shrink-0">
            <Stat
              label="Gross sales"
              value={formatAmount(sheet?.salesTotal || 0)}
              hint={`${sheet?.invoiceCount || 0} bills`}
            />
            <Stat
              label="Returns"
              value={formatAmount(sheet?.returnsTotal || 0)}
              hint={
                (sheet?.returnsCashTotal || 0) > 0
                  ? `${sheet?.returnsCount || 0} · cash out ${formatAmount(sheet?.returnsCashTotal || 0)}`
                  : `${sheet?.returnsCount || 0} returns`
              }
            />
            <Stat label="Cash sales" value={formatAmount(sheet?.byPayment?.cash || 0)} />
            <Stat
              label="Expenses"
              value={formatAmount(sheet?.expensesTotal || 0)}
              hint={`${sheet?.expensesCount || 0} entries`}
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 shrink-0">
            <Stat
              label="Discounts"
              value={formatAmount(sheet?.discountsTotal || 0)}
              hint="Bill discounts given (sales already net)"
            />
            <Stat
              label="Card / Bank / Wallet"
              value={formatAmount(nonCashTenders)}
              hint={nonCashHint}
            />
            {enableCustomers && (
              <Stat
                label="Credit sales"
                value={formatAmount(sheet?.byPayment?.credit || 0)}
              />
            )}
            {enablePurchases && (
              <Stat
                label="Purchases"
                value={formatAmount(sheet?.purchasesTotal || 0)}
                hint={`${sheet?.purchasesCount || 0} stock-in`}
              />
            )}
            {enableCustomers && (
              <Stat
                label="Credit collected"
                value={formatAmount(sheet?.creditCollected || 0)}
                hint={
                  (sheet?.creditCashCollected || 0) > 0 || (sheet?.creditCollected || 0) > 0
                    ? `${sheet?.creditPaymentsCount || 0} · cash ${formatAmount(sheet?.creditCashCollected || 0)}`
                    : `${sheet?.creditPaymentsCount || 0} receipts`
                }
              />
            )}
            {(enableSuppliers || enablePurchases) && (
              <Stat
                label={enableSuppliers ? 'Supplier paid (cash)' : 'Purchase cash paid'}
                value={formatAmount(
                  (enableSuppliers ? sheet?.supplierCashPaid || 0 : 0) +
                    (enablePurchases ? sheet?.purchaseCashPaid || 0 : 0)
                )}
                hint={
                  enableSuppliers
                    ? `${sheet?.supplierPaymentsCount || 0} SPY · bill cash ${formatAmount(sheet?.purchaseCashPaid || 0)}`
                    : `${sheet?.purchasesCount || 0} bills`
                }
              />
            )}
          </div>

          <SectionPanel
            tone="money"
            title={
              <>
                Cash drawer
                {isClosed && summary?.closed && (
                  <span className="normal-case font-normal text-muted-foreground">
                    · Snapshot · {summary.closed.closedBy || '—'} ·{' '}
                    {formatDate(summary.closed.closedAt, 'datetime')}
                  </span>
                )}
              </>
            }
            icon={Banknote}
            bodyClassName="p-3 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3"
          >
              <CashField label="Opening cash" tip="Cash in drawer at start of business day.">
                {isClosed ? (
                  <DrawerValue>{formatAmount(summary?.closed?.openingCash ?? 0)}</DrawerValue>
                ) : (
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={openingCash}
                    onChange={(e) => setOpeningCash(e.target.value)}
                    className="h-9 tabular-nums"
                  />
                )}
              </CashField>
              <CashField
                label="Est. cash movement"
                tip={`${[
                  'Cash sales',
                  enableCustomers ? '+ cash credit collect' : null,
                  '− cash-portion returns − cash expenses',
                  enableSuppliers || enablePurchases ? '− supplier/purchase cash' : null,
                ]
                  .filter(Boolean)
                  .join(' ')}.`}
              >
                <DrawerValue>{formatAmount(estimatedCash)}</DrawerValue>
              </CashField>
              <CashField label="Expected in drawer" tip="Opening cash plus estimated movement.">
                <DrawerValue>{formatAmount(expectedCash)}</DrawerValue>
              </CashField>
              <CashField
                label="Closing cash (counted)"
                tip="Physical count in drawer. Expected fills opening + estimated movement."
              >
                {isClosed ? (
                  <DrawerValue>{formatAmount(summary?.closed?.closingCash ?? 0)}</DrawerValue>
                ) : (
                  <div className="flex gap-1">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={closingCash}
                      onChange={(e) => setClosingCash(e.target.value)}
                      className="h-9 min-w-0 flex-1 tabular-nums"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 shrink-0 px-2 text-[11px]"
                      onClick={syncClosingFromEstimate}
                      title={`Fill ${formatAmount(expectedCash)}`}
                    >
                      Expected
                    </Button>
                  </div>
                )}
              </CashField>
              <CashField
                label={variance.title}
                tip="Counted closing minus expected in drawer."
              >
                <DrawerValue
                  className={cn(
                    variance.tone === 'over' && 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
                    variance.tone === 'short' && 'bg-destructive/10 text-destructive'
                  )}
                >
                  {variance.signed}
                </DrawerValue>
              </CashField>
              {isClosed ? (
                <div className="col-span-2 md:col-span-3 lg:col-span-6 text-xs text-muted-foreground">
                  {summary?.closed?.notes ? (
                    <p>
                      <span className="font-semibold text-foreground">Notes · </span>
                      {summary.closed.notes}
                    </p>
                  ) : (
                    <p>No close notes</p>
                  )}
                </div>
              ) : (
                <CashField
                  label="Close notes"
                  tip="Shortages, handover, or anything unusual for this close."
                  className="col-span-2 md:col-span-3 lg:col-span-6"
                >
                  <Input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="h-9"
                    placeholder="Shortages, handover…"
                  />
                </CashField>
              )}
          </SectionPanel>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card relative">
            {historyLoading && <ListLoadingOverlay />}
            <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Close history
              </span>
              <span className="text-xs text-muted-foreground">
                {historyTotal === 0 ? (
                  '0'
                ) : (
                  <>
                    {historyPage * PAGE_SIZE + 1}–{Math.min((historyPage + 1) * PAGE_SIZE, historyTotal)} of{' '}
                    <b className="text-foreground">{historyTotal}</b>
                  </>
                )}
              </span>
            </div>
            <div className="app-h-scroll min-h-0 flex-1">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Date</TableHead>
                    <TableHead className="h-8 text-right text-xs">Sales</TableHead>
                    <TableHead className="h-8 text-right text-xs hidden sm:table-cell">Cash close</TableHead>
                    <TableHead className="h-8 text-right text-xs hidden md:table-cell">Variance</TableHead>
                    <TableHead className="h-8 text-xs hidden md:table-cell">By</TableHead>
                    <TableHead className="h-8 text-xs">Closed at</TableHead>
                    <TableHead className="h-8 w-[4.75rem]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.length === 0 && !historyLoading ? (
                    <ListEmptyRow colSpan={7} message="No days closed yet." />
                  ) : (
                    history.map((row) => {
                      const snap = row.summary as DayCloseSummary;
                      const sales = typeof snap?.salesTotal === 'number' ? snap.salesTotal : 0;
                      const bills = typeof snap?.invoiceCount === 'number' ? snap.invoiceCount : 0;
                      const est = typeof snap?.estimatedCash === 'number' ? snap.estimatedCash : 0;
                      const expected = (row.openingCash || 0) + est;
                      const rowVar = varianceMeta(
                        Number.isFinite(row.closingCash) ? row.closingCash - expected : null,
                        formatAmount
                      );
                      return (
                        <TableRow
                          key={row.id}
                          className={cn(
                            'text-sm',
                            row.businessDate === date && 'bg-primary/10'
                          )}
                          title={row.notes ? `Notes: ${row.notes}` : undefined}
                        >
                          <TableCell className="py-1.5">
                            <div className="font-mono text-xs">{formatDayKey(row.businessDate)}</div>
                            <div className="text-[10px] text-muted-foreground">
                              {bills} bills{row.notes ? ' · note' : ''}
                            </div>
                          </TableCell>
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatAmount(sales)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums hidden sm:table-cell">
                            {formatAmount(row.closingCash)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              'py-1.5 text-right text-xs tabular-nums hidden md:table-cell',
                              rowVar.tone === 'ok' || rowVar.tone === 'neutral'
                                ? 'text-muted-foreground'
                                : rowVar.tone === 'over'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-destructive'
                            )}
                          >
                            {rowVar.history}
                          </TableCell>
                          <TableCell className="py-1.5 text-xs text-muted-foreground hidden md:table-cell">
                            {row.closedBy || '—'}
                          </TableCell>
                          <TableCell className="py-1.5 text-xs text-muted-foreground">
                            {formatDate(row.closedAt, 'datetime')}
                          </TableCell>
                          <TableCell className="py-1.5">
                            <div className="flex items-center justify-end gap-0.5">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                title="Preview daily sheet"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  previewHistoryRow(row);
                                }}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </Button>
                              {can('dayClose.reopen') && (
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  title="Reopen day"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    askReopen(row);
                                  }}
                                >
                                  <Unlock className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            {historyTotal > 0 && (
              <div className="shrink-0 flex items-center justify-between gap-2 border-t bg-muted/40 px-2 py-1">
                <span className="text-xs text-muted-foreground">
                  Page {historyPage + 1} of {historyPages}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7"
                    disabled={historyLoading || historyPage <= 0}
                    onClick={() => setHistoryPage((p) => Math.max(0, p - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Prev
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7"
                    disabled={historyLoading || historyPage >= historyPages - 1}
                    onClick={() => setHistoryPage((p) => p + 1)}
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close business day {formatDayKey(date)}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Snapshot sales {formatAmount(sheet?.salesTotal || 0)} · estimated cash movement{' '}
                  {formatAmount(estimatedCash)}.
                </p>
                {!Number.isFinite(closingNum) && (
                  <p className="text-amber-700 dark:text-amber-400">
                    Counted closing is empty — close will record expected ({formatAmount(expectedCash)})
                    as balanced.
                  </p>
                )}
                <div className="rounded-md border bg-muted/40 px-3 py-2 text-foreground space-y-1">
                  <div className="flex justify-between gap-2">
                    <span>Opening</span>
                    <span className="tabular-nums font-medium">{formatAmount(openingNum)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Expected in drawer</span>
                    <span className="tabular-nums font-medium">{formatAmount(expectedCash)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Counted closing</span>
                    <span className="tabular-nums font-medium">
                      {Number.isFinite(closingNum) ? formatAmount(closingNum) : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-t pt-1">
                    <span>{variance.title}</span>
                    <span
                      className={cn(
                        'tabular-nums font-semibold',
                        variance.tone === 'over' && 'text-emerald-700 dark:text-emerald-400',
                        variance.tone === 'short' && 'text-destructive'
                      )}
                    >
                      {variance.signed}
                    </span>
                  </div>
                </div>
                <p>
                  Choose Close &amp; Preview to review the daily sheet, or Close only to skip. You can
                  reopen later if permitted.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="sm:space-x-2">
            <AlertDialogCancel disabled={closing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={closing}
              className="border border-input bg-background text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/30"
              onClick={() => void handleClose(false)}
            >
              {closing ? 'Closing…' : 'Close only'}
            </AlertDialogAction>
            <AlertDialogAction onClick={() => void handleClose(true)} disabled={closing}>
              {closing ? 'Closing…' : 'Close & Preview'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={reopenOpen} onOpenChange={onReopenOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen {formatDayKey(reopenTarget?.businessDate)}?</AlertDialogTitle>
            <AlertDialogDescription>
              Removes the close record so the day can be closed again after corrections.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleReopen()}>Reopen</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={previewTitle}
        html={previewHtml}
      />
    </PageShell>
  );
}
