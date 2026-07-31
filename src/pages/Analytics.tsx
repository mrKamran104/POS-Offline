import { useState, useMemo, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { Input } from '@/components/ui/input';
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
import { renderA4ReportHtml, SalesReportData, buildSimpleA4TableHtml } from '@/lib/print';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { Eye, BarChart3, Loader2, Download, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { useToast } from '@/hooks/use-toast';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { formatLooseStockDisplay, formatSaleQtyLabel, formatStripTabStockDisplay, type SaleUnit } from '@/lib/looseStock';
import { getEditionShopFallback } from '@/lib/branding';

type DateRange = 'today' | 'week' | 'month' | 'custom';
type TabId = 'trend' | 'products' | 'bills' | 'returns' | 'compare';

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
  quantityTablets: number;
  pack: number;
  unit: string;
  revenue: number;
}

interface AnalyticsLowStock {
  id: string;
  name: string;
  sku?: string;
  stock: number;
  looseQty?: number;
  unitsPerPack?: number;
  reorderLevel?: number | null;
}

/** Strip-sold products are aggregated in tablets — re-expand to `N Str + M Tab`. */
function formatTopProductQty(p: AnalyticsTopProduct): string {
  const tablets = p.quantityTablets ?? p.quantity;
  if (!p.pack || p.pack <= 1) {
    return `${Math.round(tablets * 100) / 100}`;
  }
  const strips = Math.floor(tablets / p.pack);
  const loose = Math.round((tablets - strips * p.pack) * 100) / 100;
  return formatLooseStockDisplay(strips, loose, p.pack, p.unit || 'Tab');
}

interface AnalyticsBillItem {
  productId: string;
  productName: string;
  quantity: number;
  saleUnit?: SaleUnit | string;
  unitsPerPack?: number;
  total: number;
}

function formatAnalyticsLineQty(it: {
  quantity?: number;
  saleUnit?: SaleUnit | string;
  unitsPerPack?: number;
}): string {
  const qty = Number(it.quantity) || 0;
  const pack = Number(it.unitsPerPack) || 0;
  const unit = (it.saleUnit === 'loose' ? 'loose' : 'strip') as SaleUnit;
  if (pack > 1) return formatSaleQtyLabel(qty, unit, pack);
  return String(qty);
}

interface AnalyticsBill {
  id: string;
  invoiceNumber: string;
  createdAt: string;
  customerName: string;
  salesman?: string;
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
  lowStock?: AnalyticsLowStock[];
  bills: AnalyticsBill[];
  billsTotal?: number;
  billsTruncated?: boolean;
  billLimit?: number;
}

interface SaleReturnItem {
  productName?: string;
  quantity?: number;
  total?: number;
  sellingPrice?: number;
  saleUnit?: SaleUnit | string;
  unitsPerPack?: number;
}

interface SaleReturnRow {
  id: string;
  returnNumber: string;
  invoiceNumber: string;
  customerName: string;
  itemCount: number;
  items: SaleReturnItem[];
  total: number;
  notes: string;
  createdAt: string;
}

interface SaleReturnsData {
  from: string | null;
  to: string | null;
  rows: SaleReturnRow[];
  totals: { count: number; total: number; qty: number };
}

type CompareDay = {
  day: string;
  sales: number;
  discounts?: number;
  saleReturns: number;
  purchases: number;
  purchaseReturns: number;
  netSales: number;
  netPurchases: number;
};

type CompareData = {
  from: string | null;
  to: string | null;
  summary: {
    salesTotal: number;
    discountsTotal?: number;
    saleReturnsTotal: number;
    netSales: number;
    salesCount: number;
    saleReturnsCount: number;
    purchasesTotal: number;
    purchaseReturnsTotal: number;
    netPurchases: number;
    purchasesCount: number;
    purchaseReturnsCount: number;
  };
  days: CompareDay[];
};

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

const TABS: { id: TabId; label: string }[] = [
  { id: 'trend', label: 'Day-wise' },
  { id: 'products', label: 'Top Items' },
  { id: 'bills', label: 'Bill List' },
  { id: 'returns', label: 'Sale Returns' },
  { id: 'compare', label: 'Sale vs Purchase' },
];

function parseTab(raw: string | null, allowCompare = true): TabId {
  if (raw === 'products' || raw === 'bills' || raw === 'returns' || raw === 'trend') {
    return raw;
  }
  if (raw === 'compare' && allowCompare) return 'compare';
  return 'trend';
}

export default function Analytics() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { settings, logoUrl } = usePrintAssets();
  const { canViewProfit } = usePermissions();
  const { toast } = useToast();
  const { formatMoney, formatDate, nowParts, todayKey, subDaysFromKey, timezone, enablePurchases, shopType } =
    useShopLocale();

  const [dateRange, setDateRange] = useState<DateRange>('month');
  const [customStart, setCustomStart] = useState(() => subDaysFromKey(todayKey(), 30));
  const [customEnd, setCustomEnd] = useState(() => todayKey());
  const [activeTab, setActiveTab] = useState<TabId>(() =>
    parseTab(searchParams.get('tab'), true)
  );
  const [data, setData] = useState<AnalyticsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saleReturns, setSaleReturns] = useState<SaleReturnsData | null>(null);
  const [returnsLoading, setReturnsLoading] = useState(false);
  const [compare, setCompare] = useState<CompareData | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewTitle, setPreviewTitle] = useState('Sales Report');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const t = parseTab(searchParams.get('tab'), enablePurchases);
    setActiveTab(t);
  }, [searchParams, enablePurchases]);

  useEffect(() => {
    if (!enablePurchases && activeTab === 'compare') {
      setTab('trend');
    }
    // Only bounce when purchases flag flips off while on compare.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enablePurchases]);

  const visibleTabs = useMemo(
    () => TABS.filter((t) => t.id !== 'compare' || enablePurchases),
    [enablePurchases]
  );

  const setTab = (id: TabId) => {
    setActiveTab(id);
    const next = new URLSearchParams(searchParams);
    if (id === 'trend') next.delete('tab');
    else next.set('tab', id);
    setSearchParams(next, { replace: true });
  };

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
    setSelectedBillId(null);
    api
      .getAnalyticsSummary({ ...range, tz: timezone, billLimit: 2000 })
      .then((res: AnalyticsSummaryResponse) => {
        if (!cancelled) setData(res);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast({ title: getErrorMessage(error, 'Failed to load analytics'), variant: 'destructive' });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, range.prevFrom, range.prevTo, refreshKey, timezone]);

  useEffect(() => {
    let cancelled = false;
    setReturnsLoading(true);
    setSelectedReturnId(null);
    api
      .getSaleReturnsReport({ from: range.from, to: range.to, tz: timezone })
      .then((res: SaleReturnsData) => {
        if (!cancelled) setSaleReturns(res);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast({
            title: 'Failed to load sale returns',
            description: getErrorMessage(error),
            variant: 'destructive',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setReturnsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, refreshKey, timezone]);

  useEffect(() => {
    if (activeTab !== 'compare' || !enablePurchases) return;
    let cancelled = false;
    setCompareLoading(true);
    api
      .getSalePurchaseReport({ from: range.from, to: range.to, tz: timezone })
      .then((res: CompareData) => {
        if (!cancelled) setCompare(res);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast({
            title: 'Failed to load sale vs purchase',
            description: getErrorMessage(error),
            variant: 'destructive',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setCompareLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, enablePurchases, range.from, range.to, refreshKey, timezone]);

  const showProfit = canViewProfit && (data ? data.showProfit : true);
  const metrics = data?.metrics ?? EMPTY_METRICS;
  const salesTrendData = useMemo(
    () =>
      (data?.trend ?? []).map((row) => ({
        dateKey: row.key,
        date: formatDate(row.key, 'date'),
        revenue: row.revenue,
        profit: row.profit,
        transactions: row.transactions,
        returns: row.returns,
      })),
    [data, formatDate]
  );
  const topProducts = data?.topProducts ?? [];
  const lowStock = data?.lowStock ?? [];
  const periodBills = data?.bills ?? [];
  const selectedBill = periodBills.find((b) => b.id === selectedBillId) || null;
  const selectedReturn = saleReturns?.rows.find((r) => r.id === selectedReturnId) || null;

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

  const handlePreview = () => {
    if (activeTab === 'returns' && saleReturns) {
      setPreviewTitle('Sale Returns Report');
      setPreviewHtml(
        buildSimpleA4TableHtml({
          title: 'Sale Returns Report',
          subtitle: `${periodLabel} · ${saleReturns.totals.count} returns · ${formatMoney(saleReturns.totals.total)}`,
          shopName: settings?.companyName || getEditionShopFallback(shopType),
          columns: [
            { key: 'returnNumber', label: 'Return #' },
            { key: 'invoiceNumber', label: 'Invoice #' },
            { key: 'customerName', label: 'Customer' },
            { key: 'itemCount', label: 'Lines', align: 'right' },
            { key: 'total', label: 'Total', align: 'right' },
            { key: 'createdAt', label: 'Date' },
          ],
          rows: saleReturns.rows.map((r) => ({
            returnNumber: r.returnNumber,
            invoiceNumber: r.invoiceNumber || '—',
            customerName: r.customerName || '—',
            itemCount: r.itemCount,
            total: formatMoney(r.total),
            createdAt: formatDate(r.createdAt, 'short'),
          })),
          sections:
            selectedReturn && selectedReturn.items?.length
              ? [
                  {
                    title: `Lines · ${selectedReturn.returnNumber}`,
                    columns: [
                      { key: 'name', label: 'Item' },
                      { key: 'qty', label: 'Qty', align: 'right' },
                      { key: 'total', label: 'Total', align: 'right' },
                    ],
                    rows: selectedReturn.items.map((it) => ({
                      name: it.productName || '—',
                      qty: formatAnalyticsLineQty(it),
                      total: formatMoney(it.total ?? 0),
                    })),
                  },
                ]
              : undefined,
          footerNote: `Qty returned ${saleReturns.totals.qty}`,
        })
      );
      setPreviewOpen(true);
      return;
    }

    if (activeTab === 'compare' && enablePurchases && compare) {
      setPreviewTitle('Sale vs Purchase');
      setPreviewHtml(
        buildSimpleA4TableHtml({
          title: 'Sale vs Purchase',
          subtitle: `${periodLabel} · Net sales ${formatMoney(compare.summary.netSales)} · Discounts ${formatMoney(compare.summary.discountsTotal || 0)} · Net purchases ${formatMoney(compare.summary.netPurchases)}`,
          shopName: settings?.companyName || getEditionShopFallback(shopType),
          columns: [
            { key: 'day', label: 'Date' },
            { key: 'sales', label: 'Sales', align: 'right' },
            { key: 'discounts', label: 'Discount', align: 'right' },
            { key: 'saleReturns', label: 'Sale ret.', align: 'right' },
            { key: 'netSales', label: 'Net sales', align: 'right' },
            { key: 'purchases', label: 'Purchases', align: 'right' },
            { key: 'purchaseReturns', label: 'Pur. ret.', align: 'right' },
            { key: 'netPurchases', label: 'Net purch.', align: 'right' },
          ],
          rows: compare.days.map((d) => ({
            day: formatDate(d.day, 'date'),
            sales: formatMoney(d.sales),
            discounts: formatMoney(d.discounts || 0),
            saleReturns: formatMoney(d.saleReturns),
            netSales: formatMoney(d.netSales),
            purchases: formatMoney(d.purchases),
            purchaseReturns: formatMoney(d.purchaseReturns),
            netPurchases: formatMoney(d.netPurchases),
          })),
        })
      );
      setPreviewOpen(true);
      return;
    }

    if (!settings) {
      toast({
        title: 'Templates not ready',
        description: 'Shop print settings are still loading. Try again in a moment.',
        variant: 'destructive',
      });
      return;
    }
    const report: SalesReportData = {
      periodLabel,
      generatedAt: formatDate(new Date(), 'long'),
      grossRevenue: metrics.grossRevenue,
      totalRevenue: metrics.totalRevenue,
      totalProfit: showProfit ? metrics.totalProfit : 0,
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
      topProducts: topProducts.slice(0, 10).map((p) => ({
        name: p.name,
        quantity: formatTopProductQty(p),
        revenue: p.revenue,
      })),
      showProfit,
      billsNote: data?.billsTruncated
        ? `showing ${periodBills.length} of ${data.billsTotal ?? periodBills.length} (totals use full period)`
        : undefined,
    };
    setPreviewTitle('Sales Report');
    setPreviewHtml(renderA4ReportHtml(report, settings, logoUrl));
    setPreviewOpen(true);
  };

  const MetricBox = ({
    label,
    value,
    hint,
  }: {
    label: string;
    value: string;
    hint?: React.ReactNode;
  }) => (
    <div className="min-w-0 rounded border bg-muted/30 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="truncate text-lg font-bold tabular-nums">{value}</p>
      {hint ? <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div> : null}
    </div>
  );

  return (
    <PageShell fillViewport className="flex min-h-0 flex-col gap-2">
      <PageTitleBar
        title="Sales Report"
        icon={BarChart3}
        subtitle={loading ? `Period: ${periodLabel} · Loading…` : `Period: ${periodLabel}`}
        actions={
          <>
            <Select value={dateRange} onValueChange={(v) => setDateRange(v as DateRange)}>
              <SelectTrigger className="h-8 w-[140px]" aria-label="Period">
                <SelectValue placeholder="Period" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="week">Last 7 Days</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
              </SelectContent>
            </Select>
            {dateRange === 'custom' && (
              <>
                <Input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-8 w-[140px]"
                  aria-label="From"
                />
                <Input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-8 w-[140px]"
                  aria-label="To"
                />
              </>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={loading}
              onClick={() => setRefreshKey((k) => k + 1)}
            >
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1', loading && 'animate-spin')} />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={handlePreview}
              disabled={loading}
            >
              {loading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Eye className="mr-1 h-3.5 w-3.5" />}
              Preview
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={loading}
              onClick={() => {
                if (activeTab === 'bills') {
                  const n = downloadCsv(
                    `sales-bills-${todayCsvStamp()}.csv`,
                    [
                      { key: 'invoiceNumber', label: 'Invoice #' },
                      { key: 'date', label: 'Date' },
                      { key: 'customer', label: 'Customer' },
                      { key: 'total', label: 'Total' },
                      { key: 'items', label: 'Lines' },
                    ],
                    periodBills.map((inv) => ({
                      invoiceNumber: inv.invoiceNumber,
                      date: formatDate(inv.createdAt, 'datetime'),
                      customer: inv.customerName || '',
                      total: inv.total,
                      items: inv.itemCount,
                    }))
                  );
                  toast({
                    title: 'CSV exported',
                    description: data?.billsTruncated
                      ? `${n} bill(s) — list capped at ${data.billLimit}, some bills not included`
                      : `${n} bill(s)`,
                    variant: data?.billsTruncated ? 'destructive' : undefined,
                  });
                  return;
                }
                if (activeTab === 'products') {
                  const n = downloadCsv(
                    `sales-products-${todayCsvStamp()}.csv`,
                    [
                      { key: 'name', label: 'Product' },
                      { key: 'qty', label: 'Qty' },
                      { key: 'revenue', label: 'Revenue' },
                    ],
                    topProducts.map((p) => ({
                      name: p.name,
                      qty: formatTopProductQty(p),
                      revenue: p.revenue,
                    }))
                  );
                  toast({ title: 'CSV exported', description: `${n} product(s)` });
                  return;
                }
                if (activeTab === 'returns' && saleReturns) {
                  const n = downloadCsv(
                    `sale-returns-${todayCsvStamp()}.csv`,
                    [
                      { key: 'returnNumber', label: 'Return #' },
                      { key: 'invoiceNumber', label: 'Invoice #' },
                      { key: 'customer', label: 'Customer' },
                      { key: 'total', label: 'Total' },
                    ],
                    saleReturns.rows.map((r) => ({
                      returnNumber: r.returnNumber,
                      invoiceNumber: r.invoiceNumber || '',
                      customer: r.customerName || '',
                      total: r.total,
                    }))
                  );
                  toast({ title: 'CSV exported', description: `${n} return(s)` });
                  return;
                }
                if (activeTab === 'compare' && enablePurchases && compare) {
                  const n = downloadCsv(
                    `sale-vs-purchase-${todayCsvStamp()}.csv`,
                    [
                      { key: 'day', label: 'Day' },
                      { key: 'sales', label: 'Sales' },
                      { key: 'discounts', label: 'Discounts' },
                      { key: 'saleReturns', label: 'Sale returns' },
                      { key: 'purchases', label: 'Purchases' },
                      { key: 'purchaseReturns', label: 'Purchase returns' },
                      { key: 'netSales', label: 'Net sales' },
                      { key: 'netPurchases', label: 'Net purchases' },
                    ],
                    compare.days.map((d) => ({
                      day: d.day,
                      sales: d.sales,
                      discounts: d.discounts || 0,
                      saleReturns: d.saleReturns,
                      purchases: d.purchases,
                      purchaseReturns: d.purchaseReturns,
                      netSales: d.netSales,
                      netPurchases: d.netPurchases,
                    }))
                  );
                  toast({ title: 'CSV exported', description: `${n} day(s)` });
                  return;
                }
                // trend default
                const n = downloadCsv(
                  `sales-trend-${todayCsvStamp()}.csv`,
                  [
                    { key: 'day', label: 'Day' },
                    { key: 'revenue', label: 'Revenue' },
                    { key: 'transactions', label: 'Bills' },
                    { key: 'returns', label: 'Returns' },
                    ...(showProfit ? [{ key: 'profit', label: 'Profit' }] : []),
                  ],
                  salesTrendData.map((r) => ({
                    day: r.date,
                    revenue: r.revenue,
                    transactions: r.transactions,
                    returns: r.returns,
                    profit: r.profit,
                  }))
                );
                toast({ title: 'CSV exported', description: `${n} row(s)` });
              }}
            >
              <Download className="mr-1 h-3.5 w-3.5" />
              Export CSV
            </Button>
          </>
        }
      />

      <div className="grid shrink-0 grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
        <MetricBox label="Gross Sales" value={formatMoney(metrics.grossRevenue)} hint={`${metrics.totalTransactions} bills`} />
        <MetricBox label="Returns" value={formatMoney(metrics.totalRefunds)} hint={`${metrics.totalReturns} return(s)`} />
        <MetricBox
          label="Net Sales"
          value={formatMoney(metrics.totalRevenue)}
          hint={`${metrics.revenueChange >= 0 ? '+' : ''}${metrics.revenueChange.toFixed(1)}% vs prev`}
        />
        {showProfit ? (
          <MetricBox
            label="Gross Profit"
            value={formatMoney(metrics.totalProfit)}
            hint={`${metrics.profitMargin.toFixed(1)}% GP`}
          />
        ) : (
          <MetricBox label="Net Items Sold" value={String(metrics.itemsSold - metrics.itemsReturned)} />
        )}
        <MetricBox
          label="Avg Bill"
          value={formatMoney(metrics.avgTransactionValue)}
          hint={showProfit ? `${metrics.itemsSold - metrics.itemsReturned} net items` : 'per invoice'}
        />
      </div>

      {lowStock.length > 0 && (
        <div className="flex max-h-40 shrink-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase text-muted-foreground">
              Low stock · {lowStock.length}
            </span>
            <Link
              to="/products"
              className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Products
            </Link>
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-7 text-xs">Item</TableHead>
                  <TableHead className="h-7 text-xs">SKU</TableHead>
                  <TableHead className="h-7 text-right text-xs">Stock</TableHead>
                  <TableHead className="h-7 text-right text-xs">Reorder</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lowStock.map((p) => {
                  const pack = Number(p.unitsPerPack) || 0;
                  const stockLabel =
                    pack > 1
                      ? formatStripTabStockDisplay(
                          Number(p.stock) || 0,
                          Number(p.looseQty) || 0,
                          pack,
                          'Strip'
                        )
                      : String(Number(p.stock) || 0);
                  return (
                    <TableRow key={p.id} className="text-sm">
                      <TableCell className="max-w-[180px] truncate py-1 font-medium">{p.name}</TableCell>
                      <TableCell className="py-1 font-mono text-xs text-muted-foreground">
                        {p.sku || '—'}
                      </TableCell>
                      <TableCell className="py-1 text-right tabular-nums text-amber-800 dark:text-amber-200">
                        {stockLabel}
                      </TableCell>
                      <TableCell className="py-1 text-right tabular-nums text-muted-foreground">
                        {p.reorderLevel != null ? p.reorderLevel : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <div className="flex shrink-0 flex-wrap gap-1 border-b pb-1">
        {visibleTabs.map((t) => (
          <Button
            key={t.id}
            type="button"
            size="sm"
            variant={activeTab === t.id ? 'default' : 'outline'}
            className="h-7 text-xs"
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        {activeTab === 'trend' && (
          <div className="app-h-scroll min-h-0 flex-1">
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
                    <TableRow key={row.dateKey} className="text-sm">
                      <TableCell className="py-1.5 font-medium">{row.date}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{row.transactions}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{row.returns}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(row.revenue)}
                      </TableCell>
                      {showProfit && (
                        <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(row.profit)}</TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}

        {activeTab === 'products' && (
          <div className="app-h-scroll min-h-0 flex-1">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 w-10 text-xs">#</TableHead>
                  <TableHead className="h-8 text-xs">{shopType === 'pharmacy' ? 'Medicine' : 'Item Name'}</TableHead>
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
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatTopProductQty(product)}
                      </TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(product.revenue)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">
              For cost &amp; margin by item see{' '}
              <Link to="/item-profit" className="underline underline-offset-2">
                Item Profit
              </Link>
              .
            </p>
          </div>
        )}

        {activeTab === 'bills' && (
          <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-0 overflow-hidden lg:grid-cols-[1.4fr_1fr]">
            <div className="app-h-scroll min-h-0 flex-1 border-b lg:border-b-0 lg:border-r">
              {data?.billsTruncated ? (
                <p className="border-b bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                  Showing {periodBills.length} of {data.billsTotal} bills — metric totals still use the full period.
                </p>
              ) : null}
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
                      <TableRow
                        key={inv.id}
                        className={cn('cursor-pointer text-sm', selectedBillId === inv.id && 'bg-muted/50')}
                        onClick={() => setSelectedBillId(inv.id)}
                      >
                        <TableCell className="py-1.5 font-mono text-xs font-semibold">{inv.invoiceNumber}</TableCell>
                        <TableCell className="whitespace-nowrap py-1.5 text-xs text-muted-foreground">
                          {formatDate(inv.createdAt, 'datetime')}
                        </TableCell>
                        <TableCell className="max-w-[140px] truncate py-1.5">{inv.customerName}</TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{inv.itemCount}</TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(inv.total)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            <div className="flex min-h-0 flex-col overflow-hidden">
              <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
                Line Items
                {selectedBill
                  ? ` · ${selectedBill.invoiceNumber}${
                      selectedBill.salesman?.trim() ? ` · ${selectedBill.salesman.trim()}` : ''
                    }`
                  : ''}
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                {!selectedBill ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">Select a bill to view lines.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableHead className="h-8 text-xs">Item</TableHead>
                        <TableHead className="h-8 text-center text-xs">Qty</TableHead>
                        <TableHead className="h-8 text-right text-xs">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(selectedBill.items || []).map((it, i) => (
                        <TableRow key={`${it.productId}-${i}`} className="text-sm">
                          <TableCell className="py-1.5 font-medium">{it.productName || '—'}</TableCell>
                          <TableCell className="py-1.5 text-center tabular-nums">
                            {formatAnalyticsLineQty(it)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(it.total)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'returns' && (
          <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[1.4fr_1fr]">
            <div className="flex min-h-0 flex-col border-b lg:border-b-0 lg:border-r">
              <div className="flex shrink-0 flex-wrap gap-1.5 border-b px-2 py-1.5">
                <Badge variant="secondary" className="h-7 tabular-nums">
                  Returns {saleReturns?.totals.count ?? 0}
                </Badge>
                <Badge variant="outline" className="h-7 tabular-nums">
                  Total {formatMoney(saleReturns?.totals.total ?? 0)}
                </Badge>
                <Badge variant="outline" className="h-7 tabular-nums">
                  Qty {saleReturns?.totals.qty ?? 0}
                </Badge>
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 text-xs">Return #</TableHead>
                      <TableHead className="h-8 text-xs">Invoice #</TableHead>
                      <TableHead className="h-8 text-xs">Customer</TableHead>
                      <TableHead className="h-8 text-center text-xs">Lines</TableHead>
                      <TableHead className="h-8 text-right text-xs">Total</TableHead>
                      <TableHead className="hidden h-8 text-xs sm:table-cell">Date</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {returnsLoading ? (
                      <TableRow>
                        <TableCell colSpan={6} className="h-20 text-center text-sm text-muted-foreground">
                          Loading…
                        </TableCell>
                      </TableRow>
                    ) : !saleReturns?.rows.length ? (
                      <TableRow>
                        <TableCell colSpan={6} className="h-20 text-center text-sm text-muted-foreground">
                          No sale returns in selected period
                        </TableCell>
                      </TableRow>
                    ) : (
                      saleReturns.rows.map((r) => (
                        <TableRow
                          key={r.id}
                          className={cn('cursor-pointer text-sm', selectedReturnId === r.id && 'bg-muted/50')}
                          onClick={() => setSelectedReturnId(r.id)}
                        >
                          <TableCell className="py-1.5 font-mono text-xs font-semibold">{r.returnNumber}</TableCell>
                          <TableCell className="py-1.5 font-mono text-xs">{r.invoiceNumber || '—'}</TableCell>
                          <TableCell className="max-w-[140px] truncate py-1.5">{r.customerName || '—'}</TableCell>
                          <TableCell className="py-1.5 text-center tabular-nums">{r.itemCount}</TableCell>
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatMoney(r.total)}
                          </TableCell>
                          <TableCell className="hidden py-1.5 text-xs text-muted-foreground sm:table-cell">
                            {formatDate(r.createdAt, 'short')}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
            <div className="flex min-h-0 flex-col overflow-hidden">
              <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
                Line Items{selectedReturn ? ` · ${selectedReturn.returnNumber}` : ''}
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                {!selectedReturn ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">Select a return to view lines.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableHead className="h-8 text-xs">Item</TableHead>
                        <TableHead className="h-8 text-center text-xs">Qty</TableHead>
                        <TableHead className="h-8 text-right text-xs">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(selectedReturn.items || []).map((it, i) => (
                        <TableRow key={`${it.productName}-${i}`} className="text-sm">
                          <TableCell className="py-1.5 font-medium">{it.productName || '—'}</TableCell>
                          <TableCell className="py-1.5 text-center tabular-nums">
                            {formatAnalyticsLineQty(it)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums">
                            {formatMoney(it.total ?? 0)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'compare' && enablePurchases && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {compare?.summary && (
              <div className="grid shrink-0 grid-cols-2 gap-2 border-b p-2 md:grid-cols-5">
                <div className="rounded border bg-muted/30 px-2 py-1.5">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Net Sales</p>
                  <p className="text-sm font-bold tabular-nums">{formatMoney(compare.summary.netSales)}</p>
                </div>
                <div className="rounded border bg-muted/30 px-2 py-1.5">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Gross Sales</p>
                  <p className="text-sm font-bold tabular-nums">{formatMoney(compare.summary.salesTotal)}</p>
                </div>
                <div className="rounded border bg-muted/30 px-2 py-1.5">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Discounts</p>
                  <p className="text-sm font-bold tabular-nums">
                    {formatMoney(compare.summary.discountsTotal || 0)}
                  </p>
                </div>
                <div className="rounded border bg-muted/30 px-2 py-1.5">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Net Purchases</p>
                  <p className="text-sm font-bold tabular-nums">{formatMoney(compare.summary.netPurchases)}</p>
                </div>
                <div className="rounded border bg-muted/30 px-2 py-1.5">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Gross Purchases</p>
                  <p className="text-sm font-bold tabular-nums">{formatMoney(compare.summary.purchasesTotal)}</p>
                </div>
              </div>
            )}
            <div className="app-h-scroll min-h-0 flex-1">
              {compareLoading ? (
                <div className="flex h-24 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 text-xs">Date</TableHead>
                      <TableHead className="h-8 text-right text-xs">Sales</TableHead>
                      <TableHead className="h-8 text-right text-xs">Discount</TableHead>
                      <TableHead className="h-8 text-right text-xs">Sale ret.</TableHead>
                      <TableHead className="h-8 text-right text-xs">Net sales</TableHead>
                      <TableHead className="h-8 text-right text-xs">Purchases</TableHead>
                      <TableHead className="h-8 text-right text-xs">Pur. ret.</TableHead>
                      <TableHead className="h-8 text-right text-xs">Net purch.</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!compare?.days.length ? (
                      <TableRow>
                        <TableCell colSpan={8} className="h-20 text-center text-sm text-muted-foreground">
                          No activity in range.
                        </TableCell>
                      </TableRow>
                    ) : (
                      [...compare.days].reverse().map((d) => (
                        <TableRow key={d.day} className="text-sm">
                          <TableCell className="py-1.5 font-medium">{formatDate(d.day, 'date')}</TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(d.sales)}</TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums">
                            {formatMoney(d.discounts || 0)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(d.saleReturns)}</TableCell>
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatMoney(d.netSales)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(d.purchases)}</TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums">
                            {formatMoney(d.purchaseReturns)}
                          </TableCell>
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatMoney(d.netPurchases)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>
        )}
      </div>

      <HotkeyBar hint={`Live from Sales · ${todayKey()}`}>
        <Hotkey keys="Period" label="filter report" />
        <Hotkey keys="Preview" label="A4 preview" />
      </HotkeyBar>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={previewTitle}
        html={previewHtml}
      />
    </PageShell>
  );
}
