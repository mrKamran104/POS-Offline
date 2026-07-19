import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import {
  getNetSales,
  getNetProfit,
  getItemsSoldCount,
  getItemsReturnedCount,
  getReturnAmount,
  getGrossSales,
} from '@/lib/metrics';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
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
import { InvoiceDetailModal } from '@/components/InvoiceDetailModal';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { Invoice } from '@/types/pos';
import {
  Package,
  Users,
  ShoppingCart,
  AlertTriangle,
  Plus,
  BarChart3,
  LayoutDashboard,
  Receipt,
  AlertCircle,
  RotateCcw,
  Truck,
  PackagePlus,
  Wallet,
  CalendarCheck,
  FileText,
} from 'lucide-react';
import { cn } from '@/lib/utils';

function Kpi({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'good' | 'warn' | 'danger' | 'primary';
}) {
  const toneClass =
    tone === 'good'
      ? 'text-emerald-600'
      : tone === 'warn'
        ? 'text-amber-600'
        : tone === 'danger'
          ? 'text-destructive'
          : tone === 'primary'
            ? 'text-primary'
            : 'text-foreground';

  return (
    <div className="rounded-md border border-border bg-card px-3 py-2.5 min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground truncate">
        {label}
      </p>
      <p className={cn('text-lg md:text-xl font-black tabular-nums leading-tight mt-0.5 truncate', toneClass)}>
        {value}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{hint}</p>}
    </div>
  );
}

function Panel({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('rounded-md border border-border bg-card overflow-hidden flex flex-col min-h-0', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">{title}</h2>
        {action}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

function QuickBtn({
  label,
  icon: Icon,
  onClick,
}: {
  label: string;
  icon: typeof ShoppingCart;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-9 justify-start gap-2 border-primary/20 hover:bg-primary/10 hover:text-primary font-semibold"
      onClick={onClick}
    >
      <Icon className="h-4 w-4 text-primary shrink-0" />
      <span className="truncate">{label}</span>
    </Button>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { invoices, returns, products, customers, purchases, suppliers } = usePOS();
  const { settings: invoiceSettings, logoUrl } = usePrintAssets();
  const {
    formatMoney,
    formatDate,
    isToday,
    isThisWeek,
    isLowStock,
    isHealthyStock,
    todayKey,
    enableDayClose,
  } = useShopLocale();
  const { canViewProfit, canAccessPage } = usePermissions();

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const todayInvoices = useMemo(
    () => invoices.filter((i) => isToday(i.createdAt)),
    [invoices, isToday]
  );
  const todayReturns = useMemo(
    () => returns.filter((r) => isToday(r.createdAt)),
    [returns, isToday]
  );
  const weekInvoices = useMemo(
    () => invoices.filter((i) => isThisWeek(i.createdAt)),
    [invoices, isThisWeek]
  );
  const weekReturns = useMemo(
    () => returns.filter((r) => isThisWeek(r.createdAt)),
    [returns, isThisWeek]
  );
  const todayPurchases = useMemo(
    () => purchases.filter((p) => isToday(p.createdAt)),
    [purchases, isToday]
  );

  const todayGross = getGrossSales(todayInvoices);
  const todayRevenue = getNetSales(todayInvoices, todayReturns);
  const todayProfit = getNetProfit(todayInvoices, todayReturns);
  const todayItemsSold = getItemsSoldCount(todayInvoices);
  const todayItemsReturned = getItemsReturnedCount(todayReturns);
  const todayRefundAmount = getReturnAmount(todayReturns);
  const weekRevenue = getNetSales(weekInvoices, weekReturns);
  const todayPurchaseTotal = todayPurchases.reduce((s, p) => s + p.total, 0);

  const lowStockProducts = products.filter((p) => isLowStock(p.stock));
  const outOfStockProducts = products.filter((p) => p.stock === 0);
  const inventoryValue = products.reduce((sum, p) => sum + p.costPrice * p.stock, 0);

  const todayBills = useMemo(
    () =>
      [...todayInvoices].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    [todayInvoices]
  );

  const recentActivity = useMemo(() => {
    const sales = invoices.map((inv) => ({
      type: 'sale' as const,
      id: inv.id,
      number: inv.invoiceNumber,
      customerName: inv.customerName,
      amount: inv.total,
      profit: inv.profit,
      createdAt: inv.createdAt,
      data: inv,
    }));
    const refunds = returns.map((ret) => ({
      type: 'return' as const,
      id: ret.id,
      number: ret.returnNumber,
      customerName: ret.customerName,
      amount: ret.total,
      profit: ret.profitReversed,
      createdAt: ret.createdAt,
      data: ret,
    }));
    return [...sales, ...refunds]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 12);
  }, [invoices, returns]);

  return (
    <PageShell className="space-y-3 !p-3">
      <PageTitleBar
        title="Dashboard"
        icon={LayoutDashboard}
        subtitle={`Summary · ${todayKey()} · Shop overview`}
        actions={
          <>
            {canAccessPage('pos') && (
              <Button size="sm" onClick={() => navigate('/pos')}>
                <Plus className="w-4 h-4 mr-1" />
                New Sale
              </Button>
            )}
            {canAccessPage('analytics') && (
              <Button size="sm" variant="outline" onClick={() => navigate('/analytics')}>
                <BarChart3 className="w-4 h-4 mr-1" />
                Report
              </Button>
            )}
          </>
        }
      />

      {/* Compact alerts */}
      {(outOfStockProducts.length > 0 || lowStockProducts.length > 0) && (
        <div className="flex flex-col sm:flex-row gap-2">
          {outOfStockProducts.length > 0 && (
            <button
              type="button"
              onClick={() => navigate('/products')}
              className="flex-1 flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-left text-sm hover:bg-destructive/15"
            >
              <AlertCircle className="h-4 w-4 text-destructive shrink-0" />
              <span className="min-w-0">
                <span className="font-bold text-destructive">Out of stock: </span>
                <span className="text-muted-foreground">
                  {outOfStockProducts
                    .slice(0, 3)
                    .map((p) => p.name)
                    .join(', ')}
                  {outOfStockProducts.length > 3 ? ` +${outOfStockProducts.length - 3}` : ''}
                </span>
              </span>
            </button>
          )}
          {lowStockProducts.length > 0 && (
            <button
              type="button"
              onClick={() => navigate('/products')}
              className="flex-1 flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-left text-sm hover:bg-amber-500/15"
            >
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                <span className="font-bold text-amber-700 dark:text-amber-500">Low stock: </span>
                <span className="text-muted-foreground">{lowStockProducts.length} item(s)</span>
              </span>
            </button>
          )}
        </div>
      )}

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
        <Kpi
          label="Today Net Sales"
          value={formatMoney(todayRevenue)}
          hint={`${todayInvoices.length} bills · Gross ${formatMoney(todayGross)}`}
          tone="primary"
        />
        {canViewProfit && (
          <Kpi
            label="Today Net Profit"
            value={formatMoney(todayProfit)}
            hint={`${Math.max(0, todayItemsSold - todayItemsReturned)} net items`}
            tone="good"
          />
        )}
        <Kpi
          label="Today Returns"
          value={formatMoney(todayRefundAmount)}
          hint={`${todayReturns.length} return(s)`}
          tone={todayRefundAmount > 0 ? 'warn' : 'default'}
        />
        <Kpi
          label="This Week"
          value={formatMoney(weekRevenue)}
          hint={`${weekInvoices.length} invoices`}
        />
        <Kpi
          label="Stock In Today"
          value={formatMoney(todayPurchaseTotal)}
          hint={`${todayPurchases.length} purchase(s)`}
        />
        <Kpi
          label="Masters"
          value={String(products.length)}
          hint={`${customers.length} cust · ${suppliers.length} supp`}
        />
      </div>

      {/* Quick launch */}
      <Panel title="Quick launch">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1.5 p-2">
          {canAccessPage('pos') && (
            <QuickBtn label="POS Sale" icon={ShoppingCart} onClick={() => navigate('/pos')} />
          )}
          {canAccessPage('invoices') && (
            <QuickBtn label="Sale Register" icon={FileText} onClick={() => navigate('/invoices')} />
          )}
          {canAccessPage('returns') && (
            <QuickBtn label="Sale Return" icon={RotateCcw} onClick={() => navigate('/returns')} />
          )}
          {canAccessPage('customers') && (
            <QuickBtn label="Customers" icon={Users} onClick={() => navigate('/customers')} />
          )}
          {canAccessPage('products') && (
            <QuickBtn label="Items" icon={Package} onClick={() => navigate('/products')} />
          )}
          {canAccessPage('purchases') && (
            <QuickBtn label="Stock In" icon={PackagePlus} onClick={() => navigate('/purchases')} />
          )}
          {canAccessPage('suppliers') && (
            <QuickBtn label="Suppliers" icon={Truck} onClick={() => navigate('/suppliers')} />
          )}
          {canAccessPage('credit') && (
            <QuickBtn label="Credit" icon={Wallet} onClick={() => navigate('/credit')} />
          )}
          {enableDayClose && canAccessPage('dayClose') && (
            <QuickBtn label="Day Close" icon={CalendarCheck} onClick={() => navigate('/day-close')} />
          )}
          {canAccessPage('analytics') && (
            <QuickBtn label="Sales Report" icon={BarChart3} onClick={() => navigate('/analytics')} />
          )}
        </div>
      </Panel>

      {/* Bills + stock */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.4fr_1fr] gap-2 min-h-[280px]">
        <Panel
          title="Today's sale bills"
          action={
            canAccessPage('invoices') ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-primary"
                onClick={() => navigate('/invoices')}
              >
                Register
              </Button>
            ) : undefined
          }
          className="min-h-[280px]"
        >
          <div className="max-h-[360px] overflow-auto">
            {todayBills.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-2">
                <Receipt className="h-8 w-8 opacity-40" />
                <p className="text-sm">No sales today</p>
                {canAccessPage('pos') && (
                  <Button size="sm" onClick={() => navigate('/pos')}>
                    Open POS
                  </Button>
                )}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="h-8 text-xs">Bill #</TableHead>
                    <TableHead className="h-8 text-xs">Customer</TableHead>
                    <TableHead className="h-8 text-xs text-right">Amount</TableHead>
                    {canViewProfit && (
                      <TableHead className="h-8 text-xs text-right hidden sm:table-cell">Profit</TableHead>
                    )}
                    <TableHead className="h-8 text-xs hidden md:table-cell">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {todayBills.map((inv) => (
                    <TableRow
                      key={inv.id}
                      className="cursor-pointer text-sm"
                      onClick={() => {
                        setSelectedInvoice(inv);
                        setModalOpen(true);
                      }}
                    >
                      <TableCell className="py-1.5 font-mono text-xs font-semibold">
                        {inv.invoiceNumber}
                      </TableCell>
                      <TableCell className="py-1.5 truncate max-w-[120px]">{inv.customerName}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(inv.total)}
                      </TableCell>
                      {canViewProfit && (
                        <TableCell className="py-1.5 text-right tabular-nums text-emerald-600 hidden sm:table-cell">
                          {formatMoney(inv.profit)}
                        </TableCell>
                      )}
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden md:table-cell">
                        {formatDate(inv.createdAt, 'time')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </Panel>

        <div className="flex flex-col gap-2 min-h-0">
          <Panel title="Inventory snapshot">
            <div className="p-3 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Total items</span>
                <span className="font-bold tabular-nums">{products.length}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Healthy stock</span>
                <Badge className="bg-emerald-600 hover:bg-emerald-600">
                  {products.filter((p) => isHealthyStock(p.stock)).length}
                </Badge>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Low stock</span>
                <Badge variant="outline" className="border-amber-500 text-amber-700">
                  {lowStockProducts.length}
                </Badge>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Out of stock</span>
                <Badge variant="destructive">{outOfStockProducts.length}</Badge>
              </div>
              <div className="flex justify-between gap-2 border-t pt-2">
                <span className="font-semibold">Stock value (trade)</span>
                <span className="font-bold tabular-nums">{formatMoney(inventoryValue)}</span>
              </div>
              {canAccessPage('products') && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full mt-1"
                  onClick={() => navigate('/products')}
                >
                  Open Item Master
                </Button>
              )}
            </div>
          </Panel>

          <Panel
            title="Recent activity"
            action={
              canAccessPage('invoices') ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs text-primary"
                  onClick={() => navigate('/invoices')}
                >
                  All
                </Button>
              ) : undefined
            }
            className="flex-1 min-h-[140px]"
          >
            <div className="max-h-[200px] overflow-auto">
              {recentActivity.length === 0 ? (
                <p className="text-center text-sm text-muted-foreground py-8">No activity yet</p>
              ) : (
                <Table>
                  <TableBody>
                    {recentActivity.map((a) => (
                      <TableRow
                        key={`${a.type}-${a.id}`}
                        className={cn('text-sm', a.type === 'sale' && 'cursor-pointer')}
                        onClick={() => {
                          if (a.type === 'sale') {
                            setSelectedInvoice(a.data as Invoice);
                            setModalOpen(true);
                          }
                        }}
                      >
                        <TableCell className="py-1.5 w-8">
                          {a.type === 'sale' ? (
                            <ShoppingCart className="h-3.5 w-3.5 text-primary" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5 text-amber-600" />
                          )}
                        </TableCell>
                        <TableCell className="py-1.5">
                          <div className="font-mono text-xs font-semibold">{a.number}</div>
                          <div className="text-[10px] text-muted-foreground truncate max-w-[140px]">
                            {a.customerName}
                          </div>
                        </TableCell>
                        <TableCell className="py-1.5 text-right">
                          <div
                            className={cn(
                              'font-semibold tabular-nums text-xs',
                              a.type === 'return' && 'text-amber-600'
                            )}
                          >
                            {a.type === 'return' ? '-' : ''}
                            {formatMoney(a.amount)}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {formatDate(a.createdAt, 'short')}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <InvoiceDetailModal
        invoice={selectedInvoice}
        settings={invoiceSettings}
        logoUrl={logoUrl}
        open={modalOpen}
        onOpenChange={setModalOpen}
      />
    </PageShell>
  );
}
