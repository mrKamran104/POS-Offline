import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
import { Search, Loader2, Wallet, Truck, RefreshCw, Trash2, Banknote, HandCoins, Eye } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageTitleBar } from '@/components/PageTitleBar';
import { SectionPanel } from '@/components/SectionPanel';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { renderJsreportHtml, simpleA4ToJsreport } from '@/lib/reportJsreport';
import type { PayableBalanceRow, SupplierPaymentMethod } from '@/types/pos';
import { cn } from '@/lib/utils';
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

type SupplierPayablesContentProps = {
  embedded?: boolean;
  initialSupplierId?: string | null;
};

function SupplierPayablesContent({
  embedded = false,
  initialSupplierId = null,
}: SupplierPayablesContentProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { can, isAdmin } = usePermissions();
  const { ensureLoaded } = usePOS();
  const { formatAmount, formatDate, dateKey, timezone, shopType } = useShopLocale();
  const { dayClosed, enableDayClose } = useDayClosedStatus();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [balances, setBalances] = useState<PayableBalanceRow[]>([]);
  const [ledger, setLedger] = useState<PayableLedger | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [withBalanceOnly, setWithBalanceOnly] = useState(true);
  const [loading, setLoading] = useState(true);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<SupplierPaymentMethod>('cash');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);
  // Synchronous lock — `paying` state only flips on the next render, so a double
  // F9/click in the same tick can both slip past a state-only guard and create
  // two supplier_payments for the same amount.
  const payingRef = useRef(false);
  const [deletePaymentId, setDeletePaymentId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const loadBalances = useCallback(async () => {
    setLoading(true);
    try {
      setBalances(
        (await api.getPayableBalances(
          withBalanceOnly ? { withBalance: true } : undefined
        )) as PayableBalanceRow[]
      );
    } catch (error: unknown) {
      toast({
        title: 'Failed to load payables',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast, withBalanceOnly]);

  const loadLedger = useCallback(
    async (supplierId: string) => {
      setLedgerLoading(true);
      try {
        setLedger(await api.getPayableLedger(supplierId));
      } catch (error: unknown) {
        toast({
          title: 'Failed to load ledger',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      } finally {
        setLedgerLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    void loadBalances();
  }, [loadBalances]);

  useEffect(() => {
    if (embedded) {
      setSelectedId(initialSupplierId || null);
      return;
    }
    const fromUrl = searchParams.get('supplierId');
    if (fromUrl) setSelectedId(fromUrl);
  }, [embedded, initialSupplierId, searchParams]);

  useEffect(() => {
    if (selectedId) void loadLedger(selectedId);
    else setLedger(null);
  }, [selectedId, loadLedger]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return balances.filter(
      (b) =>
        !term ||
        b.supplierName.toLowerCase().includes(term) ||
        (b.phone || '').includes(term)
    );
  }, [balances, searchTerm]);

  const totalOutstanding = useMemo(() => balances.reduce((s, b) => s + b.balance, 0), [balances]);
  const totalOverdue = useMemo(
    () => balances.reduce((s, b) => s + (Number(b.overdue) || 0), 0),
    [balances]
  );

  const selectSupplier = (id: string) => {
    setSelectedId(id);
    setPayAmount('');
    setPayNotes('');
    setPayMethod('cash');
  };

  const handlePay = useCallback(async (kind: 'payment' | 'refund' = 'payment') => {
    if (!selectedId || !can('payables.pay') || !ledger || paying || payingRef.current) return;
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
        supplierId: selectedId,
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
      await Promise.all([
        loadBalances(),
        loadLedger(selectedId),
        ensureLoaded(['purchases', 'suppliers'], true),
      ]);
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
  }, [
    selectedId,
    can,
    isAdmin,
    ledger,
    payAmount,
    payMethod,
    payNotes,
    paying,
    dayClosed,
    toast,
    formatAmount,
    loadBalances,
    loadLedger,
    ensureLoaded,
  ]);

  const handleDeletePayment = async () => {
    if (!deletePaymentId || !can('payables.deletePayment')) return;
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
    try {
      await api.deleteSupplierPayment(deletePaymentId);
      toast({ title: 'Payment deleted · bills reversed' });
      await Promise.all([
        loadBalances(),
        selectedId ? loadLedger(selectedId) : Promise.resolve(),
        ensureLoaded(['purchases', 'suppliers'], true),
      ]);
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setDeletePaymentId(null);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (deletePaymentId || paying || previewOpen) return;
      if (e.key === 'F9') {
        e.preventDefault();
        void handlePay(ledger && ledger.balance < -0.001 ? 'refund' : 'payment');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deletePaymentId, paying, previewOpen, handlePay, ledger]);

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

  return (
    <>
      {dayClosed && (
        <div className="shrink-0 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          {isAdmin
            ? 'Today is day-closed — payments still save; reopen Day Close if this date should stay open.'
            : 'Today is day-closed — saving is blocked. Ask an admin to reopen Day Close.'}
        </div>
      )}

      {!embedded && (
        <PageTitleBar
          title="Supplier Payments"
          icon={HandCoins}
          subtitle="Payments update purchase bill status · FIFO allocation"
          actions={
            <>
              <Badge variant="secondary" className="h-8 px-3 font-semibold tabular-nums">
                Payable {formatAmount(totalOutstanding)}
              </Badge>
              {totalOverdue > 0 && (
                <Badge variant="destructive" className="h-8 px-3 font-semibold tabular-nums">
                  Overdue {formatAmount(totalOverdue)}
                </Badge>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => void loadBalances()}
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1" />
                Refresh
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => navigate('/suppliers')}
              >
                <Truck className="h-3.5 w-3.5 mr-1" />
                Suppliers
              </Button>
            </>
          }
        />
      )}

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[minmax(280px,1fr)_minmax(0,1.4fr)]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="shrink-0 border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
              <Wallet className="h-3.5 w-3.5" />
              Creditors · {filtered.length}
            </span>
          </div>
          <div className="shrink-0 p-2 border-b space-y-2">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search supplier / phone…"
                className="h-8 pl-7 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                className="rounded border"
                checked={withBalanceOnly}
                onChange={(e) => setWithBalanceOnly(e.target.checked)}
              />
              With balance only
            </label>
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            {loading ? (
              <div className="flex h-24 items-center justify-center text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Supplier</TableHead>
                    <TableHead className="h-8 text-right text-xs hidden sm:table-cell">Overdue</TableHead>
                    <TableHead className="h-8 text-right text-xs">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="h-20 text-center text-sm text-muted-foreground">
                        No supplier activity yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filtered.map((row) => (
                      <TableRow
                        key={row.supplierId}
                        onClick={() => selectSupplier(row.supplierId)}
                        className={cn(
                          'cursor-pointer text-sm',
                          selectedId === row.supplierId && 'bg-primary/10 hover:bg-primary/15'
                        )}
                      >
                        <TableCell className="py-1.5">
                          <div className="font-medium">{row.supplierName}</div>
                          <div className="text-[10px] text-muted-foreground font-mono">{row.phone}</div>
                        </TableCell>
                        <TableCell className="py-1.5 text-right tabular-nums text-xs hidden sm:table-cell">
                          {(row.overdue || 0) > 0 ? (
                            <span className="text-destructive font-semibold">
                              {formatAmount(row.overdue || 0)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="py-1.5 text-right font-bold tabular-nums">
                          {row.balance < -0.001 ? (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              Cr {formatAmount(Math.abs(row.balance))}
                            </span>
                          ) : (
                            formatAmount(row.balance)
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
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
          ) : ledger && can('payables.pay') && ledger.balance < -0.001 ? (
            <SectionPanel
              tone="money"
              title={`Receive refund · ${ledger.supplierName}`}
              icon={Banknote}
              headerRight={
                <Badge variant="outline" className="normal-case font-semibold tabular-nums">
                  Credit {formatAmount(Math.abs(ledger.balance))}
                </Badge>
              }
              bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-2"
            >
                <p className="col-span-2 md:col-span-4 text-xs text-muted-foreground">
                  Return was more than what you owed. Receive cash/bank from the supplier to bring
                  the balance to 0.00 — or the next unpaid purchase will use this credit.
                </p>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs font-semibold">Receive amount</Label>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder={String(Math.round(Math.abs(ledger.balance) * 100) / 100)}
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
                    onClick={() =>
                      setPayAmount((Math.round(Math.abs(ledger.balance) * 100) / 100).toFixed(2))
                    }
                  >
                    Fill full credit ({formatAmount(Math.abs(ledger.balance))})
                  </Button>
                </div>
            </SectionPanel>
          ) : ledger ? (
            <div className="shrink-0 rounded-md border bg-card px-3 py-2 text-sm">
              <p className="font-semibold">{ledger.supplierName}</p>
              <p className="text-xs text-muted-foreground">
                {ledger.balance < -0.001
                  ? `Supplier credit ${formatAmount(Math.abs(ledger.balance))} (returns/payments above dues)`
                  : 'Settled — no outstanding payable'}
              </p>
            </div>
          ) : (
            <div className="shrink-0 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              Select a supplier to pay or view statement.
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
            <div className="shrink-0 border-b bg-muted/50 px-3 py-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase text-muted-foreground">Account statement</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7"
                disabled={!ledger}
                onClick={handlePreviewStatement}
              >
                <Eye className="h-3.5 w-3.5 mr-1" />
                Preview
              </Button>
            </div>
            <div className="app-h-scroll min-h-0 flex-1">
              {ledgerLoading ? (
                <div className="flex h-24 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : !ledger ? (
                <p className="text-center text-sm text-muted-foreground py-12">
                  Choose a supplier to view purchases, returns, and payments.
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
        </div>
      </div>

      <HotkeyBar hint="Supplier Payables">
        <Hotkey keys="F9" label="Pay supplier" />
      </HotkeyBar>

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
    </>
  );
}

export function SupplierPayablesPanel(props: SupplierPayablesContentProps) {
  return <SupplierPayablesContent {...props} embedded />;
}
