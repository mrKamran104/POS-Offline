import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePermissions } from '@/hooks/usePermissions';
import { printA4Report, SalesReportData } from '@/lib/print';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import {
  TrendingUp,
  TrendingDown,
  Printer,
  FileText,
  ShoppingCart,
  BarChart3,
  Loader2,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { useToast } from '@/hooks/use-toast';

type DateRange = 'today' | 'week' | 'month' | 'custom';

interface AnalyticsMetrics {
  grossRevenue: number;
  totalRevenue: number;
  totalProfit: number;
  totalRefunds: number;
  itemsSold: number;
  itemsReturned: number;
  totalTransactions: number;
  totalReturns: number;
  avgTransactionValue: number;
  profitMargin: number;
  revenueChange: number;
}

interface AnalyticsTrendRow {
  key: string;
  revenue: number;
  profit: number;
  transactions: number;
  returns: number;
}

interface AnalyticsTopProduct {
  productId?: string;
  name: string;
  quantity: number;
  revenue: number;
}

interface AnalyticsLowStockItem {
  id: string;
  name: string;
  sku: string;
  stock: number;
  reorderLevel?: number;
}

interface AnalyticsBillItem {
  productId: string;
  productName: string;
  quantity: number;
  total: number;
}

interface AnalyticsBill {
  id: string;
  invoiceNumber: string;
  createdAt: string;
  customerName: string;
  total: number;
  itemCount: number;
  items: AnalyticsBillItem[];
}

interface AnalyticsSummaryResponse {
  from: string | null;
  to: string | null;
  showProfit: boolean;
  metrics: AnalyticsMetrics;
  trend: AnalyticsTrendRow[];
  topProducts: AnalyticsTopProduct[];
  lowStock: AnalyticsLowStockItem[];
  bills: AnalyticsBill[];
}

const EMPTY_METRICS: AnalyticsMetrics = {
  grossRevenue: 0,
  totalRevenue: 0,
  totalProfit: 0,
  totalRefunds: 0,
  itemsSold: 0,
  itemsReturned: 0,
  totalTransactions: 0,
  totalReturns: 0,
  avgTransactionValue: 0,
  profitMargin: 0,
  revenueChange: 0,
};

export default function Analytics() {
  const navigate = useNavigate();
  const { settings, logoUrl } = usePrintAssets();
  const { canViewProfit } = usePermissions();
  const { toast } = useToast();
  const {
    formatMoney,
    formatDate,
    nowParts,
    todayKey,
    subDaysFromKey,
    timezone,
  } = useShopLocale();

  const [dateRange, setDateRange] = useState<DateRange>('month');
  const [customStart, setCustomStart] = useState(() => subDaysFromKey(todayKey(), 30));
  const [customEnd, setCustomEnd] = useState(() => todayKey());
  const [activeTab, setActiveTab] = useState<'trend' | 'products' | 'stock' | 'bills'>('trend');
  const [data, setData] = useState<AnalyticsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Same period semantics as before: 'today' = single day, 'week' = trailing 7 days,
  // 'month' = full calendar month, 'custom' = user-picked range. Prev period mirrors
  // the previous window of equal length immediately before the current one.
  const range = useMemo(() => {
    const today = todayKey();
    const pad = (n: number) => String(n).padStart(2, '0');

    if (dateRange === 'today') {
      const prev = subDaysFromKey(today, 1);
      return { from: today, to: today, prevFrom: prev, prevTo: prev };
    }

    if (dateRange === 'week') {
      return {
        from: subDaysFromKey(today, 6),
        to: today,
        prevFrom: subDaysFromKey(today, 13),
        prevTo: subDaysFromKey(today, 7),
      };
    }

    if (dateRange === 'custom') {
      const [sy, sm, sd] = customStart.split('-').map(Number);
      const [ey, em, ed] = customEnd.split('-').map(Number);
      const days = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
      const prevTo = subDaysFromKey(customStart, 1);
      const prevFrom = subDaysFromKey(prevTo, days);
      return { from: customStart, to: customEnd, prevFrom, prevTo };
    }

    // month
    const { year, month } = nowParts();
    const monthStart = `${year}-${pad(month)}-01`;
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    const monthEnd = subDaysFromKey(`${nextYear}-${pad(nextMonth)}-01`, 1);
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonthStart = `${prevYear}-${pad(prevMonth)}-01`;
    const prevMonthEnd = subDaysFromKey(monthStart, 1);
    return { from: monthStart, to: monthEnd, prevFrom: prevMonthStart, prevTo: prevMonthEnd };
  }, [dateRange, customStart, customEnd, nowParts, todayKey, subDaysFromKey]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getAnalyticsSummary(range)
      .then((res: AnalyticsSummaryResponse) => {
        if (cancelled) return;
        setData(res);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = getErrorMessage(error, 'Failed to load analytics');
        toast({ title: message, variant: 'destructive' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, range.prevFrom, range.prevTo]);

  const showProfit = canViewProfit && (data ? data.showProfit : true);

  const metrics = data?.metrics ?? EMPTY_METRICS;

  const salesTrendData = useMemo(
    () =>
      (data?.trend ?? []).map((row) => ({
        date: formatDate(row.key, 'date'),
        revenue: row.revenue,
        profit: row.profit,
        transactions: row.transactions,
        returns: row.returns,
      })),
    [data, formatDate]
  );

  const topProducts = data?.topProducts ?? [];
  const lowStockProducts = data?.lowStock ?? [];
  const periodBills = data?.bills ?? [];

  const periodLabel = useMemo(() => {
    const today = todayKey();
    if (dateRange === 'custom') {
      return `${formatDate(customStart, 'date')} — ${formatDate(customEnd, 'date')}`;
    }
    if (dateRange === 'today') return formatDate(new Date(), 'date');
    if (dateRange === 'week') {
      return `Last 7 days · ${formatDate(subDaysFromKey(today, 6), 'date')} — ${formatDate(today, 'date')}`;
    }
    const { year, month } = nowParts();
    return new Intl.DateTimeFormat('en-PK', {
      month: 'long',
      year: 'numeric',
      timeZone: timezone,
    }).format(new Date(Date.UTC(year, month - 1, 1, 12, 0, 0)));
  }, [dateRange, customStart, customEnd, formatDate, todayKey, subDaysFromKey, nowParts, timezone]);

  const handlePrintReport = () => {
    const report: SalesReportData = {
      periodLabel,
      generatedAt: formatDate(new Date(), 'long'),
      grossRevenue: metrics.grossRevenue,
      totalRevenue: metrics.totalRevenue,
      totalProfit: metrics.totalProfit,
      totalRefunds: metrics.totalRefunds,
      totalTransactions: metrics.totalTransactions,
      totalReturns: metrics.totalReturns,
      itemsSold: metrics.itemsSold - metrics.itemsReturned,
      invoices: periodBills.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        date: formatDate(inv.createdAt, 'datetime'),
        customerName: inv.customerName,
        itemCount: inv.itemCount,
        total: inv.total,
      })),
      topProducts: topProducts.slice(0, 10),
    };
    if (!printA4Report(report, settings, logoUrl)) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
      return;
    }
    toast({ title: 'Sales report opened for print' });
  };

  const MetricBox = ({
    label,
    value,
    hint,
    accent,
  }: {
    label: string;
    value: string;
    hint?: React.ReactNode;
    accent?: string;
  }) => (
    <div className="rounded border bg-muted/30 px-3 py-2 min-w-0">
      <p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wide">{label}</p>
      <p className={cn('text-lg font-bold tabular-nums truncate', accent)}>{value}</p>
      {hint && <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>}
    </div>
  );

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Sales Report"
        icon={BarChart3}
        subtitle={loading ? `Period: ${periodLabel} · Loading…` : `Period: ${periodLabel}`}
        actions={
          <>
          <div className="space-y-1">
            <Label className="text-[10px] uppercase text-muted-foreground">Period</Label>
            <Select value={dateRange} onValueChange={(v) => setDateRange(v as DateRange)}>
              <SelectTrigger className="h-8 w-[140px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="week">Last 7 Days</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {dateRange === 'custom' && (
            <>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">From</Label>
                <Input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-8 w-[140px]"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted-foreground">To</Label>
                <Input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-8 w-[140px]"
                />
              </div>
            </>
          )}
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => navigate('/invoices')}>
            <FileText className="h-3.5 w-3.5 mr-1" />
            Sale Register
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => navigate('/pos')}>
            <ShoppingCart className="h-3.5 w-3.5 mr-1" />
            New Sale
          </Button>
          <Button type="button" size="sm" className="h-8 font-bold" onClick={handlePrintReport} disabled={loading}>
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <Printer className="h-3.5 w-3.5 mr-1" />
            )}
            Print Report
          </Button>
          </>
        }
      />

      {/* KPI strip — report style */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6 shrink-0">
        <MetricBox
          label="Gross Sales"
          value={formatMoney(metrics.grossRevenue)}
          hint={`${metrics.totalTransactions} bills`}
        />
        <MetricBox
          label="Returns / Refund"
          value={formatMoney(metrics.totalRefunds)}
          accent="text-orange-600"
          hint={`${metrics.totalReturns} return(s)`}
        />
        <MetricBox
          label="Net Sales"
          value={formatMoney(metrics.totalRevenue)}
          accent="text-primary"
          hint={
            <span className="inline-flex items-center gap-1">
              {metrics.revenueChange >= 0 ? (
                <TrendingUp className="h-3 w-3 text-emerald-500" />
              ) : (
                <TrendingDown className="h-3 w-3 text-destructive" />
              )}
              <span className={metrics.revenueChange >= 0 ? 'text-emerald-600' : 'text-destructive'}>
                {metrics.revenueChange.toFixed(1)}%
              </span>
              vs prev
            </span>
          }
        />
        {showProfit ? (
          <MetricBox
            label="Gross Profit"
            value={formatMoney(metrics.totalProfit)}
            accent="text-emerald-600"
            hint={`${metrics.profitMargin.toFixed(1)}% GP`}
          />
        ) : (
          <MetricBox label="Avg Bill" value={formatMoney(metrics.avgTransactionValue)} />
        )}
        <MetricBox
          label="Net Items Sold"
          value={String(metrics.itemsSold - metrics.itemsReturned)}
          hint={`${metrics.itemsReturned} returned`}
        />
        <MetricBox
          label="Avg Bill Value"
          value={formatMoney(metrics.avgTransactionValue)}
          hint="per invoice"
        />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b pb-1 shrink-0">
        {(
          [
            ['trend', 'Day-wise Trend'],
            ['products', 'Top Items'],
            ['stock', 'Stock Alert'],
            ['bills', 'Bill List'],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant={activeTab === id ? 'default' : 'outline'}
            className="h-7 text-xs"
            onClick={() => setActiveTab(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      {/* Tab panels */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="min-h-0 flex-1 overflow-auto">
        {activeTab === 'trend' && (
          <div className="p-2 space-y-2">
            <div className="h-[220px] w-full border rounded bg-background">
              {salesTrendData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={salesTrendData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="date" fontSize={11} />
                    <YAxis fontSize={11} width={48} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '6px',
                        fontSize: 12,
                      }}
                    />
                    <Legend />
                    <Line type="monotone" dataKey="revenue" name="Net Sales" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
                    {showProfit && (
                      <Line type="monotone" dataKey="profit" name="GP" stroke="#10b981" strokeWidth={2} dot={false} />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  {loading ? 'Loading sales data…' : 'No sales data for selected period'}
                </div>
              )}
            </div>
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Date</TableHead>
                  <TableHead className="h-8 text-right text-xs">Bills</TableHead>
                  <TableHead className="h-8 text-right text-xs">Returns</TableHead>
                  <TableHead className="h-8 text-right text-xs">Net Sales</TableHead>
                  {showProfit && <TableHead className="h-8 text-right text-xs">GP</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {salesTrendData.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-16 text-center text-sm text-muted-foreground">
                      {loading ? 'Loading…' : 'No day-wise data'}
                    </TableCell>
                  </TableRow>
                ) : (
                  [...salesTrendData].reverse().map((row) => (
                    <TableRow key={row.date} className="text-sm">
                      <TableCell className="py-1.5 font-medium">{row.date}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{row.transactions}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums text-orange-600">
                        {row.returns}
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(row.revenue)}
                      </TableCell>
                      {showProfit && (
                        <TableCell className="py-1.5 text-right tabular-nums text-emerald-600">
                          {formatMoney(row.profit)}
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}

        {activeTab === 'products' && (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 w-10 text-xs">#</TableHead>
                <TableHead className="h-8 text-xs">Item Name</TableHead>
                <TableHead className="h-8 text-right text-xs">Qty Sold</TableHead>
                <TableHead className="h-8 text-right text-xs">Sales Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {topProducts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-20 text-center text-sm text-muted-foreground">
                    {loading ? 'Loading…' : 'No item sales in this period'}
                  </TableCell>
                </TableRow>
              ) : (
                topProducts.map((product, index) => (
                  <TableRow key={product.productId || product.name} className="text-sm">
                    <TableCell className="py-1.5 text-xs text-muted-foreground">{index + 1}</TableCell>
                    <TableCell className="py-1.5 font-medium">{product.name}</TableCell>
                    <TableCell className="py-1.5 text-right tabular-nums font-semibold">
                      {product.quantity}
                    </TableCell>
                    <TableCell className="py-1.5 text-right tabular-nums">
                      {formatMoney(product.revenue)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}

        {activeTab === 'stock' && (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Item Code</TableHead>
                <TableHead className="h-8 text-xs">Item Name</TableHead>
                <TableHead className="h-8 text-right text-xs">Qty on Hand</TableHead>
                <TableHead className="h-8 text-xs">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lowStockProducts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-20 text-center text-sm text-muted-foreground">
                    {loading ? 'Loading…' : 'All items are above reorder level'}
                  </TableCell>
                </TableRow>
              ) : (
                lowStockProducts.map((product) => (
                  <TableRow key={product.id} className="text-sm">
                    <TableCell className="py-1.5 font-mono text-xs">{product.sku}</TableCell>
                    <TableCell className="py-1.5 font-medium">{product.name}</TableCell>
                    <TableCell
                      className={cn(
                        'py-1.5 text-right tabular-nums font-bold',
                        product.stock === 0 ? 'text-destructive' : 'text-amber-600'
                      )}
                    >
                      {product.stock}
                    </TableCell>
                    <TableCell className="py-1.5">
                      <Badge
                        variant={product.stock === 0 ? 'destructive' : 'outline'}
                        className={cn(
                          'text-[10px]',
                          product.stock > 0 && 'border-amber-500 text-amber-700'
                        )}
                      >
                        {product.stock === 0 ? 'Out of Stock' : 'Low Stock'}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}

        {activeTab === 'bills' && (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Invoice #</TableHead>
                <TableHead className="h-8 text-xs">Date / Time</TableHead>
                <TableHead className="h-8 text-xs">Customer</TableHead>
                <TableHead className="h-8 text-center text-xs">Items</TableHead>
                <TableHead className="h-8 text-right text-xs">Net Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periodBills.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                    {loading ? 'Loading…' : 'No bills in selected period'}
                  </TableCell>
                </TableRow>
              ) : (
                periodBills.map((inv) => (
                  <TableRow key={inv.id} className="text-sm">
                    <TableCell className="py-1.5 font-mono text-xs font-semibold">
                      {inv.invoiceNumber}
                    </TableCell>
                    <TableCell className="py-1.5 text-xs text-muted-foreground whitespace-nowrap">
                      {formatDate(inv.createdAt, 'datetime')}
                    </TableCell>
                    <TableCell className="py-1.5 truncate max-w-[140px]">{inv.customerName}</TableCell>
                    <TableCell className="py-1.5 text-center tabular-nums">{inv.itemCount}</TableCell>
                    <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                      {formatMoney(inv.total)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
        </div>
      </div>

      <HotkeyBar hint={`Live from Sale Register · ${todayKey()}`}>
        <Hotkey keys="Period" label="filter report" />
        <Hotkey keys="Print Report" label="A4 summary" />
      </HotkeyBar>
    </PageShell>
  );
}
