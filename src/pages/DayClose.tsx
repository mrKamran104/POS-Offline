import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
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

export default function DayClosePage() {
  const { can, canViewProfit } = usePermissions();
  const { formatMoney, formatDate, timezone, todayKey, enableDayClose, currency, enableCustomers, enablePurchases, enableSuppliers, shopType } = useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [date, setDate] = useState(todayKey());
  const [summary, setSummary] = useState<(DayCloseSummary & { closed?: DayClose | null }) | null>(
    null
  );
  const [history, setHistory] = useState<DayClose[]>([]);
  const [loading, setLoading] = useState(true);
  const [openingCash, setOpeningCash] = useState('0');
  const [closingCash, setClosingCash] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewTitle, setPreviewTitle] = useState('Daily Sheet');
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const [reopenTarget, setReopenTarget] = useState<DayClose | null>(null);

  const load = useCallback(
    async (resetForm = false) => {
      setLoading(true);
      try {
        const [sum, closes] = await Promise.all([
          api.getDayCloseSummary(date, timezone),
          api.getDayCloses(),
        ]);
        setSummary(sum);
        setHistory(closes);
        if (sum?.closed) {
          setOpeningCash(String(sum.closed.openingCash ?? 0));
          setClosingCash(String(sum.closed.closingCash ?? 0));
          setNotes(sum.closed.notes || '');
        } else if (resetForm) {
          // Carry prior day's counted closing into today's opening
          const prev = (closes as DayClose[])
            .filter((c) => c.businessDate < date)
            .sort((a, b) => (a.businessDate < b.businessDate ? 1 : -1))[0];
          const open = prev ? Number(prev.closingCash) || 0 : 0;
          const est = Number(sum?.estimatedCash) || 0;
          setOpeningCash(String(open));
          setClosingCash(String(Math.max(0, open + est)));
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

  useEffect(() => {
    void load(true);
  }, [date, timezone]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const liveDrift =
    isClosed && summary
      ? Math.abs((summary.estimatedCash || 0) - estimatedCash) > 0.02 ||
        Math.abs((summary.salesTotal || 0) - (sheet?.salesTotal || 0)) > 0.02
      : false;

  const openDailySheetPreview = (opts: Parameters<typeof buildDayCloseReportHtml>[0]) => {
    setPreviewTitle(`Daily Sheet ${opts.businessDate}`);
    setPreviewHtml(buildDayCloseReportHtml(opts));
    setPreviewOpen(true);
  };

  const handlePrintDailySheet = () => {
    if (!sheet) return;
    openDailySheetPreview({
      businessDate: date,
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      address: settings?.address,
      phone: settings?.phone,
      email: settings?.email,
      logoUrl,
      currency,
      summary: sheet,
      openingCash: openingNum,
      closingCash: Number.isFinite(closingNum) ? closingNum : null,
      expectedCash,
      cashDifference,
      isClosed,
      notes: notes.trim() || summary?.closed?.notes,
      closedBy: summary?.closed?.closedBy,
      includeProfit: canViewProfit,
      enableCustomers,
      enablePurchases,
      enableSuppliers,
    });
  };

  const handleClose = async (printAfter = true) => {
    if (!can('dayClose.close')) return;
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    try {
      const countedRaw = closingCash.trim();
      const countedNum = countedRaw === '' ? NaN : Number(countedRaw);
      if (countedRaw !== '' && !Number.isFinite(countedNum)) {
        toast({
          title: 'Invalid closing cash',
          description: 'Enter a number, or leave blank to use expected.',
          variant: 'destructive',
        });
        setConfirmClose(false);
        return;
      }
      const openingNumRaw = parseFloat(openingCash) || 0;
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
      await load();
      toast({
        title: 'Day closed',
        description: printAfter
          ? `Business date ${date} · open daily sheet preview`
          : `Business date ${date}`,
      });
      if (printAfter && closed?.summary) {
        const snap = closed.summary as DayCloseSummary;
        const openSnap = Number(closed.openingCash) || 0;
        const closeSnap = Number(closed.closingCash);
        const est = Number(snap.estimatedCash) || 0;
        const expected = openSnap + est;
        const diff = Number.isFinite(closeSnap) ? closeSnap - expected : null;
        openDailySheetPreview({
          businessDate: closed.businessDate || date,
          shopName: settings?.companyName || getEditionShopFallback(shopType),
          address: settings?.address,
          phone: settings?.phone,
          email: settings?.email,
          logoUrl,
          currency,
          summary: snap,
          openingCash: openSnap,
          closingCash: Number.isFinite(closeSnap) ? closeSnap : null,
          expectedCash: expected,
          cashDifference: diff,
          isClosed: true,
          notes: closed.notes,
          closedBy: closed.closedBy,
          includeProfit: canViewProfit,
          enableCustomers,
          enablePurchases,
          enableSuppliers,
        });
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
      await load(true);
    } catch (error: unknown) {
      toast({
        title: 'Reopen failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setReopenTarget(null);
    }
  };

  const syncClosingFromEstimate = () => {
    const open = parseFloat(openingCash) || 0;
    const est = sheet?.estimatedCash || 0;
    setClosingCash(String(Math.max(0, open + est)));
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
        subtitle="End-of-day register · Cash drawer"
        actions={
          <>
            <Input
              type="date"
              value={date}
              max={todayKey()}
              onChange={(e) => pickBusinessDate(e.target.value)}
              className="h-8 w-[10.5rem]"
            />
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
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
          </>
        }
      />

      {loading && !summary ? (
        <div className="relative flex h-40 items-center justify-center">
          <ListLoadingOverlay />
        </div>
      ) : (
        <>
          {liveDrift && (
            <p className="text-xs text-amber-700 dark:text-amber-400 shrink-0 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-1.5">
              Showing closed snapshot. Activity after close is not included — reopen to recount.
            </p>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 shrink-0">
            <Stat
              label="Gross sales"
              value={formatMoney(sheet?.salesTotal || 0)}
              hint={`${sheet?.invoiceCount || 0} bills`}
            />
            <Stat
              label="Discounts"
              value={formatMoney(sheet?.discountsTotal || 0)}
              hint="Bill discounts given (sales already net)"
            />
            <Stat
              label="Returns"
              value={formatMoney(sheet?.returnsTotal || 0)}
              hint={
                (sheet?.returnsCashTotal || 0) > 0
                  ? `${sheet?.returnsCount || 0} · cash out ${formatMoney(sheet?.returnsCashTotal || 0)}`
                  : `${sheet?.returnsCount || 0} returns`
              }
            />
            {enablePurchases && (
              <Stat
                label="Purchases"
                value={formatMoney(sheet?.purchasesTotal || 0)}
                hint={`${sheet?.purchasesCount || 0} stock-in`}
              />
            )}
            {enableCustomers && (
              <Stat
                label="Credit collected"
                value={formatMoney(sheet?.creditCollected || 0)}
                hint={
                  (sheet?.creditCashCollected || 0) > 0 || (sheet?.creditCollected || 0) > 0
                    ? `${sheet?.creditPaymentsCount || 0} · cash ${formatMoney(sheet?.creditCashCollected || 0)}`
                    : `${sheet?.creditPaymentsCount || 0} receipts`
                }
              />
            )}
            {(enableSuppliers || enablePurchases) && (
              <Stat
                label={enableSuppliers ? 'Supplier paid (cash)' : 'Purchase cash paid'}
                value={formatMoney(
                  (enableSuppliers ? sheet?.supplierCashPaid || 0 : 0) +
                    (enablePurchases ? sheet?.purchaseCashPaid || 0 : 0)
                )}
                hint={
                  enableSuppliers
                    ? `${sheet?.supplierPaymentsCount || 0} SPY · bill cash ${formatMoney(sheet?.purchaseCashPaid || 0)}`
                    : `${sheet?.purchasesCount || 0} bills`
                }
              />
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 shrink-0">
            <Stat
              label="Expenses"
              value={formatMoney(sheet?.expensesTotal || 0)}
              hint={`${sheet?.expensesCount || 0} entries`}
              className="border-l-2 border-l-emerald-600"
            />
            <Stat
              label="Cash sales"
              value={formatMoney(sheet?.byPayment?.cash || 0)}
            />
            <Stat
              label="Card / Bank / Wallet"
              value={formatMoney(
                (sheet?.byPayment?.card || 0) +
                  (sheet?.byPayment?.bank || 0) +
                  (sheet?.byPayment?.cheque || 0) +
                  (sheet?.byPayment?.jazzcash || 0) +
                  (sheet?.byPayment?.easypaisa || 0)
              )}
              hint={[
                (sheet?.byPayment?.card || 0) > 0 ? `Card ${formatMoney(sheet!.byPayment.card)}` : null,
                (sheet?.byPayment?.bank || 0) > 0 ? `Bank ${formatMoney(sheet!.byPayment.bank)}` : null,
                (sheet?.byPayment?.cheque || 0) > 0 ? `Cheque ${formatMoney(sheet!.byPayment.cheque)}` : null,
                (sheet?.byPayment?.jazzcash || 0) > 0
                  ? `JazzCash ${formatMoney(sheet!.byPayment.jazzcash)}`
                  : null,
                (sheet?.byPayment?.easypaisa || 0) > 0
                  ? `EasyPaisa ${formatMoney(sheet!.byPayment.easypaisa)}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Non-cash tenders'}
            />
            {enableCustomers && (
              <Stat
                label="Credit sales"
                value={formatMoney(sheet?.byPayment?.credit || 0)}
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
                    · Closed by {summary.closed.closedBy || '—'} ·{' '}
                    {formatDate(summary.closed.closedAt, 'short')}
                  </span>
                )}
              </>
            }
            icon={Banknote}
            bodyClassName="p-3 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3"
          >
              <CashField label="Opening cash" tip="Cash in drawer at start of business day.">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={isClosed ? String(summary?.closed?.openingCash ?? 0) : openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="h-9"
                  disabled={isClosed}
                />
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
                <Input
                  value={formatMoney(estimatedCash)}
                  readOnly
                  className="h-9 bg-muted/40"
                />
              </CashField>
              <CashField label="Expected in drawer" tip="Opening cash plus estimated movement.">
                <Input
                  value={formatMoney(expectedCash)}
                  readOnly
                  className="h-9 bg-muted/40 font-semibold tabular-nums"
                />
              </CashField>
              <CashField
                label="Closing cash (counted)"
                tip="Physical count in drawer. Expected fills opening + estimated movement."
              >
                <div className="flex gap-1">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={isClosed ? String(summary?.closed?.closingCash ?? 0) : closingCash}
                    onChange={(e) => setClosingCash(e.target.value)}
                    className="h-9 min-w-0 flex-1 tabular-nums"
                    disabled={isClosed}
                  />
                  {!isClosed && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 shrink-0 px-2 text-[11px]"
                      onClick={syncClosingFromEstimate}
                      title={`Fill ${formatMoney(expectedCash)}`}
                    >
                      Expected
                    </Button>
                  )}
                </div>
              </CashField>
              <CashField
                label={
                  cashDifference == null
                    ? 'Variance'
                    : cashDifference === 0
                      ? 'Balanced'
                      : cashDifference > 0
                        ? 'Over'
                        : 'Short'
                }
                tip="Counted closing minus expected in drawer."
              >
                <Input
                  readOnly
                  value={
                    cashDifference == null
                      ? '—'
                      : `${cashDifference >= 0 ? '+' : ''}${formatMoney(cashDifference)}`
                  }
                  className={cn(
                    'h-9 font-semibold tabular-nums',
                    cashDifference == null
                      ? 'bg-muted/40'
                      : cashDifference === 0
                        ? 'bg-muted/40'
                        : cashDifference > 0
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : 'bg-destructive/10 text-destructive'
                  )}
                />
              </CashField>
              <CashField label="Close notes" tip="Shortages, handover, or anything unusual for this close." className="col-span-2 md:col-span-3 lg:col-span-6">
                <Input
                  value={isClosed ? summary?.closed?.notes || '' : notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="h-9"
                  placeholder="Shortages, handover…"
                  disabled={isClosed}
                />
              </CashField>
          </SectionPanel>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
            <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
              Close history · {history.length}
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
                    <TableHead className="h-8 w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.length === 0 ? (
                    <ListEmptyRow colSpan={7} message="No days closed yet." />
                  ) : (
                    history.map((row) => {
                      const snap = row.summary as DayCloseSummary;
                      const sales = typeof snap?.salesTotal === 'number' ? snap.salesTotal : 0;
                      const est = typeof snap?.estimatedCash === 'number' ? snap.estimatedCash : 0;
                      const expected = (row.openingCash || 0) + est;
                      const variance = row.closingCash - expected;
                      const varianceLabel =
                        Math.abs(variance) < 0.005
                          ? 'Balanced'
                          : variance > 0
                            ? `Over ${formatMoney(variance)}`
                            : `Short ${formatMoney(Math.abs(variance))}`;
                      return (
                        <TableRow
                          key={row.id}
                          className={cn(
                            'text-sm cursor-pointer',
                            row.businessDate === date && 'bg-primary/10'
                          )}
                          onClick={() => setDate(row.businessDate)}
                        >
                          <TableCell className="py-1.5 font-mono text-xs">{row.businessDate}</TableCell>
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatMoney(sales)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums hidden sm:table-cell">
                            {formatMoney(row.closingCash)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              'py-1.5 text-right text-xs tabular-nums hidden md:table-cell',
                              Math.abs(variance) < 0.005
                                ? 'text-muted-foreground'
                                : variance > 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-destructive'
                            )}
                          >
                            {varianceLabel}
                          </TableCell>
                          <TableCell className="py-1.5 text-xs text-muted-foreground hidden md:table-cell">
                            {row.closedBy || '—'}
                          </TableCell>
                          <TableCell className="py-1.5 text-xs text-muted-foreground">
                            {formatDate(row.closedAt, 'short')}
                          </TableCell>
                          <TableCell className="py-1.5">
                            {can('dayClose.reopen') && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                title="Reopen day"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReopenTarget(row);
                                }}
                              >
                                <Unlock className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </>
      )}

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close business day {date}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Snapshot sales {formatMoney(sheet?.salesTotal || 0)} · estimated cash movement{' '}
                  {formatMoney(estimatedCash)}.
                </p>
                {!Number.isFinite(closingNum) && (
                  <p className="text-amber-700 dark:text-amber-400">
                    Counted closing is empty — close will record expected ({formatMoney(expectedCash)})
                    as balanced.
                  </p>
                )}
                <div className="rounded-md border bg-muted/40 px-3 py-2 text-foreground space-y-1">
                  <div className="flex justify-between gap-2">
                    <span>Opening</span>
                    <span className="tabular-nums font-medium">{formatMoney(openingNum)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Expected in drawer</span>
                    <span className="tabular-nums font-medium">{formatMoney(expectedCash)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Counted closing</span>
                    <span className="tabular-nums font-medium">
                      {Number.isFinite(closingNum) ? formatMoney(closingNum) : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-t pt-1">
                    <span>
                      {cashDifference == null
                        ? 'Variance'
                        : cashDifference === 0
                          ? 'Balanced'
                          : cashDifference > 0
                            ? 'Over'
                            : 'Short'}
                    </span>
                    <span
                      className={cn(
                        'tabular-nums font-semibold',
                        cashDifference == null
                          ? ''
                          : cashDifference === 0
                            ? ''
                            : cashDifference > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-destructive'
                      )}
                    >
                      {cashDifference == null
                        ? '—'
                        : `${cashDifference >= 0 ? '+' : ''}${formatMoney(cashDifference)}`}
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

      <AlertDialog open={!!reopenTarget} onOpenChange={(o) => !o && setReopenTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen {reopenTarget?.businessDate}?</AlertDialogTitle>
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
