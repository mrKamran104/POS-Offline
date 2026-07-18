import { useState, useMemo } from 'react';
import { usePOS } from '@/contexts/POSContext';
import {
  getNetSales,
  getNetProfit,
  getItemsSoldCount,
  getItemsReturnedCount,
  getReturnAmount,
  getGrossSales,
} from '@/lib/metrics';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { printA4Report, SalesReportData } from '@/lib/print';
import { PageShell } from '@/components/PageShell';
import { 
  DollarSign,
  TrendingUp, 
  TrendingDown, 
  Package, 
  ShoppingCart,
  Calendar,
  BarChart3,
  Printer,
} from 'lucide-react';
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  Legend
} from 'recharts';

export default function Analytics() {
  const { invoices, returns, products } = usePOS();
  const { settings, logoUrl } = usePrintAssets();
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

  const [dateRange, setDateRange] = useState<'today' | 'week' | 'month' | 'custom'>('month');
  const [customStart, setCustomStart] = useState(() => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
    const [y, m, d] = today.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d - 30, 12, 0, 0));
    return dt.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() =>
    new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })
  );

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
          const days = Math.round(
            (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000
          );
          const prevEnd = subDaysFromKey(customStart, 1);
          const prevStart = subDaysFromKey(prevEnd, days);
          return isInRange(date, prevStart, prevEnd);
        }
        default:
          return false;
      }
    };
  }, [dateRange, customStart, customEnd, isInMonth, isInRange, nowParts, todayKey, subDaysFromKey, dateKey]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => inSelectedPeriod(inv.createdAt));
  }, [invoices, inSelectedPeriod]);

  const filteredReturns = useMemo(() => {
    return returns.filter((ret) => inSelectedPeriod(ret.createdAt));
  }, [returns, inSelectedPeriod]);

  // Calculate metrics (net of returns)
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

  // Sales trend data
  const salesTrendData = useMemo(() => {
    const groupedByDate: Record<string, { revenue: number; profit: number; transactions: number; returns: number }> = {};

    filteredInvoices.forEach(inv => {
      const date = formatDate(inv.createdAt, 'date');
      if (!groupedByDate[date]) {
        groupedByDate[date] = { revenue: 0, profit: 0, transactions: 0, returns: 0 };
      }
      groupedByDate[date].revenue += inv.total;
      groupedByDate[date].profit += inv.profit;
      groupedByDate[date].transactions += 1;
    });

    filteredReturns.forEach(ret => {
      const date = formatDate(ret.createdAt, 'date');
      if (!groupedByDate[date]) {
        groupedByDate[date] = { revenue: 0, profit: 0, transactions: 0, returns: 0 };
      }
      groupedByDate[date].revenue -= ret.total;
      groupedByDate[date].profit -= ret.profitReversed;
      groupedByDate[date].returns += 1;
    });

    return Object.entries(groupedByDate)
      .map(([date, data]) => ({ date, ...data }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [filteredInvoices, filteredReturns, formatDate]);

  // Top selling products (net of returns)
  const topProducts = useMemo(() => {
    const productSales: Record<string, { name: string; quantity: number; revenue: number }> = {};

    filteredInvoices.forEach(inv => {
      inv.items.forEach(item => {
        if (!productSales[item.productId]) {
          productSales[item.productId] = { name: item.productName, quantity: 0, revenue: 0 };
        }
        productSales[item.productId].quantity += item.quantity;
        productSales[item.productId].revenue += item.total;
      });
    });

    filteredReturns.forEach(ret => {
      ret.items.forEach(item => {
        if (productSales[item.productId]) {
          productSales[item.productId].quantity -= item.quantity;
          productSales[item.productId].revenue -= item.total;
        }
      });
    });

    return Object.values(productSales)
      .filter((p) => p.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);
  }, [filteredInvoices, filteredReturns]);

  // Low stock products
  const lowStockProducts = products.filter((p) => isLowStock(p.stock)).slice(0, 5);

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
      topProducts,
    };
    printA4Report(report, settings, logoUrl);
  };

  return (
    <PageShell>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground">Analytics</h1>
          <p className="text-muted-foreground mt-1">Business insights and performance metrics</p>
        </div>
        
        <div className="flex flex-wrap gap-2 items-center">
          <Select value={dateRange} onValueChange={(v: any) => setDateRange(v)}>
            <SelectTrigger className="w-[140px]">
              <Calendar className="w-4 h-4 mr-2" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Today</SelectItem>
              <SelectItem value="week">Last 7 Days</SelectItem>
              <SelectItem value="month">This Month</SelectItem>
              <SelectItem value="custom">Custom Range</SelectItem>
            </SelectContent>
          </Select>
          
          {dateRange === 'custom' && (
            <div className="flex gap-2 items-center">
              <Input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="w-[140px]"
              />
              <span className="text-muted-foreground">to</span>
              <Input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="w-[140px]"
              />
            </div>
          )}
          <Button variant="outline" onClick={handlePrintReport}>
            <Printer className="w-4 h-4 mr-2" />
            Print A4 report
          </Button>
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6 mb-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Net Revenue</CardTitle>
            <DollarSign className="w-4 h-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatMoney(metrics.totalRevenue)}</div>
            {metrics.totalRefunds > 0 && (
              <p className="text-xs text-orange-600 mt-1">-{formatMoney(metrics.totalRefunds)} returns</p>
            )}
            <div className="flex items-center text-xs text-muted-foreground mt-1">
              {metrics.revenueChange >= 0 ? (
                <TrendingUp className="w-3 h-3 text-green-500 mr-1" />
              ) : (
                <TrendingDown className="w-3 h-3 text-red-500 mr-1" />
              )}
              <span className={metrics.revenueChange >= 0 ? 'text-green-500' : 'text-red-500'}>
                {metrics.revenueChange.toFixed(1)}%
              </span>
              <span className="ml-1">vs previous period</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Net Profit</CardTitle>
            <TrendingUp className="w-4 h-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatMoney(metrics.totalProfit)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {metrics.profitMargin.toFixed(1)}% margin
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Transactions</CardTitle>
            <ShoppingCart className="w-4 h-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.totalTransactions}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {metrics.totalReturns > 0 && `${metrics.totalReturns} return(s) • `}
              Avg: {formatMoney(metrics.avgTransactionValue)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Net Items Sold</CardTitle>
            <Package className="w-4 h-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.itemsSold - metrics.itemsReturned}</div>
            <p className="text-xs text-muted-foreground mt-1">
              net items sold ({metrics.itemsReturned} returned)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Chart */}
      <Card className="mb-8">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5" />
            Sales Trend
          </CardTitle>
          <CardDescription>Revenue and profit over time</CardDescription>
        </CardHeader>
        <CardContent>
          {salesTrendData.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={salesTrendData}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="date" className="text-muted-foreground" fontSize={12} />
                <YAxis className="text-muted-foreground" fontSize={12} />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'hsl(var(--card))', 
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px'
                  }}
                />
                <Legend />
                <Line type="monotone" dataKey="revenue" name="Revenue" stroke="hsl(var(--primary))" strokeWidth={2} />
                <Line type="monotone" dataKey="profit" name="Profit" stroke="#10b981" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[300px] flex items-center justify-center text-muted-foreground">
              No data for selected period
            </div>
          )}
        </CardContent>
      </Card>

      {/* Top Products & Low Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Package className="w-5 h-5" />
              Top Selling Products
            </CardTitle>
            <CardDescription>Best performers in selected period</CardDescription>
          </CardHeader>
          <CardContent>
            {topProducts.length > 0 ? (
              <div className="space-y-4">
                {topProducts.map((product, index) => (
                  <div key={product.name} className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">
                        {index + 1}
                      </div>
                      <div>
                        <p className="font-medium">{product.name}</p>
                        <p className="text-sm text-muted-foreground">{product.quantity} units sold</p>
                      </div>
                    </div>
                    <p className="font-medium">{formatMoney(product.revenue)}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-center text-muted-foreground py-8">No sales data for selected period</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-destructive" />
              Low Stock Alerts
            </CardTitle>
            <CardDescription>Products that need restocking</CardDescription>
          </CardHeader>
          <CardContent>
            {lowStockProducts.length > 0 ? (
              <div className="space-y-4">
                {lowStockProducts.map((product) => (
                  <div key={product.id} className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{product.name}</p>
                      <p className="text-sm text-muted-foreground">{product.sku}</p>
                    </div>
                    <Badge variant="destructive">{product.stock} left</Badge>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-center text-muted-foreground py-8">All products are well stocked</p>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
