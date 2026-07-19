import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
  Printer,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { printDayCloseReport } from '@/lib/print';
import { ListEmptyRow, ListLoadingOverlay } from '@/components/list';
import type { DayClose, DayCloseSummary } from '@/types/pos';
import { cn } from '@/lib/utils';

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
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">{label}</p>
      <p className="text-lg font-bold tabular-nums leading-tight mt-0.5">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

export default function DayClosePage() {
  const { can, canViewProfit } = usePermissions();
  const { formatMoney, formatDate, timezone, todayKey, enableDayClose, currency } = useShopLocale();
  const { settings } = usePrintAssets();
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
  const [closing, setClosing] = useState(false);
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
          setOpeningCash('0');
          setClosingCash(String(Math.max(0, sum?.estimatedCash || 0)));
          setNotes('');
        }
      } catch (error: unknown) {
        toast({
          title: 'Failed to load day summary',
          description: error instanceof Error ? error.message : 'Unknown error',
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
  const openingNum = isClosed
    ? summary?.closed?.openingCash ?? 0
    : parseFloat(openingCash) || 0;
  const closingNum = isClosed
    ? summary?.closed?.closingCash ?? 0
    : closingCash === ''
      ? NaN
      : parseFloat(closingCash) || 0;
  const estimatedCash = summary?.estimatedCash || 0;
  const expectedCash = openingNum + estimatedCash;
  const cashDifference = Number.isFinite(closingNum) ? closingNum - expectedCash : null;

  const handlePrintDailySheet = () => {
    if (!summary) return;
    printDayCloseReport({
      businessDate: date,
      shopName: settings?.companyName || 'Payilo POS',
      currency,
      summary,
      openingCash: openingNum,
      closingCash: Number.isFinite(closingNum) ? closingNum : null,
      expectedCash,
      cashDifference,
      isClosed,
      notes: notes.trim() || summary.closed?.notes,
      closedBy: summary.closed?.closedBy,
      includeProfit: canViewProfit,
    });
  };

  const handleClose = async (printAfter = true) => {
    if (!can('dayClose.close')) return;
    setClosing(true);
    try {
      await api.createDayClose({
        businessDate: date,
        timeZone: timezone,
        openingCash: parseFloat(openingCash) || 0,
        closingCash: closingCash === '' ? undefined : parseFloat(closingCash) || 0,
        notes: notes.trim() || undefined,
      });
      const snap = summary;
      const openSnap = parseFloat(openingCash) || 0;
      const closeSnap = closingCash === '' ? null : parseFloat(closingCash) || 0;
      const notesSnap = notes.trim();
      setNotes('');
      await load();
      toast({
        title: 'Day closed',
        description: printAfter ? `Business date ${date} · printing daily sheet` : `Business date ${date}`,
      });
      if (printAfter && snap) {
        const est = snap.estimatedCash || 0;
        const expected = openSnap + est;
        const diff =
          closeSnap == null || !Number.isFinite(closeSnap) ? null : closeSnap - expected;
        printDayCloseReport({
          businessDate: date,
          shopName: settings?.companyName || 'Payilo POS',
          currency,
          summary: snap,
          openingCash: openSnap,
          closingCash: closeSnap,
          expectedCash: expected,
          cashDifference: diff,
          isClosed: true,
          notes: notesSnap || undefined,
          includeProfit: canViewProfit,
        });
      }
    } catch (error: unknown) {
      toast({
        title: 'Close failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setClosing(false);
      setConfirmClose(false);
    }
  };

  const handleReopen = async () => {
    if (!reopenTarget || !can('dayClose.reopen')) return;
    try {
      await api.reopenDayClose(reopenTarget.id);
      toast({ title: 'Day reopened' });
      await load();
    } catch (error: unknown) {
      toast({
        title: 'Reopen failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setReopenTarget(null);
    }
  };

  const syncClosingFromEstimate = () => {
    const open = parseFloat(openingCash) || 0;
    const est = summary?.estimatedCash || 0;
    setClosingCash(String(Math.max(0, open + est)));
  };

  if (!enableDayClose) {
    return <Navigate to="/" replace />;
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
            onChange={(e) => {
              setDate(e.target.value);
              setClosingCash('');
            }}
            className="h-8 w-auto"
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
            disabled={!summary}
            onClick={handlePrintDailySheet}
          >
            <Printer className="h-3.5 w-3.5 mr-1" />
            Print Daily Sheet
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
              Close & Print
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
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 shrink-0">
            <Stat
              label="Gross sales"
              value={formatMoney(summary?.salesTotal || 0)}
              hint={`${summary?.invoiceCount || 0} bills`}
            />
            <Stat
              label="Returns"
              value={formatMoney(summary?.returnsTotal || 0)}
              hint={`${summary?.returnsCount || 0} returns`}
            />
            <Stat
              label="Purchases"
              value={formatMoney(summary?.purchasesTotal || 0)}
              hint={`${summary?.purchasesCount || 0} stock-in`}
            />
            <Stat
              label="Credit collected"
              value={formatMoney(summary?.creditCollected || 0)}
              hint={`${summary?.creditPaymentsCount || 0} receipts`}
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 shrink-0">
            <Stat
              label="Expenses"
              value={formatMoney(summary?.expensesTotal || 0)}
              hint={`${summary?.expensesCount || 0} entries`}
              className="border-l-2 border-l-emerald-600"
            />
          </div>

          <div className="shrink-0 rounded-md border bg-card">
            <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex items-center gap-2">
              <Banknote className="h-3.5 w-3.5" />
              Cash drawer
              {isClosed && summary?.closed && (
                <span className="normal-case font-normal text-muted-foreground">
                  · Closed by {summary.closed.closedBy || '—'} ·{' '}
                  {formatDate(summary.closed.closedAt, 'short')}
                </span>
              )}
            </div>
            <div className="p-3 grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="flex flex-col gap-1">
                <Label className="text-xs font-semibold">Opening cash</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={isClosed ? String(summary?.closed?.openingCash ?? 0) : openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="h-9"
                  disabled={isClosed}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label className="text-xs font-semibold">Est. cash movement</Label>
                <Input
                  value={formatMoney(summary?.estimatedCash || 0)}
                  readOnly
                  className="h-9 bg-muted/40"
                />
                <p className="text-[10px] text-muted-foreground">
                  Cash sales + collections − returns − expenses (expenses are deducted)
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <Label className="text-xs font-semibold">Closing cash (counted)</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={isClosed ? String(summary?.closed?.closingCash ?? 0) : closingCash}
                  onChange={(e) => setClosingCash(e.target.value)}
                  className="h-9"
                  disabled={isClosed}
                />
                {!isClosed && (
                  <button
                    type="button"
                    className="text-[10px] text-primary text-left hover:underline"
                    onClick={syncClosingFromEstimate}
                  >
                    Use estimate
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <Label className="text-xs font-semibold">Difference</Label>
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
                <p className="text-[10px] text-muted-foreground">
                  Closing − (opening + estimated cash)
                </p>
              </div>
              <div className="flex flex-col gap-1 col-span-2 md:col-span-5">
                <Label className="text-xs font-semibold">Close notes</Label>
                <Textarea
                  value={isClosed ? summary?.closed?.notes || '' : notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  className="min-h-[56px] resize-none"
                  disabled={isClosed}
                  placeholder="Shortages, handover…"
                />
              </div>
            </div>

          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
            <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
              Close history · {history.length}
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Date</TableHead>
                    <TableHead className="h-8 text-right text-xs">Sales</TableHead>
                    <TableHead className="h-8 text-right text-xs hidden sm:table-cell">Cash close</TableHead>
                    <TableHead className="h-8 text-xs hidden md:table-cell">By</TableHead>
                    <TableHead className="h-8 text-xs">Closed at</TableHead>
                    <TableHead className="h-8 w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.length === 0 ? (
                    <ListEmptyRow colSpan={6} message="No days closed yet." />
                  ) : (
                    history.map((row) => {
                      const sales =
                        typeof (row.summary as DayCloseSummary)?.salesTotal === 'number'
                          ? (row.summary as DayCloseSummary).salesTotal
                          : 0;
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
            <AlertDialogDescription>
              Snapshot sales {formatMoney(summary?.salesTotal || 0)} · estimated cash{' '}
              {formatMoney(summary?.estimatedCash || 0)}. Choose Close & Print for the daily sheet, or
              Close only to skip printing. You can reopen later if permitted.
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
              {closing ? 'Closing…' : 'Close & Print'}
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

    </PageShell>
  );
}
