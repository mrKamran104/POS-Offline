import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { InvoiceDetailModal } from '@/components/InvoiceDetailModal';
import { Invoice } from '@/types/pos';
import { 
  DollarSign, 
  TrendingUp, 
  Package, 
  Users, 
  ShoppingCart, 
  AlertTriangle,
  Plus,
  BarChart3,
  ArrowRight,
  Clock,
  Receipt,
  AlertCircle
} from 'lucide-react';
import { format, isToday, isThisWeek, startOfWeek } from 'date-fns';
import { cn } from '@/lib/utils';

export default function Dashboard() {
  const navigate = useNavigate();
  const { invoices, products, customers } = usePOS();
  const { settings: invoiceSettings } = useInvoiceSettings();
  
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Today's metrics
  const todayInvoices = invoices.filter(i => isToday(new Date(i.createdAt)));
  const todayRevenue = todayInvoices.reduce((sum, inv) => sum + inv.total, 0);
  const todayProfit = todayInvoices.reduce((sum, inv) => sum + inv.profit, 0);
  
  // This week's metrics
  const weekStart = startOfWeek(new Date());
  const weekInvoices = invoices.filter(i => isThisWeek(new Date(i.createdAt), { weekStartsOn: 0 }));
  const weekRevenue = weekInvoices.reduce((sum, inv) => sum + inv.total, 0);

  // Stock alerts
  const lowStockProducts = products.filter(p => p.stock > 0 && p.stock < 10);
  const outOfStockProducts = products.filter(p => p.stock === 0);

  // Recent transactions (last 8)
  const recentInvoices = [...invoices].slice(0, 8);

  const handleTransactionClick = (invoice: Invoice) => {
    setSelectedInvoice(invoice);
    setModalOpen(true);
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground">Dashboard</h1>
          <p className="text-muted-foreground mt-1">
            Welcome back! Here's your daily overview.
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => navigate('/pos')} className="flex-1 sm:flex-none">
            <Plus className="w-4 h-4 mr-2" />
            New Invoice
          </Button>
          <Button variant="outline" onClick={() => navigate('/analytics')} className="flex-1 sm:flex-none">
            <BarChart3 className="w-4 h-4 mr-2" />
            Analytics
          </Button>
        </div>
      </div>

      {/* Stock Alerts */}
      {(outOfStockProducts.length > 0 || lowStockProducts.length > 0) && (
        <div className="space-y-3">
          {outOfStockProducts.length > 0 && (
            <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-xl flex items-start gap-3 animate-fade-in">
              <div className="w-10 h-10 rounded-full bg-destructive/20 flex items-center justify-center flex-shrink-0">
                <AlertCircle className="w-5 h-5 text-destructive" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-destructive">Out of Stock</p>
                <p className="text-sm text-muted-foreground truncate">
                  {outOfStockProducts.slice(0, 3).map(p => p.name).join(', ')}
                  {outOfStockProducts.length > 3 && ` +${outOfStockProducts.length - 3} more`}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => navigate('/products')}>
                View <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          )}
          {lowStockProducts.length > 0 && (
            <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-xl flex items-start gap-3 animate-fade-in">
              <div className="w-10 h-10 rounded-full bg-yellow-500/20 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-yellow-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-yellow-600">Low Stock Warning</p>
                <p className="text-sm text-muted-foreground">
                  {lowStockProducts.length} product(s) running low
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => navigate('/products')}>
                View <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Quick Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="hover:shadow-md transition-shadow">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-muted-foreground">Today's Sales</p>
                <p className="text-2xl lg:text-3xl font-bold text-foreground mt-1">
                  ${todayRevenue.toFixed(2)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {todayInvoices.length} transaction{todayInvoices.length !== 1 ? 's' : ''}
                </p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                <DollarSign className="w-6 h-6 text-primary" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-muted-foreground">Today's Profit</p>
                <p className="text-2xl lg:text-3xl font-bold text-green-600 mt-1">
                  ${todayProfit.toFixed(2)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {todayRevenue > 0 ? ((todayProfit / todayRevenue) * 100).toFixed(1) : 0}% margin
                </p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-green-500/10 flex items-center justify-center">
                <TrendingUp className="w-6 h-6 text-green-600" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-muted-foreground">This Week</p>
                <p className="text-2xl lg:text-3xl font-bold text-foreground mt-1">
                  ${weekRevenue.toFixed(2)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {weekInvoices.length} invoice{weekInvoices.length !== 1 ? 's' : ''}
                </p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 flex items-center justify-center">
                <Receipt className="w-6 h-6 text-blue-600" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-muted-foreground">Products</p>
                <p className="text-2xl lg:text-3xl font-bold text-foreground mt-1">
                  {products.length}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {customers.length} customer{customers.length !== 1 ? 's' : ''}
                </p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-purple-500/10 flex items-center justify-center">
                <Package className="w-6 h-6 text-purple-600" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Transactions */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between pb-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Clock className="w-5 h-5" />
                Recent Transactions
              </CardTitle>
              <CardDescription>Click to view details and print</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/invoices')}>
              View All <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {recentInvoices.length === 0 ? (
              <div className="text-center py-12">
                <ShoppingCart className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
                <p className="text-muted-foreground">No transactions yet</p>
                <Button className="mt-4" onClick={() => navigate('/pos')}>
                  Create First Invoice
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {recentInvoices.map((invoice) => (
                  <div
                    key={invoice.id}
                    onClick={() => handleTransactionClick(invoice)}
                    className={cn(
                      "flex items-center justify-between p-4 rounded-xl border cursor-pointer",
                      "hover:bg-accent/50 hover:border-primary/30 transition-all duration-200",
                      "group"
                    )}
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center group-hover:bg-primary/20 transition-colors">
                        <ShoppingCart className="w-5 h-5 text-primary" />
                      </div>
                      <div>
                        <p className="font-medium text-foreground">{invoice.invoiceNumber}</p>
                        <p className="text-sm text-muted-foreground">
                          {invoice.customerName} • {format(new Date(invoice.createdAt), 'MMM d, HH:mm')}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold">${invoice.total.toFixed(2)}</p>
                      <p className="text-xs text-green-600">+${invoice.profit.toFixed(2)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Quick Stats Sidebar */}
        <div className="space-y-6">
          {/* Inventory Overview */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Package className="w-4 h-4" />
                Inventory Overview
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Total Products</span>
                <Badge variant="secondary">{products.length}</Badge>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">In Stock</span>
                <Badge variant="default" className="bg-green-500">
                  {products.filter(p => p.stock > 10).length}
                </Badge>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Low Stock</span>
                <Badge variant="outline" className="border-yellow-500 text-yellow-600">
                  {lowStockProducts.length}
                </Badge>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Out of Stock</span>
                <Badge variant="destructive">{outOfStockProducts.length}</Badge>
              </div>
              <div className="pt-2 border-t">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-medium">Inventory Value</span>
                  <span className="font-semibold">
                    ${products.reduce((sum, p) => sum + (p.costPrice * p.stock), 0).toFixed(2)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Customers */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Users className="w-4 h-4" />
                Customers
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-center py-4">
                <p className="text-3xl font-bold">{customers.length}</p>
                <p className="text-sm text-muted-foreground mt-1">Registered customers</p>
              </div>
              <Button variant="outline" className="w-full" onClick={() => navigate('/customers')}>
                Manage Customers
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Invoice Detail Modal */}
      <InvoiceDetailModal
        invoice={selectedInvoice}
        settings={invoiceSettings}
        open={modalOpen}
        onOpenChange={setModalOpen}
      />
    </div>
  );
}
