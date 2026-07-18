import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Printer, RefreshCw, Package } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { printSimpleA4Table } from '@/lib/print';

type StockRow = {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  unit: string;
  stock: number;
  costPrice: number;
  sellingPrice: number;
  stockValue: number;
  retailValue: number;
  low: boolean;
  out: boolean;
};

type StockReportData = {
  filter: string;
  rows: StockRow[];
  totals: { qty: number; stockValue: number; retailValue: number };
  count: number;
};

export default function StockReport() {
  const { canViewCostPrice } = usePermissions();
  const { formatMoney } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState<StockReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.getStockReport(filter));
    } catch (error: unknown) {
      toast({
        title: 'Failed to load stock report',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [filter, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePrint = () => {
    if (!data) return;
    const cols = [
      { key: 'name', label: 'Item' },
      { key: 'sku', label: 'SKU' },
      { key: 'stock', label: 'Qty', align: 'right' as const },
      ...(canViewCostPrice
        ? [
            { key: 'costPrice', label: 'Cost', align: 'right' as const },
            { key: 'stockValue', label: 'Stock value', align: 'right' as const },
          ]
        : []),
      { key: 'sellingPrice', label: 'Retail', align: 'right' as const },
      { key: 'status', label: 'Status' },
    ];
    printSimpleA4Table({
      title: 'Stock Report',
      subtitle: `Filter: ${filter} · ${data.count} items`,
      shopName: settings?.companyName || 'Payilo POS',
      columns: cols,
      rows: data.rows.map((r) => ({
        name: r.name,
        sku: r.sku,
        stock: r.stock,
        costPrice: formatMoney(r.costPrice),
        stockValue: formatMoney(r.stockValue),
        sellingPrice: formatMoney(r.sellingPrice),
        status: r.out ? 'Out' : r.low ? 'Low' : 'OK',
      })),
      footerNote: `Total qty ${data.totals.qty}${
        canViewCostPrice ? ` · Stock value ${formatMoney(data.totals.stockValue)}` : ''
      } · Retail ${formatMoney(data.totals.retailValue)}`,
    });
  };

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 min-h-0">
      <div className="flex flex-col gap-2 border-b pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg md:text-xl font-bold leading-tight">Stock Report</h1>
          <p className="text-[11px] text-muted-foreground">On-hand · Low · Out of stock</p>
        </div>
        <div className="flex flex-wrap gap-1.5 items-center">
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="h-8 w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All items</SelectItem>
              <SelectItem value="low">Low stock</SelectItem>
              <SelectItem value="out">Out of stock</SelectItem>
            </SelectContent>
          </Select>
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

      {data && (
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary" className="h-7 tabular-nums">
            Items {data.count}
          </Badge>
          <Badge variant="outline" className="h-7 tabular-nums">
            Qty {data.totals.qty}
          </Badge>
          {canViewCostPrice && (
            <Badge variant="outline" className="h-7 tabular-nums">
              Cost value {formatMoney(data.totals.stockValue)}
            </Badge>
          )}
          <Badge variant="outline" className="h-7 tabular-nums">
            Retail {formatMoney(data.totals.retailValue)}
          </Badge>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
          <Package className="h-3.5 w-3.5" />
          Inventory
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
                  <TableHead className="h-8 text-xs">SKU</TableHead>
                  <TableHead className="h-8 text-xs text-right">Qty</TableHead>
                  {canViewCostPrice && (
                    <>
                      <TableHead className="h-8 text-xs text-right hidden md:table-cell">Cost</TableHead>
                      <TableHead className="h-8 text-xs text-right">Stock val</TableHead>
                    </>
                  )}
                  <TableHead className="h-8 text-xs text-right">Retail</TableHead>
                  <TableHead className="h-8 text-xs">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data?.rows.length ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-20 text-center text-sm text-muted-foreground">
                      No items for this filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.rows.map((r) => (
                    <TableRow key={r.id} className="text-sm">
                      <TableCell className="py-1.5">
                        <div className="font-medium">{r.name}</div>
                        <div className="text-[10px] text-muted-foreground">{r.category || '—'}</div>
                      </TableCell>
                      <TableCell className="py-1.5 font-mono text-xs">{r.sku}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">{r.stock}</TableCell>
                      {canViewCostPrice && (
                        <>
                          <TableCell className="py-1.5 text-right tabular-nums hidden md:table-cell">
                            {formatMoney(r.costPrice)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums">
                            {formatMoney(r.stockValue)}
                          </TableCell>
                        </>
                      )}
                      <TableCell className="py-1.5 text-right tabular-nums">
                        {formatMoney(r.sellingPrice)}
                      </TableCell>
                      <TableCell className="py-1.5">
                        {r.out ? (
                          <Badge variant="destructive" className="h-5 text-[10px]">
                            Out
                          </Badge>
                        ) : r.low ? (
                          <Badge variant="secondary" className="h-5 text-[10px]">
                            Low
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">OK</span>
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
    </PageShell>
  );
}
