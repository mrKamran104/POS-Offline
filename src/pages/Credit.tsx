import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
import {
  Search,
  Loader2,
  Wallet,
  Users,
  RefreshCw,
  Trash2,
  Banknote,
  Printer,
  Hourglass,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { printSimpleA4Table } from '@/lib/print';
import type { CreditBalanceRow, CreditLedger, CreditPaymentMethod } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';

const AGING_BUCKETS = ['0-30', '31-60', '61-90', '90+'] as const;

export default function Credit() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { can } = usePermissions();
  const { formatMoney, formatDate } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();

  const [balances, setBalances] = useState<CreditBalanceRow[]>([]);
  const [ledger, setLedger] = useState<CreditLedger | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<CreditPaymentMethod>('cash');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);
  const [deletePaymentId, setDeletePaymentId] = useState<string | null>(null);
  const [agingBuckets, setAgingBuckets] = useState<Record<string, number>>({});

  const loadAging = useCallback(async () => {
    try {
      const data = await api.getAgingReport();
      setAgingBuckets(data?.buckets || {});
    } catch {
      setAgingBuckets({});
    }
  }, []);

  const loadBalances = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await api.getCreditBalances();
      setBalances(rows);
      void loadAging();
    } catch (error: unknown) {
      toast({
        title: 'Failed to load credit balances',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast, loadAging]);

  const loadLedger = useCallback(
    async (customerId: string) => {
      setLedgerLoading(true);
      try {
        const data = await api.getCreditLedger(customerId);
        setLedger(data);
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
    const customerId = searchParams.get('customerId');
    if (customerId) setSelectedId(customerId);
  }, [searchParams]);

  useEffect(() => {
    void loadAging();
  }, [loadAging]);

  useEffect(() => {
    if (selectedId) void loadLedger(selectedId);
    else setLedger(null);
  }, [selectedId, loadLedger]);

  const handlePrintStatement = () => {
    if (!ledger) return;
    printSimpleA4Table({
      title: 'Credit Statement',
      subtitle: `${ledger.customerName}${ledger.phone ? ` · ${ledger.phone}` : ''} · Balance ${formatMoney(ledger.balance)}`,
      shopName: settings?.companyName || 'Payilo POS',
      columns: [
        { key: 'date', label: 'Date' },
        { key: 'ref', label: 'Ref' },
        { key: 'particulars', label: 'Particulars' },
        { key: 'debit', label: 'Debit', align: 'right' },
        { key: 'credit', label: 'Credit', align: 'right' },
        { key: 'balance', label: 'Balance', align: 'right' },
      ],
      rows: ledger.entries.map((e) => ({
        date: formatDate(e.createdAt, 'short'),
        ref: e.ref,
        particulars: e.description,
        debit: e.debit > 0 ? formatMoney(e.debit) : '—',
        credit: e.credit > 0 ? formatMoney(e.credit) : '—',
        balance: formatMoney(e.balance),
      })),
      footerNote: `Closing balance ${formatMoney(ledger.balance)}`,
    });
  };

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return balances.filter(
      (b) =>
        !term ||
        b.customerName.toLowerCase().includes(term) ||
        (b.phone || '').includes(term)
    );
  }, [balances, searchTerm]);

  const totalOutstanding = useMemo(
    () => balances.reduce((s, b) => s + b.balance, 0),
    [balances]
  );

  const selectCustomer = (id: string) => {
    setSelectedId(id);
    setPayAmount('');
    setPayNotes('');
    setPayMethod('cash');
  };

  const handleCollect = async () => {
    if (!selectedId || !can('credit.pay')) return;
    const amount = parseFloat(payAmount);
    if (!amount || amount <= 0) {
      toast({ title: 'Enter a valid amount', variant: 'destructive' });
      return;
    }
    setPaying(true);
    try {
      await api.createCreditPayment({
        customerId: selectedId,
        amount,
        method: payMethod,
        notes: payNotes.trim() || undefined,
      });
      toast({ title: 'Payment collected' });
      setPayAmount('');
      setPayNotes('');
      await Promise.all([loadBalances(), loadLedger(selectedId)]);
    } catch (error: unknown) {
      toast({
        title: 'Collection failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setPaying(false);
    }
  };

  const handleDeletePayment = async () => {
    if (!deletePaymentId || !can('credit.deletePayment')) return;
    try {
      await api.deleteCreditPayment(deletePaymentId);
      toast({ title: 'Payment deleted' });
      await Promise.all([
        loadBalances(),
        selectedId ? loadLedger(selectedId) : Promise.resolve(),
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

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Credit Ledger"
        icon={Wallet}
        subtitle="Customer credit · Collections · Running balance"
        actions={
          <>
          <Badge variant="secondary" className="h-8 px-3 font-semibold tabular-nums">
            Outstanding {formatMoney(totalOutstanding)}
          </Badge>
          {ledger && (
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={handlePrintStatement}>
              <Printer className="h-3.5 w-3.5 mr-1" />
              Print statement
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void loadBalances()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1" />
            Refresh
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => navigate('/customers')}>
            <Users className="h-3.5 w-3.5 mr-1" />
            Customers
          </Button>
          </>
        }
      />

      <div className="shrink-0 grid grid-cols-2 md:grid-cols-5 gap-2">
        {AGING_BUCKETS.map((k) => (
          <div key={k} className="rounded-md border bg-card px-3 py-2">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">{k} days</p>
            <p className="text-sm font-bold tabular-nums">{formatMoney(agingBuckets[k] || 0)}</p>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="h-auto rounded-md border px-3 py-2 flex flex-col items-start justify-center gap-0.5"
          onClick={() => navigate('/aging')}
        >
          <span className="text-[10px] uppercase font-bold text-muted-foreground flex items-center gap-1">
            <Hourglass className="h-3 w-3" />
            Aging
          </span>
          <span className="text-sm font-semibold">View report →</span>
        </Button>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[minmax(280px,1fr)_minmax(0,1.4fr)]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="shrink-0 border-b bg-muted/50 px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
              <Wallet className="h-3.5 w-3.5" />
              Debtors · {filtered.length}
            </span>
          </div>
          <div className="shrink-0 p-2 border-b">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search customer / phone…"
                className="h-8 pl-7 text-sm"
              />
            </div>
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
                    <TableHead className="h-8 text-xs">Customer</TableHead>
                    <TableHead className="h-8 text-right text-xs">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={2} className="h-20 text-center text-sm text-muted-foreground">
                        No credit activity yet. Sell on Credit from POS.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filtered.map((row) => (
                      <TableRow
                        key={row.customerId}
                        onClick={() => selectCustomer(row.customerId)}
                        className={cn(
                          'cursor-pointer text-sm',
                          selectedId === row.customerId && 'bg-primary/10 hover:bg-primary/15'
                        )}
                      >
                        <TableCell className="py-1.5">
                          <div className="font-medium">{row.customerName}</div>
                          <div className="text-[10px] text-muted-foreground font-mono">{row.phone}</div>
                        </TableCell>
                        <TableCell className="py-1.5 text-right font-bold tabular-nums">
                          {formatMoney(row.balance)}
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
          {ledger && can('credit.pay') && ledger.balance > 0 ? (
            <SectionPanel
              tone="money"
              title={`Collect · ${ledger.customerName}`}
              icon={Banknote}
              headerRight={
                <Badge variant="outline" className="normal-case font-semibold tabular-nums">
                  Due {formatMoney(ledger.balance)}
                </Badge>
              }
              bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-2"
            >
                <div className="flex flex-col gap-1">
                  <Label className="text-xs font-semibold">Collect amount</Label>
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
                  <Select value={payMethod} onValueChange={(v) => setPayMethod(v as CreditPaymentMethod)}>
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
                    onClick={() => void handleCollect()}
                  >
                    {paying ? (
                      <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                    ) : (
                      <Banknote className="h-3.5 w-3.5 mr-1" />
                    )}
                    Collect
                  </Button>
                </div>
                <div className="col-span-2 md:col-span-4">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() => setPayAmount(String(ledger.balance))}
                  >
                    Fill full balance ({formatMoney(ledger.balance)})
                  </Button>
                </div>
            </SectionPanel>
          ) : (
            <div className="shrink-0 rounded-md border bg-card">
              <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
                {ledger ? (
                  <>
                    Ledger · {ledger.customerName}
                    <Badge variant="outline" className="ml-2 normal-case font-semibold tabular-nums">
                      Due {formatMoney(ledger.balance)}
                    </Badge>
                  </>
                ) : (
                  'Select a customer'
                )}
              </div>
            </div>
          )}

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
                  Choose a debtor to view sales, returns, and collections.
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
                          {formatDate(e.createdAt, 'short')}
                        </TableCell>
                        <TableCell className="py-1.5 font-mono text-xs">{e.ref}</TableCell>
                        <TableCell className="py-1.5 hidden sm:table-cell text-muted-foreground text-xs">
                          {e.description}
                        </TableCell>
                        <TableCell className="py-1.5 text-right tabular-nums">
                          {e.debit > 0 ? formatMoney(e.debit) : '—'}
                        </TableCell>
                        <TableCell className="py-1.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                          {e.credit > 0 ? formatMoney(e.credit) : '—'}
                        </TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(e.balance)}
                        </TableCell>
                        <TableCell className="py-1.5">
                          {e.type === 'payment' && e.paymentId && can('credit.deletePayment') && (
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

      <AlertDialog open={!!deletePaymentId} onOpenChange={(o) => !o && setDeletePaymentId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete credit payment?</AlertDialogTitle>
            <AlertDialogDescription>
              This will increase the customer&apos;s outstanding balance again.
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
    </PageShell>
  );
}
