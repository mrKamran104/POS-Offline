import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { Loader2, Eye, RefreshCw, TrendingUp, Download } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { buildSimpleA4TableHtml } from '@/lib/print';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { rowsToCsv, todayCsvStamp } from '@/lib/csvExport';
import { formatLooseStockDisplay } from '@/lib/looseStock';
import { getEditionShopFallback } from '@/lib/branding';

type ItemRow = {
  productId?: string;
  productName: string;
  category: string;
  qtySold: number;
  qtySoldTablets: number;
  pack: number;
  unit: string;
  revenue: number;
  cost?: number;
  profit?: number;
};

/** Strip qty is stored raw in tablets — re-expand into `N Str + M Tab` for display. */
function formatItemQty(r: ItemRow): string {
  const tablets = r.qtySoldTablets ?? r.qtySold;
  if (!r.pack || r.pack <= 1) {
    const rounded = Math.round(tablets * 100) / 100;
    return `${rounded}`;
  }
  const negative = tablets < 0;
  const abs = Math.abs(tablets);
  const strips = Math.floor(abs / r.pack);
  const loose = Math.round((abs - strips * r.pack) * 100) / 100;
  const label = formatLooseStockDisplay(strips, loose, r.pack, r.unit || 'Tab');
  return negative && abs > 0 ? `-${label}` : label;
}

type ItemProfitData = {
  from: string | null;
  to: string | null;
  rows: ItemRow[];
  byCategory: { category: string; qtySold: number; revenue: number; profit: number }[];
  showProfit: boolean;
};

function marginPct(profit: number | undefined, revenue: number): string {
  if (profit == null || !revenue) return '—';
  return `${((profit / revenue) * 100).toFixed(1)}%`;
}

export default function ItemProfit() {
  const { canViewProfit } = usePermissions();
  const { formatMoney, todayKey: shopToday, monthStartKey, timezone, taxEnabled, shopType } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => shopToday());
  const [categoryFilter, setCategoryFilter] = useState('');
  const [data, setData] = useState<ItemProfitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');

  // Guards against a stale (superseded) request overwriting fresher data when the
  // user changes filters again before the first response arrives.
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const result = await api.getItemProfitReport({ from, to, tz: timezone });
      if (requestIdRef.current === requestId) setData(result);
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        toast({
          title: 'Failed to load item profit',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, [from, to, timezone, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const showProfit = !!(data?.showProfit && canViewProfit);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of data?.rows || []) {
      const c = (r.category || '').trim();
      if (c) set.add(c);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const displayRows = useMemo(() => {
    let rows = [...(data?.rows || [])];
    if (categoryFilter) {
      rows = rows.filter((r) => (r.category || '') === categoryFilter);
    }
    if (showProfit) {
      rows.sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0));
    }
    return rows;
  }, [data, categoryFilter, showProfit]);

  const filteredCategories = useMemo(() => {
    const cats = data?.byCategory || [];
    if (!categoryFilter) return cats;
    return cats.filter((c) => c.category === categoryFilter);
  }, [data, categoryFilter]);

  const handlePreview = () => {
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
            { key: 'margin', label: 'Margin %', align: 'right' as const },
          ]
        : []),
    ];
    setPreviewHtml(
      buildSimpleA4TableHtml({
        title: 'Item Profit Report',
        subtitle: `${from} → ${to}${categoryFilter ? ` · ${categoryFilter}` : ''} · Revenue is ${
          taxEnabled ? 'ex-tax, ' : ''
        }after line discount`,
        shopName: settings?.companyName || getEditionShopFallback(shopType),
        columns,
        rows: displayRows.map((r) => ({
          productName: r.productName,
          category: r.category || '—',
          qtySold: formatItemQty(r),
          revenue: formatMoney(r.revenue),
          cost: r.cost != null ? formatMoney(r.cost) : '—',
          profit: r.profit != null ? formatMoney(r.profit) : '—',
          margin: marginPct(r.profit, r.revenue),
        })),
        sections: [
          {
            title: 'By Category',
            columns: [
              { key: 'category', label: 'Category' },
              { key: 'qtySold', label: 'Units (tab eq)', align: 'right' },
              { key: 'revenue', label: 'Revenue', align: 'right' },
              ...(showProfit
                ? [
                    { key: 'profit', label: 'Profit', align: 'right' as const },
                    { key: 'margin', label: 'Margin %', align: 'right' as const },
                  ]
                : []),
            ],
            rows: filteredCategories.map((c) => ({
              category: c.category,
              qtySold: Math.round(c.qtySold * 100) / 100,
              revenue: formatMoney(c.revenue),
              profit: formatMoney(c.profit),
              margin: marginPct(c.profit, c.revenue),
            })),
          },
        ],
      })
    );
    setPreviewOpen(true);
  };

  const handleExportCsv = () => {
    if (!displayRows.length) return;
    const itemCols = [
      { key: 'productName', label: 'Item' },
      { key: 'category', label: 'Category' },
      { key: 'qty', label: 'Qty' },
      { key: 'revenue', label: 'Revenue' },
      ...(showProfit
        ? [
            { key: 'cost', label: 'Cost' },
            { key: 'profit', label: 'Profit' },
            { key: 'margin', label: 'Margin %' },
          ]
        : []),
    ];
    const itemRows = displayRows.map((r) => ({
      productName: r.productName,
      category: r.category || '',
      qty: formatItemQty(r),
      revenue: r.revenue,
      cost: r.cost ?? '',
      profit: r.profit ?? '',
      margin: r.profit != null ? marginPct(r.profit, r.revenue) : '',
    }));
    let csv = rowsToCsv(itemCols, itemRows);
    if (filteredCategories.length) {
      const catCols = [
        { key: 'category', label: 'Category' },
        { key: 'qty', label: 'Units (tab eq)' },
        { key: 'revenue', label: 'Revenue' },
        ...(showProfit
          ? [
              { key: 'profit', label: 'Profit' },
              { key: 'margin', label: 'Margin %' },
            ]
          : []),
      ];
      const catRows = filteredCategories.map((c) => ({
        category: c.category,
        qty: Math.round(c.qtySold * 100) / 100,
        revenue: c.revenue,
        profit: c.profit,
        margin: marginPct(c.profit, c.revenue),
      }));
      csv += `\n\nBy Category\n${rowsToCsv(catCols, catRows).replace(/^\uFEFF/, '')}`;
    }
    const blob = new Blob([csv], { type: 'text/csv; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `item-profit-${from}_to_${to}-${todayCsvStamp()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({
      title: 'CSV exported',
      description: `${displayRows.length} item(s)${
        filteredCategories.length ? ` · ${filteredCategories.length} categor${filteredCategories.length === 1 ? 'y' : 'ies'}` : ''
      }`,
    });
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Item Profit"
        icon={TrendingUp}
        subtitle="Sales by item · Category summary"
        actions={
          <>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1" />
            Refresh
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={handlePreview} disabled={!data}>
            <Eye className="h-3.5 w-3.5 mr-1" />
            Preview
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            onClick={handleExportCsv}
            disabled={!displayRows.length}
          >
            <Download className="h-3.5 w-3.5 mr-1" />
            Export CSV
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
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Category</Label>
          <Select
            value={categoryFilter || '__all__'}
            onValueChange={(v) => setCategoryFilter(v === '__all__' ? '' : v)}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All categories</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {data && (
          <div className="flex items-end gap-1.5 flex-wrap">
            <Badge variant="secondary" className="h-8 tabular-nums">
              Items {displayRows.length}
            </Badge>
            <Badge variant="outline" className="h-8 tabular-nums">
              Revenue {formatMoney(displayRows.reduce((s, r) => s + r.revenue, 0))}
            </Badge>
          </div>
        )}
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.5fr_1fr]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            By Item
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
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
                        <TableHead className="h-8 text-xs text-right">Margin %</TableHead>
                      </>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!displayRows.length ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-20 text-center text-sm text-muted-foreground">
                        No sales in range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    displayRows.map((r, i) => (
                      <TableRow key={r.productId || `${r.productName}-${i}`} className="text-sm">
                        <TableCell className="py-1.5">
                          <div className="font-medium">{r.productName}</div>
                          <div className="text-[10px] text-muted-foreground">{r.category || '—'}</div>
                        </TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{formatItemQty(r)}</TableCell>
                        <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(r.revenue)}</TableCell>
                        {showProfit && (
                          <>
                            <TableCell className="py-1.5 text-right tabular-nums hidden md:table-cell">
                              {r.cost != null ? formatMoney(r.cost) : '—'}
                            </TableCell>
                            <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                              {r.profit != null ? formatMoney(r.profit) : '—'}
                            </TableCell>
                            <TableCell className="py-1.5 text-right tabular-nums text-muted-foreground">
                              {marginPct(r.profit, r.revenue)}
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

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            By Category
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Category</TableHead>
                  <TableHead className="h-8 text-xs text-center">Units (tab eq)</TableHead>
                  <TableHead className="h-8 text-xs text-right">Revenue</TableHead>
                  {showProfit && (
                    <>
                      <TableHead className="h-8 text-xs text-right">Profit</TableHead>
                      <TableHead className="h-8 text-xs text-right">Margin %</TableHead>
                    </>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {!filteredCategories.length ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                      —
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredCategories.map((c) => (
                    <TableRow key={c.category} className="text-sm">
                      <TableCell className="py-1.5 font-medium">{c.category}</TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums">
                        {Math.round(c.qtySold * 100) / 100}
                      </TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(c.revenue)}</TableCell>
                      {showProfit && (
                        <>
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatMoney(c.profit)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums text-muted-foreground">
                            {marginPct(c.profit, c.revenue)}
                          </TableCell>
                        </>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Item Profit Report"
        html={previewHtml}
      />
    </PageShell>
  );
}
