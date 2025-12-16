import { usePOS } from '@/contexts/POSContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DollarSign, TrendingUp, Package, Users, ShoppingCart, AlertTriangle } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

export default function Dashboard() {
  const { invoices, products, customers } = usePOS();

  const today = new Date().toDateString();
  const todaySales = invoices.filter(i => 
    new Date(i.createdAt).toDateString() === today && i.status !== 'refunded'
  );

  const totalRevenue = todaySales.reduce((sum, inv) => sum + inv.total, 0);
  const totalProfit = todaySales.reduce((sum, inv) => sum + inv.profit, 0);
  const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

  const allTimeRevenue = invoices
    .filter(i => i.status !== 'refunded')
    .reduce((sum, inv) => sum + inv.total, 0);
  
  const lowStockProducts = products.filter(p => p.stock < 10);
  const outOfStockProducts = products.filter(p => p.stock === 0);

  const stats = [
    {
      title: "Today's Revenue",
      value: `$${totalRevenue.toFixed(2)}`,
      icon: DollarSign,
      description: `${todaySales.length} transactions`,
      color: 'text-primary',
    },
    {
      title: "Today's Profit",
      value: `$${totalProfit.toFixed(2)}`,
      icon: TrendingUp,
      description: `${profitMargin.toFixed(1)}% margin`,
      color: 'text-green-500',
    },
    {
      title: 'Total Products',
      value: products.length,
      icon: Package,
      description: `${lowStockProducts.length} low stock`,
      color: lowStockProducts.length > 0 ? 'text-yellow-500' : 'text-primary',
    },
    {
      title: 'Total Customers',
      value: customers.length,
      icon: Users,
      description: 'Registered customers',
      color: 'text-accent',
    },
  ];

  const recentInvoices = [...invoices].slice(0, 5);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid': return 'bg-green-500/10 text-green-500 border-green-500/20';
      case 'pending': return 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20';
      case 'partial-return': return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
      case 'refunded': return 'bg-red-500/10 text-red-500 border-red-500/20';
      default: return 'bg-muted text-muted-foreground';
    }
  };

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Dashboard</h1>
        <p className="text-muted-foreground mt-1">Overview of your business performance</p>
      </div>

      {/* Alerts */}
      {(outOfStockProducts.length > 0 || lowStockProducts.length > 0) && (
        <div className="mb-6 space-y-2">
          {outOfStockProducts.length > 0 && (
            <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-lg flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-destructive flex-shrink-0" />
              <div>
                <p className="font-medium text-destructive">Out of Stock Alert</p>
                <p className="text-sm text-muted-foreground">
                  {outOfStockProducts.map(p => p.name).join(', ')} are out of stock
                </p>
              </div>
            </div>
          )}
          {lowStockProducts.length > 0 && outOfStockProducts.length === 0 && (
            <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-lg flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-yellow-500 flex-shrink-0" />
              <div>
                <p className="font-medium text-yellow-600">Low Stock Warning</p>
                <p className="text-sm text-muted-foreground">
                  {lowStockProducts.length} product(s) have less than 10 units in stock
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.title}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">
                  {stat.title}
                </CardTitle>
                <Icon className={cn('h-4 w-4', stat.color)} />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stat.value}</div>
                <p className="text-xs text-muted-foreground mt-1">
                  {stat.description}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="w-5 h-5" />
              All-Time Revenue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">${allTimeRevenue.toFixed(2)}</p>
            <p className="text-sm text-muted-foreground mt-1">
              From {invoices.filter(i => i.status !== 'refunded').length} total transactions
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5" />
              Average Order Value
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">
              ${invoices.length > 0 
                ? (allTimeRevenue / invoices.filter(i => i.status !== 'refunded').length).toFixed(2)
                : '0.00'}
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              Per transaction average
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Package className="w-5 h-5" />
              Inventory Value
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">
              ${products.reduce((sum, p) => sum + (p.costPrice * p.stock), 0).toFixed(2)}
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              {products.reduce((sum, p) => sum + p.stock, 0)} total items in stock
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Recent Transactions */}
      <Card>
        <CardHeader>
          <CardTitle>Recent Transactions</CardTitle>
          <CardDescription>Latest sales activity</CardDescription>
        </CardHeader>
        <CardContent>
          {recentInvoices.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              No transactions yet. Create your first invoice from the POS page.
            </p>
          ) : (
            <div className="space-y-3">
              {recentInvoices.map((invoice) => (
                <div
                  key={invoice.id}
                  className="flex items-center justify-between p-4 border border-border rounded-lg hover:bg-accent/50 transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                      <ShoppingCart className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <p className="font-medium">{invoice.invoiceNumber}</p>
                      <p className="text-sm text-muted-foreground">
                        {invoice.customerName} • {format(new Date(invoice.createdAt), 'MMM d, HH:mm')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <Badge variant="outline" className={getStatusColor(invoice.status)}>
                      {invoice.status}
                    </Badge>
                    <div className="text-right">
                      <p className="font-medium">${invoice.total.toFixed(2)}</p>
                      <p className="text-xs text-green-500">
                        +${invoice.profit.toFixed(2)} profit
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
