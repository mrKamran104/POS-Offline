import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import {
  getNetSales,
  getNetProfit,
  getItemsSoldCount,
  getItemsReturnedCount,
  getReturnAmount,
  getGrossSales,
} from '@/lib/metrics';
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
import { useToast } from '@/hooks/use-toast';

type DateRange = 'today' | 'week' | 'month' | 'custom';

export default function Analytics() {
  const navigate = useNavigate();
  useEnsurePOSData('invoices', 'returns', 'products');
  const { invoices, returns, products } = usePOS();
  const { settings, logoUrl } = usePrintAssets();
  const { canViewProfit } = usePermissions();
  const { toast } = useToast();
  const {
    formatMoney,
    formatDate,
    isToday,
    isInMonth,
    isInRange,
    nowParts,
    todayKey,
    subDaysFromKey,
    dateKey,
    timezone,
    isLowStock,
  } = useShopLocale();

  const [dateRange, setDateRange] = useState<DateRange>('month');
  const [customStart, setCustomStart] = useState(() => subDaysFromKey(todayKey(), 30));
  const [customEnd, setCustomEnd] = useState(() => todayKey());
  const [activeTab, setActiveTab] = useState<'trend' | 'products' | 'stock' | 'bills'>('trend');

  const inSelectedPeriod = useMemo(() => {
    const { year, month } = nowParts();
    const today = todayKey();
    return (date: Date | string) => {
      switch (dateRange) {
        case 'today':
          return isToday(date);
        case 'week':
          return isInRange(date, subDaysFromKey(today, 6), today);
        case 'month':
          return isInMonth(date, year, month);
        case 'custom':
          return isInRange(date, customStart, customEnd);
        default:
          return true;
      }
    };
  }, [dateRange, customStart, customEnd, isToday, isInMonth, isInRange, nowParts, todayKey, subDaysFromKey]);

  const inPrevPeriod = useMemo(() => {
    const { year, month } = nowParts();
    const today = todayKey();
    return (date: Date | string) => {
      switch (dateRange) {
        case 'today':
          return dateKey(date) === subDaysFromKey(today, 1);
        case 'week':
          return isInRange(date, subDaysFromKey(today, 13), subDaysFromKey(today, 7));
        case 'month': {
          const prevMonth = month === 1 ? 12 : month - 1;
          const prevYear = month === 1 ? year - 1 : year;
          return isInMonth(date, prevYear, prevMonth);
        }
        case 'custom': {
          const [sy, sm, sd] = customStart.split('-').map(Number);
          const [ey, em, ed] = customEnd.split('-').map(Number);
          const days = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
          const prevEnd = subDaysFromKey(customStart, 1);
          const prevStart = subDaysFromKey(prevEnd, days);
          return isInRange(date, prevStart, prevEnd);
        }
        default:
          return false;
      }
    };
  }, [dateRange, customStart, customEnd, isInMonth, isInRange, nowParts, todayKey, subDaysFromKey, dateKey]);

  const filteredInvoices = useMemo(
    () => invoices.filter((inv) => inSelectedPeriod(inv.createdAt)),
    [invoices, inSelectedPeriod]
  );

  const filteredReturns = useMemo(
    () => returns.filter((ret) => inSelectedPeriod(ret.createdAt)),
    [returns, inSelectedPeriod]
  );

  const metrics = useMemo(() => {
    const grossRevenue = getGrossSales(filteredInvoices);
    const totalRevenue = getNetSales(filteredInvoices, filteredReturns);
    const totalProfit = getNetProfit(filteredInvoices, filteredReturns);
    const totalRefunds = getReturnAmount(filteredReturns);
    const itemsSold = getItemsSoldCount(filteredInvoices);
    const itemsReturned = getItemsReturnedCount(filteredReturns);
    const totalTransactions = filteredInvoices.length;
    const totalReturns = filteredReturns.length;
    const avgTransactionValue = totalTransactions > 0 ? totalRevenue / totalTransactions : 0;
    const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

    const prevInvoices = invoices.filter((inv) => inPrevPeriod(inv.createdAt));
    const prevReturns = returns.filter((ret) => inPrevPeriod(ret.createdAt));
    const prevRevenue = getNetSales(prevInvoices, prevReturns);
    const revenueChange = prevRevenue > 0 ? ((totalRevenue - prevRevenue) / prevRevenue) * 100 : 0;

    return {
      grossRevenue,
      totalRevenue,
      totalProfit,
      totalRefunds,
      itemsSold,
      itemsReturned,
      totalTransactions,
      totalReturns,
      avgTransactionValue,
      profitMargin,
      revenueChange,
    };
  }, [filteredInvoices, filteredReturns, inPrevPeriod, invoices, returns]);

  const salesTrendData = useMemo(() => {
    const groupedByDate: Record<
      string,
      { revenue: number; profit: number; transactions: number; returns: number; key: string }
    > = {};

    filteredInvoices.forEach((inv) => {
      const key = dateKey(inv.createdAt);
      if (!groupedByDate[key]) {
        groupedByDate[key] = { revenue: 0, profit: 0, transactions: 0, returns: 0, key };
      }
      groupedByDate[key].revenue += inv.total;
      groupedByDate[key].profit += inv.profit;
      groupedByDate[key].transactions += 1;
    });

    filteredReturns.forEach((ret) => {
      const key = dateKey(ret.createdAt);
      if (!groupedByDate[key]) {
        groupedByDate[key] = { revenue: 0, profit: 0, transactions: 0, returns: 0, key };
      }
      groupedByDate[key].revenue -= ret.total;
      groupedByDate[key].profit -= ret.profitReversed;
      groupedByDate[key].returns += 1;
    });

    return Object.values(groupedByDate)
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((row) => ({
        date: formatDate(row.key, 'date'),
        revenue: row.revenue,
        profit: row.profit,
        transactions: row.transactions,
        returns: row.returns,
      }));
  }, [filteredInvoices, filteredReturns, formatDate, dateKey]);

  const topProducts = useMemo(() => {
    const productSales: Record<string, { name: string; quantity: number; revenue: number }> = {};

    filteredInvoices.forEach((inv) => {
      inv.items.forEach((item) => {
        if (!productSales[item.productId]) {
          productSales[item.productId] = { name: item.productName, quantity: 0, revenue: 0 };
        }
        productSales[item.productId].quantity += item.quantity;
        productSales[item.productId].revenue += item.total;
      });
    });

    filteredReturns.forEach((ret) => {
      ret.items.forEach((item) => {
        if (productSales[item.productId]) {
          productSales[item.productId].quantity -= item.quantity;
          productSales[item.productId].revenue -= item.total;
        }
      });
    });

    return Object.values(productSales)
      .filter((p) => p.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 15);
  }, [filteredInvoices, filteredReturns]);

  const lowStockProducts = useMemo(
    () =>
      products
        .filter((p) => p.stock === 0 || isLowStock(p.stock))
        .sort((a, b) => a.stock - b.stock)
        .slice(0, 20),
    [products, isLowStock]
  );

  const periodBills = useMemo(
    () =>
      [...filteredInvoices].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    [filteredInvoices]
  );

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
      invoices: filteredInvoices.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        date: formatDate(inv.createdAt, 'datetime'),
        customerName: inv.customerName,
        itemCount: inv.items.length,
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
        subtitle={`Period: ${periodLabel}`}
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
          <Button type="button" size="sm" className="h-8 font-bold" onClick={handlePrintReport}>
            <Printer className="h-3.5 w-3.5 mr-1" />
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
        {canViewProfit ? (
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
                    {canViewProfit && (
                      <Line type="monotone" dataKey="profit" name="GP" stroke="#10b981" strokeWidth={2} dot={false} />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  No sales data for selected period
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
                  {canViewProfit && <TableHead className="h-8 text-right text-xs">GP</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {salesTrendData.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-16 text-center text-sm text-muted-foreground">
                      No day-wise data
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
                      {canViewProfit && (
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
                    No item sales in this period
                  </TableCell>
                </TableRow>
              ) : (
                topProducts.map((product, index) => (
                  <TableRow key={product.name} className="text-sm">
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
                <TableHead className="h-8 text-xs hidden sm:table-cell">Category</TableHead>
                <TableHead className="h-8 text-right text-xs">Qty on Hand</TableHead>
                <TableHead className="h-8 text-xs">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lowStockProducts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                    All items are above reorder level
                  </TableCell>
                </TableRow>
              ) : (
                lowStockProducts.map((product) => (
                  <TableRow key={product.id} className="text-sm">
                    <TableCell className="py-1.5 font-mono text-xs">{product.sku}</TableCell>
                    <TableCell className="py-1.5 font-medium">{product.name}</TableCell>
                    <TableCell className="py-1.5 text-muted-foreground hidden sm:table-cell">
                      {product.category || '—'}
                    </TableCell>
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
                    No bills in selected period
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
                    <TableCell className="py-1.5 text-center tabular-nums">{inv.items.length}</TableCell>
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
