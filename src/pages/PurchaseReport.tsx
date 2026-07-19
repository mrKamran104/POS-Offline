import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Printer, RefreshCw, ClipboardList } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { printSimpleA4Table } from '@/lib/print';

type PurchaseReportRow = {
  id: string;
  purchaseNumber: string;
  supplierName: string;
  itemCount: number;
  subtotal: number;
  discount: number;
  total: number;
  createdAt: string;
};

type PurchaseReportData = {
  from: string | null;
  to: string | null;
  rows: PurchaseReportRow[];
  bySupplier: { supplierName: string; count: number; total: number }[];
  totals: { count: number; total: number };
};

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function monthStart() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function PurchaseReport() {
  useEnsurePOSData('suppliers');
  const { suppliers } = usePOS();
  const { formatMoney, formatDate } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayKey);
  const [supplierId, setSupplierId] = useState('');
  const [data, setData] = useState<PurchaseReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(
        await api.getPurchaseReport({
          from: from || undefined,
          to: to || undefined,
          supplierId: supplierId || undefined,
        })
      );
    } catch (error: unknown) {
      toast({
        title: 'Failed to load purchase report',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [from, to, supplierId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePrint = () => {
    if (!data) return;
    printSimpleA4Table({
      title: 'Purchase Report',
      subtitle: `${from || '…'} → ${to || '…'} · ${data.totals.count} bills · ${formatMoney(data.totals.total)}`,
      shopName: settings?.companyName || 'Payilo POS',
      columns: [
        { key: 'purchaseNumber', label: 'Bill #' },
        { key: 'supplierName', label: 'Supplier' },
        { key: 'itemCount', label: 'Lines', align: 'right' },
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'createdAt', label: 'Date' },
      ],
      rows: data.rows.map((r) => ({
        purchaseNumber: r.purchaseNumber,
        supplierName: r.supplierName,
        itemCount: r.itemCount,
        total: formatMoney(r.total),
        createdAt: formatDate(r.createdAt, 'short'),
      })),
    });
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Purchase Report"
        icon={ClipboardList}
        subtitle="By date · Supplier summary"
        actions={
          <>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1" />
            Refresh
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={handlePrint} disabled={!data}>
            <Printer className="h-3.5 w-3.5 mr-1" />
            Print
          </Button>
          </>
        }
      />

      <div className="shrink-0 rounded-md border bg-card p-3 grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">From</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9" />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">To</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9" />
        </div>
        <div className="flex flex-col gap-1 col-span-2">
          <Label className="text-xs font-semibold">Supplier</Label>
          <Select value={supplierId || '__all__'} onValueChange={(v) => setSupplierId(v === '__all__' ? '' : v)}>
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All suppliers</SelectItem>
              {suppliers.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {data && (
        <div className="flex flex-wrap gap-1.5 shrink-0">
          <Badge variant="secondary" className="h-7 tabular-nums">
            Bills {data.totals.count}
          </Badge>
          <Badge variant="outline" className="h-7 tabular-nums">
            Total {formatMoney(data.totals.total)}
          </Badge>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.4fr_1fr]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            Purchases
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
                    <TableHead className="h-8 text-xs">Bill #</TableHead>
                    <TableHead className="h-8 text-xs">Supplier</TableHead>
                    <TableHead className="h-8 text-xs text-center">Lines</TableHead>
                    <TableHead className="h-8 text-xs text-right">Total</TableHead>
                    <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!data?.rows.length ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                        No purchases in range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.rows.map((r) => (
                      <TableRow key={r.id} className="text-sm">
                        <TableCell className="py-1.5 font-mono text-xs">{r.purchaseNumber}</TableCell>
                        <TableCell className="py-1.5">{r.supplierName}</TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{r.itemCount}</TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(r.total)}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                          {formatDate(r.createdAt, 'short')}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            By Supplier
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Supplier</TableHead>
                  <TableHead className="h-8 text-xs text-center">Bills</TableHead>
                  <TableHead className="h-8 text-xs text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data?.bySupplier.length ? (
                  <TableRow>
                    <TableCell colSpan={3} className="h-20 text-center text-sm text-muted-foreground">
                      —
                    </TableCell>
                  </TableRow>
                ) : (
                  data.bySupplier.map((s) => (
                    <TableRow key={s.supplierName} className="text-sm">
                      <TableCell className="py-1.5 font-medium">{s.supplierName}</TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums">{s.count}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(s.total)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
