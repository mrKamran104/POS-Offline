import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Loader2, Printer, RefreshCw } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { printSimpleA4Table } from '@/lib/print';

type AgingRow = {
  customerId: string;
  customerName: string;
  phone: string;
  balance: number;
  daysOutstanding: number;
  bucket: string;
  oldestCreditAt?: string | null;
};

type AgingData = {
  rows: AgingRow[];
  buckets: Record<string, number>;
  totalBalance: number;
};

const BUCKET_KEYS = ['0-30', '31-60', '61-90', '90+'] as const;

export default function AgingReport() {
  const { formatMoney, formatDate } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [data, setData] = useState<AgingData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.getAgingReport());
    } catch (error: unknown) {
      toast({
        title: 'Failed to load aging report',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePrint = () => {
    if (!data) return;
    printSimpleA4Table({
      title: 'Receivables Aging',
      subtitle: `Total outstanding ${formatMoney(data.totalBalance)}`,
      shopName: settings?.companyName || 'Payilo POS',
      columns: [
        { key: 'customerName', label: 'Customer' },
        { key: 'phone', label: 'Phone' },
        { key: 'balance', label: 'Balance', align: 'right' },
        { key: 'daysOutstanding', label: 'Days', align: 'right' },
        { key: 'bucket', label: 'Bucket' },
      ],
      rows: data.rows.map((r) => ({
        customerName: r.customerName,
        phone: r.phone,
        balance: formatMoney(r.balance),
        daysOutstanding: r.daysOutstanding,
        bucket: r.bucket,
      })),
      footerNote: BUCKET_KEYS.map((k) => `${k}: ${formatMoney(data.buckets[k] || 0)}`).join(' · '),
    });
  };

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 min-h-0">
      <div className="flex flex-col gap-2 border-b pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg md:text-xl font-bold leading-tight">Aging Report</h1>
          <p className="text-[11px] text-muted-foreground">Customer credit by days outstanding</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1" />
            Refresh
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={handlePrint} disabled={!data}>
            <Printer className="h-3.5 w-3.5 mr-1" />
            Print
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {BUCKET_KEYS.map((k) => (
          <div key={k} className="rounded-md border bg-card px-3 py-2">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">{k} days</p>
            <p className="text-sm font-bold tabular-nums">
              {formatMoney(data?.buckets[k] || 0)}
            </p>
          </div>
        ))}
        <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
          <p className="text-[10px] uppercase font-bold text-primary">Total</p>
          <p className="text-sm font-bold tabular-nums">{formatMoney(data?.totalBalance || 0)}</p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex items-center gap-2">
          Debtors
          {data && (
            <Badge variant="secondary" className="normal-case font-normal">
              {data.rows.length}
            </Badge>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <div className="flex h-24 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Customer</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Phone</TableHead>
                  <TableHead className="h-8 text-xs text-right">Balance</TableHead>
                  <TableHead className="h-8 text-xs text-right">Days</TableHead>
                  <TableHead className="h-8 text-xs">Bucket</TableHead>
                  <TableHead className="h-8 text-xs hidden md:table-cell">Oldest</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data?.rows.length ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-20 text-center text-sm text-muted-foreground">
                      No outstanding credit balances.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.rows.map((r) => (
                    <TableRow key={r.customerId} className="text-sm">
                      <TableCell className="py-1.5 font-medium">{r.customerName}</TableCell>
                      <TableCell className="py-1.5 font-mono text-xs hidden sm:table-cell">{r.phone}</TableCell>
                      <TableCell className="py-1.5 text-right font-bold tabular-nums">
                        {formatMoney(r.balance)}
                      </TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{r.daysOutstanding}</TableCell>
                      <TableCell className="py-1.5">
                        <Badge
                          variant={r.bucket === '90+' ? 'destructive' : 'secondary'}
                          className="h-5 text-[10px]"
                        >
                          {r.bucket}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden md:table-cell">
                        {r.oldestCreditAt ? formatDate(r.oldestCreditAt, 'short') : '—'}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </div>
    </PageShell>
  );
}
