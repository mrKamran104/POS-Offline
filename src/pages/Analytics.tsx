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
import { printA4Report, SalesReportData } from '@/lib/print';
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
import { format, startOfDay, endOfDay, subDays, startOfMonth, endOfMonth, isWithinInterval, parseISO } from 'date-fns';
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
  
  const [dateRange, setDateRange] = useState<'today' | 'week' | 'month' | 'custom'>('month');
  const [customStart, setCustomStart] = useState(format(subDays(new Date(), 30), 'yyyy-MM-dd'));
  const [customEnd, setCustomEnd] = useState(format(new Date(), 'yyyy-MM-dd'));

  const dateFilter = useMemo(() => {
    const now = new Date();
    switch (dateRange) {
      case 'today':
        return { start: startOfDay(now), end: endOfDay(now) };
      case 'week':
        return { start: startOfDay(subDays(now, 7)), end: endOfDay(now) };
      case 'month':
        return { start: startOfMonth(now), end: endOfMonth(now) };
      case 'custom':
        return { start: startOfDay(parseISO(customStart)), end: endOfDay(parseISO(customEnd)) };
    }
  }, [dateRange, customStart, customEnd]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      const invDate = new Date(inv.createdAt);
      return isWithinInterval(invDate, dateFilter);
    });
  }, [invoices, dateFilter]);

  const filteredReturns = useMemo(() => {
    return returns.filter(ret => {
      const retDate = new Date(ret.createdAt);
      return isWithinInterval(retDate, dateFilter);
    });
  }, [returns, dateFilter]);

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

    const periodLength = dateFilter.end.getTime() - dateFilter.start.getTime();
    const prevStart = new Date(dateFilter.start.getTime() - periodLength);
    const prevEnd = new Date(dateFilter.start.getTime() - 1);

    const prevInvoices = invoices.filter(inv => {
      const invDate = new Date(inv.createdAt);
      return isWithinInterval(invDate, { start: prevStart, end: prevEnd });
    });
    const prevReturns = returns.filter(ret => {
      const retDate = new Date(ret.createdAt);
      return isWithinInterval(retDate, { start: prevStart, end: prevEnd });
    });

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
  }, [filteredInvoices, filteredReturns, dateFilter, invoices, returns]);

  // Sales trend data
  const salesTrendData = useMemo(() => {
    const groupedByDate: Record<string, { revenue: number; profit: number; transactions: number; returns: number }> = {};

    filteredInvoices.forEach(inv => {
      const date = format(new Date(inv.createdAt), 'MMM dd');
      if (!groupedByDate[date]) {
        groupedByDate[date] = { revenue: 0, profit: 0, transactions: 0, returns: 0 };
      }
      groupedByDate[date].revenue += inv.total;
      groupedByDate[date].profit += inv.profit;
      groupedByDate[date].transactions += 1;
    });

    filteredReturns.forEach(ret => {
      const date = format(new Date(ret.createdAt), 'MMM dd');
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
  }, [filteredInvoices, filteredReturns]);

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
  const lowStockProducts = products.filter(p => p.stock < 10).slice(0, 5);

  const periodLabel = useMemo(() => {
    if (dateRange === 'custom') {
      return `${format(parseISO(customStart), 'dd MMM yyyy')} — ${format(parseISO(customEnd), 'dd MMM yyyy')}`;
    }
    if (dateRange === 'today') return format(new Date(), 'dd MMM yyyy');
    if (dateRange === 'week') return `Last 7 days · ${format(dateFilter.start, 'dd MMM')} — ${format(dateFilter.end, 'dd MMM yyyy')}`;
    return format(dateFilter.start, 'MMMM yyyy');
  }, [dateRange, customStart, customEnd, dateFilter]);

  const handlePrintReport = () => {
    const report: SalesReportData = {
      periodLabel,
      generatedAt: format(new Date(), 'PPpp'),
      grossRevenue: metrics.grossRevenue,
      totalRevenue: metrics.totalRevenue,
      totalProfit: metrics.totalProfit,
      totalRefunds: metrics.totalRefunds,
      totalTransactions: metrics.totalTransactions,
      totalReturns: metrics.totalReturns,
      itemsSold: metrics.itemsSold - metrics.itemsReturned,
      invoices: filteredInvoices.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        date: format(new Date(inv.createdAt), 'dd MMM yyyy HH:mm'),
        customerName: inv.customerName,
        itemCount: inv.items.length,
        total: inv.total,
      })),
      topProducts,
    };
    printA4Report(report, settings, logoUrl);
  };

  return (
    <div className="p-4 md:p-8">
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
            <div className="text-2xl font-bold">${metrics.totalRevenue.toFixed(2)}</div>
            {metrics.totalRefunds > 0 && (
              <p className="text-xs text-orange-600 mt-1">-${metrics.totalRefunds.toFixed(2)} returns</p>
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
            <div className="text-2xl font-bold">${metrics.totalProfit.toFixed(2)}</div>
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
              Avg: ${metrics.avgTransactionValue.toFixed(2)}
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
                    <p className="font-medium">${product.revenue.toFixed(2)}</p>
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
    </div>
  );
}
