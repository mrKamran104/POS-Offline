import { useCallback, useEffect, useState } from 'react';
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
import { Loader2, Printer, RefreshCw } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { printSimpleA4Table } from '@/lib/print';

type ItemRow = {
  productId?: string;
  productName: string;
  category: string;
  qtySold: number;
  revenue: number;
  cost?: number;
  profit?: number;
};

type ItemProfitData = {
  from: string | null;
  to: string | null;
  rows: ItemRow[];
  byCategory: { category: string; qtySold: number; revenue: number; profit: number }[];
  showProfit: boolean;
};

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function monthStart() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function ItemProfit() {
  const { canViewProfit } = usePermissions();
  const { formatMoney } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayKey);
  const [data, setData] = useState<ItemProfitData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.getItemProfitReport({ from, to }));
    } catch (error: unknown) {
      toast({
        title: 'Failed to load item profit',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [from, to, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const showProfit = !!(data?.showProfit && canViewProfit);

  const handlePrint = () => {
    if (!data) return;
    const columns = [
      { key: 'productName', label: 'Item' },
      { key: 'category', label: 'Category' },
      { key: 'qtySold', label: 'Qty', align: 'right' as const },
      { key: 'revenue', label: 'Revenue', align: 'right' as const },
      ...(showProfit
        ? [
            { key: 'cost', label: 'Cost', align: 'right' as const },
            { key: 'profit', label: 'Profit', align: 'right' as const },
          ]
        : []),
    ];
    printSimpleA4Table({
      title: 'Item Profit Report',
      subtitle: `${from} → ${to}`,
      shopName: settings?.companyName || 'Payilo POS',
      columns,
      rows: data.rows.map((r) => ({
        productName: r.productName,
        category: r.category || '—',
        qtySold: r.qtySold,
        revenue: formatMoney(r.revenue),
        cost: r.cost != null ? formatMoney(r.cost) : '—',
        profit: r.profit != null ? formatMoney(r.profit) : '—',
      })),
    });
  };

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 min-h-0">
      <div className="flex flex-col gap-2 border-b pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg md:text-xl font-bold leading-tight">Item Profit</h1>
          <p className="text-[11px] text-muted-foreground">Sales by item · Category summary</p>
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

      <div className="rounded-md border bg-card p-3 grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">From</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9" />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">To</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9" />
        </div>
        {data && (
          <div className="col-span-2 flex items-end gap-1.5 flex-wrap">
            <Badge variant="secondary" className="h-8 tabular-nums">
              Items {data.rows.length}
            </Badge>
            <Badge variant="outline" className="h-8 tabular-nums">
              Revenue {formatMoney(data.rows.reduce((s, r) => s + r.revenue, 0))}
            </Badge>
          </div>
        )}
      </div>

      <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[1.5fr_1fr]">
        <div className="flex min-h-[180px] flex-col rounded-md border overflow-hidden bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            By Item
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
                    <TableHead className="h-8 text-xs">Item</TableHead>
                    <TableHead className="h-8 text-xs text-center">Qty</TableHead>
                    <TableHead className="h-8 text-xs text-right">Revenue</TableHead>
                    {showProfit && (
                      <>
                        <TableHead className="h-8 text-xs text-right hidden md:table-cell">Cost</TableHead>
                        <TableHead className="h-8 text-xs text-right">Profit</TableHead>
                      </>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!data?.rows.length ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                        No sales in range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.rows.map((r, i) => (
                      <TableRow key={r.productId || `${r.productName}-${i}`} className="text-sm">
                        <TableCell className="py-1.5">
                          <div className="font-medium">{r.productName}</div>
                          <div className="text-[10px] text-muted-foreground">{r.category || '—'}</div>
                        </TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{r.qtySold}</TableCell>
                        <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(r.revenue)}</TableCell>
                        {showProfit && (
                          <>
                            <TableCell className="py-1.5 text-right tabular-nums hidden md:table-cell">
                              {r.cost != null ? formatMoney(r.cost) : '—'}
                            </TableCell>
                            <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                              {r.profit != null ? formatMoney(r.profit) : '—'}
                            </TableCell>
                          </>
                        )}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </div>

        <div className="flex min-h-[180px] flex-col rounded-md border overflow-hidden bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            By Category
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Category</TableHead>
                  <TableHead className="h-8 text-xs text-center">Qty</TableHead>
                  <TableHead className="h-8 text-xs text-right">Revenue</TableHead>
                  {showProfit && <TableHead className="h-8 text-xs text-right">Profit</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data?.byCategory.length ? (
                  <TableRow>
                    <TableCell colSpan={4} className="h-20 text-center text-sm text-muted-foreground">
                      —
                    </TableCell>
                  </TableRow>
                ) : (
                  data.byCategory.map((c) => (
                    <TableRow key={c.category} className="text-sm">
                      <TableCell className="py-1.5 font-medium">{c.category}</TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums">{c.qtySold}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(c.revenue)}</TableCell>
                      {showProfit && (
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(c.profit)}
                        </TableCell>
                      )}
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
