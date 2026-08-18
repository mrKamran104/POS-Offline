import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { usePOS } from '@/contexts/POSContext';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { Loader2, Banknote, Eye, Trash2, Truck } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { SectionPanel } from '@/components/SectionPanel';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { renderJsreportHtml, simpleA4ToJsreport } from '@/lib/reportJsreport';
import type { SupplierPaymentMethod } from '@/types/pos';
import { getErrorMessage } from '@/lib/errors';
import { reportShopChrome } from '@/lib/reportColumns';

type LedgerEntry = {
  id: string;
  type: string;
  ref: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  createdAt: string;
  paymentId?: string;
};

type PayableLedger = {
  supplierId: string;
  supplierName: string;
  phone: string;
  company?: string;
  email?: string;
  address?: string;
  balance: number;
  entries: LedgerEntry[];
};

type SupplierLedgerPanelProps = {
  supplierId: string;
  supplierName?: string;
};

/** Pay + account statement for one supplier (Customers Account equivalent). */
export function SupplierLedgerPanel({ supplierId, supplierName }: SupplierLedgerPanelProps) {
  const { can, isAdmin } = usePermissions();
  const { ensureLoaded } = usePOS();
  const { formatAmount, formatDate, dateKey, timezone, shopType } = useShopLocale();
  const { dayClosed, enableDayClose } = useDayClosedStatus();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [ledger, setLedger] = useState<PayableLedger | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<SupplierPaymentMethod>('cash');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);
  const [deletePaymentId, setDeletePaymentId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const payingRef = useRef(false);
  const deletingRef = useRef(false);

  const loadLedger = useCallback(async () => {
    setLedgerLoading(true);
    try {
      const data = (await api.getPayableLedger(supplierId)) as PayableLedger;
      setLedger(data);
    } catch (error: unknown) {
      toast({
        title: 'Failed to load ledger',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
      setLedger(null);
    } finally {
      setLedgerLoading(false);
    }
  }, [supplierId, toast]);

  useEffect(() => {
    setPayAmount('');
    setPayNotes('');
    setPayMethod('cash');
    void loadLedger();
  }, [loadLedger]);

  const handlePreviewStatement = async () => {
    if (!ledger) return;
    setPreviewOpen(true);
    setPreviewHtml('');
    setPreviewLoading(true);
    try {
      const html = await renderJsreportHtml(
        simpleA4ToJsreport({
          title: 'Payable Statement',
          ...reportShopChrome(settings, shopType, logoUrl),
          subtitle: [
            ledger.supplierName,
            ledger.phone,
            ledger.company,
            ledger.address,
            ledger.email,
          ]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
            .join(' · '),
          kpis: [
            { label: 'Balance', value: formatAmount(ledger.balance) },
            { label: 'Entries', value: String(ledger.entries.length) },
          ],
          fileId: ledger.supplierName,
          timezone,
          columns: [
            { key: 'date', label: 'Date', hug: true },
            { key: 'ref', label: 'Ref', hug: true },
            { key: 'particulars', label: 'Particulars' },
            { key: 'debit', label: 'Debit', align: 'right', hug: true },
            { key: 'credit', label: 'Credit', align: 'right', hug: true },
            { key: 'balance', label: 'Balance', align: 'right', hug: true },
          ],
          rows: ledger.entries.map((e) => ({
            date: formatDate(e.createdAt, 'datetime'),
            ref: e.ref,
            particulars: e.description,
            debit: e.debit > 0 ? formatAmount(e.debit) : '—',
            credit: e.credit > 0 ? formatAmount(e.credit) : '—',
            balance: formatAmount(e.balance),
          })),
        })
      );
      setPreviewHtml(html);
    } catch (err) {
      setPreviewOpen(false);
      toast({
        title: 'Preview failed',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handlePay = async (kind: 'payment' | 'refund' = 'payment') => {
    if (payingRef.current) return;
    if (!can('payables.pay') || !ledger) return;
    const amount = parseFloat(payAmount);
    if (!amount || amount <= 0) {
      toast({ title: 'Enter a valid amount', variant: 'destructive' });
      return;
    }
    const credit = Math.round(Math.abs(Math.min(0, ledger.balance)) * 100) / 100;
    const due = kind === 'refund' ? credit : ledger.balance;
    if (kind === 'refund') {
      if (!(credit > 0.001)) {
        toast({ title: 'No supplier credit to receive', variant: 'destructive' });
        return;
      }
    } else if (!(ledger.balance > 0.001)) {
      toast({ title: 'No outstanding balance', variant: 'destructive' });
      return;
    }
    if (amount > due + 0.001) {
      toast({
        title: 'Amount exceeds balance',
        description: kind === 'refund' ? `Credit is ${formatAmount(due)}` : `Due is ${formatAmount(due)}`,
        variant: 'destructive',
      });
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
        description: 'Payment will still save — reopen day close if needed.',
      });
    }
    payingRef.current = true;
    setPaying(true);
    try {
      await api.createSupplierPayment({
        supplierId,
        amount,
        method: payMethod,
        notes: payNotes.trim() || undefined,
        kind,
      });
      toast({
        title: kind === 'refund' ? 'Refund received · credit settled' : 'Supplier payment recorded · bills updated',
      });
      setPayAmount('');
      setPayNotes('');
      await Promise.all([loadLedger(), ensureLoaded(['purchases', 'suppliers'], true)]);
    } catch (error: unknown) {
      toast({
        title: 'Payment failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      payingRef.current = false;
      setPaying(false);
    }
  };

  const handleDeletePayment = async () => {
    if (!deletePaymentId || !can('payables.deletePayment')) return;
    if (deletingRef.current) return;
    const paymentEntry = ledger?.entries.find(
      (e) => (e.type === 'payment' || e.type === 'refund') && e.paymentId === deletePaymentId
    );
    const recordDate = paymentEntry ? dateKey(paymentEntry.createdAt) : '';
    if (recordDate) {
      const ok = await assertRecordDateOpen(recordDate, isAdmin, toast, {
        enableDayClose,
        actionLabel: 'Deleting',
      });
      if (!ok) {
        setDeletePaymentId(null);
        return;
      }
    } else if (dayClosed && !isAdmin) {
      toast({
        title: 'Day already closed',
        description: 'Deleting is blocked until an admin reopens Day Close.',
        variant: 'destructive',
      });
      setDeletePaymentId(null);
      return;
    }
    deletingRef.current = true;
    try {
      await api.deleteSupplierPayment(deletePaymentId);
      toast({ title: 'Payment deleted · bills reversed' });
      await Promise.all([loadLedger(), ensureLoaded(['purchases', 'suppliers'], true)]);
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      deletingRef.current = false;
      setDeletePaymentId(null);
    }
  };

  const displayName = ledger?.supplierName || supplierName || 'Supplier';
  const displayPhone = ledger?.phone || '';
  const displayCompany = (ledger?.company || '').trim();
  const displayAddress = (ledger?.address || '').trim();
  const displayEmail = (ledger?.email || '').trim();
  const detailLine = [displayCompany, displayAddress, displayEmail].filter(Boolean).join(' · ');
  const creditAmt = ledger && ledger.balance < -0.001
    ? Math.round(Math.abs(ledger.balance) * 100) / 100
    : 0;
  const balanceLabel = !ledger
    ? '—'
    : creditAmt > 0
      ? `Credit ${formatAmount(creditAmt)}`
      : `Due ${formatAmount(ledger.balance)}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
      <div className="shrink-0 rounded-md border bg-card px-3 py-2.5 flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted">
            <Truck className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold truncate">
              {displayName}
              {displayPhone ? (
                <span className="ml-2 font-normal text-xs text-muted-foreground font-mono">
                  {displayPhone}
                </span>
              ) : null}
            </p>
            {detailLine ? (
              <p className="text-xs text-muted-foreground truncate">{detailLine}</p>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="h-8 px-3 font-semibold tabular-nums">
            {balanceLabel}
          </Badge>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            disabled={!ledger}
            onClick={handlePreviewStatement}
          >
            <Eye className="h-3.5 w-3.5 mr-1" />
            Preview
          </Button>
        </div>
      </div>

      {ledger && can('payables.pay') && ledger.balance > 0.001 ? (
        <SectionPanel
          tone="money"
          title={`Pay · ${ledger.supplierName}`}
          icon={Banknote}
          headerRight={
            <Badge variant="outline" className="normal-case font-semibold tabular-nums">
              Due {formatAmount(ledger.balance)}
            </Badge>
          }
          bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-2"
        >
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Pay amount</Label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              placeholder={String(ledger.balance)}
              className="h-9"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Method</Label>
            <Select value={payMethod} onValueChange={(v) => setPayMethod(v as SupplierPaymentMethod)}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">Cash</SelectItem>
                <SelectItem value="card">Card</SelectItem>
                <SelectItem value="bank">Bank</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1 col-span-2 md:col-span-1">
            <Label className="text-xs font-semibold">Notes</Label>
            <Input
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              className="h-9"
              placeholder="Optional"
            />
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              className="h-9 w-full font-bold"
              disabled={paying}
              onClick={() => void handlePay()}
            >
              {paying ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : (
                <Banknote className="h-3.5 w-3.5 mr-1" />
              )}
              Pay
            </Button>
          </div>
          <div className="col-span-2 md:col-span-4">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() => setPayAmount((Math.round(ledger.balance * 100) / 100).toFixed(2))}
            >
              Fill full balance ({formatAmount(ledger.balance)})
            </Button>
          </div>
        </SectionPanel>
      ) : ledger && can('payables.pay') && creditAmt > 0.001 ? (
        <SectionPanel
          tone="money"
          title={`Receive refund · ${ledger.supplierName}`}
          icon={Banknote}
          headerRight={
            <Badge variant="outline" className="normal-case font-semibold tabular-nums">
              Credit {formatAmount(creditAmt)}
            </Badge>
          }
          bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-2"
        >
          <p className="col-span-2 md:col-span-4 text-xs text-muted-foreground">
            Return was more than what you owed. Receive cash/bank from the supplier to bring the
            balance to 0.00 — or the next unpaid purchase will use this credit.
          </p>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Receive amount</Label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              placeholder={String(creditAmt)}
              className="h-9"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Method</Label>
            <Select value={payMethod} onValueChange={(v) => setPayMethod(v as SupplierPaymentMethod)}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">Cash</SelectItem>
                <SelectItem value="card">Card</SelectItem>
                <SelectItem value="bank">Bank</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1 col-span-2 md:col-span-1">
            <Label className="text-xs font-semibold">Notes</Label>
            <Input
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              className="h-9"
              placeholder="Optional"
            />
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              className="h-9 w-full font-bold"
              disabled={paying}
              onClick={() => void handlePay('refund')}
            >
              {paying ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : (
                <Banknote className="h-3.5 w-3.5 mr-1" />
              )}
              Receive
            </Button>
          </div>
          <div className="col-span-2 md:col-span-4">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() => setPayAmount(creditAmt.toFixed(2))}
            >
              Fill full credit ({formatAmount(creditAmt)})
            </Button>
          </div>
        </SectionPanel>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="shrink-0 border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
          Account statement
        </div>
        <div className="app-h-scroll min-h-0 flex-1">
          {ledgerLoading ? (
            <div className="flex h-24 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : !ledger ? (
            <p className="text-center text-sm text-muted-foreground py-12">
              Could not load this supplier&apos;s ledger.
            </p>
          ) : ledger.entries.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground py-12">No ledger entries.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Date</TableHead>
                  <TableHead className="h-8 text-xs">Ref</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Particulars</TableHead>
                  <TableHead className="h-8 text-right text-xs">Debit</TableHead>
                  <TableHead className="h-8 text-right text-xs">Credit</TableHead>
                  <TableHead className="h-8 text-right text-xs">Balance</TableHead>
                  <TableHead className="h-8 w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.entries.map((e) => (
                  <TableRow key={e.id} className="text-sm">
                    <TableCell className="py-1.5 text-xs text-muted-foreground whitespace-nowrap">
                      {formatDate(e.createdAt, 'datetime')}
                    </TableCell>
                    <TableCell className="py-1.5 font-mono text-xs">{e.ref}</TableCell>
                    <TableCell className="py-1.5 hidden sm:table-cell text-muted-foreground text-xs">
                      {e.description}
                    </TableCell>
                    <TableCell className="py-1.5 text-right tabular-nums">
                      {e.debit > 0 ? formatAmount(e.debit) : '—'}
                    </TableCell>
                    <TableCell className="py-1.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {e.credit > 0 ? formatAmount(e.credit) : '—'}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                      {formatAmount(e.balance)}
                    </TableCell>
                    <TableCell className="py-1.5">
                      {(e.type === 'payment' || e.type === 'refund') &&
                        e.paymentId &&
                        can('payables.deletePayment') && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive"
                          onClick={() => setDeletePaymentId(e.paymentId!)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </div>

      <AlertDialog open={!!deletePaymentId} onOpenChange={(o) => !o && setDeletePaymentId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete supplier payment?</AlertDialogTitle>
            <AlertDialogDescription>
              Reverses FIFO allocation on purchase bills and increases payable balance again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeletePayment()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Payable Statement"
        html={previewLoading ? '' : previewHtml}
      />
    </div>
  );
}
