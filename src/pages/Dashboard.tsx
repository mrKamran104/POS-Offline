import { usePOS } from '@/contexts/POSContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DollarSign, TrendingUp, Package, Users } from 'lucide-react';

export default function Dashboard() {
  const { invoices, products, customers } = usePOS();

  const today = new Date().toDateString();
  const todaySales = invoices.filter(i => 
    new Date(i.createdAt).toDateString() === today && i.status === 'paid'
  );

  const totalRevenue = todaySales.reduce((sum, inv) => sum + inv.total, 0);
  const totalProfit = todaySales.reduce((sum, inv) => sum + inv.profit, 0);
  const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

  const stats = [
    {
      title: "Today's Sales",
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
      color: 'text-accent',
    },
    {
      title: 'Total Products',
      value: products.length,
      icon: Package,
      description: `${products.filter(p => p.stock < 10).length} low stock`,
      color: 'text-primary',
    },
    {
      title: 'Total Customers',
      value: customers.length,
      icon: Users,
      description: 'All time',
      color: 'text-accent',
    },
  ];

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Dashboard</h1>
        <p className="text-muted-foreground mt-1">Overview of your business</p>
      </div>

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

      <Card>
        <CardHeader>
          <CardTitle>Recent Transactions</CardTitle>
        </CardHeader>
        <CardContent>
          {invoices.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              No transactions yet. Create your first invoice from the POS page.
            </p>
          ) : (
            <div className="space-y-4">
              {invoices.slice(-5).reverse().map((invoice) => (
                <div
                  key={invoice.id}
                  className="flex items-center justify-between p-4 border border-border rounded-lg"
                >
                  <div>
                    <p className="font-medium">{invoice.invoiceNumber}</p>
                    <p className="text-sm text-muted-foreground">
                      {invoice.customerName}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium">${invoice.total.toFixed(2)}</p>
                    <p className="text-sm text-accent">
                      Profit: ${invoice.profit.toFixed(2)}
                    </p>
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

function cn(...classes: string[]) {
  return classes.filter(Boolean).join(' ');
}
