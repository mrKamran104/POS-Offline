import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
import { Button } from '@/components/ui/button';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePermissions } from '@/hooks/usePermissions';
import { buildSimpleA4TableHtml, titleFromPrintHtml, type PrintPageOrientation } from '@/lib/print';
import { openPrintDocument } from '@/lib/print/utils';
import {
  PrintPreviewFrame,
  type PrintPreviewHandle,
  type PrintPreviewPageInfo,
  type PrintPreviewFindResult,
} from '@/components/PrintPreviewFrame';
import { ReportOrientationToggle } from '@/components/ReportOrientationToggle';
import { ReportPreviewPageNav } from '@/components/ReportPreviewPageNav';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  BarChart3,
  Loader2,
  Download,
  RefreshCw,
  Printer,
  ZoomIn,
  ZoomOut,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { useToast } from '@/hooks/use-toast';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import {
  formatLooseStockDisplay,
  formatSaleQtyLabel,
  formatStripTabStockDisplay,
  type SaleUnit,
} from '@/lib/looseStock';
import { getEditionShopFallback } from '@/lib/branding';
import { Checkbox } from '@/components/ui/checkbox';
import { paymentMethodLabel } from '@/lib/paymentSplit';

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;

type DaywiseColKey =
  | 'date'
  | 'transactions'
  | 'returns'
  | 'returnAmount'
  | 'gross'
  | 'revenue'
  | 'avgBill'
  | 'profit'
  | 'margin';

const DAYWISE_COL_DEFS: { key: DaywiseColKey; label: string; locked?: boolean }[] = [
  { key: 'date', label: 'Date', locked: true },
  { key: 'transactions', label: 'Bills' },
  { key: 'returns', label: 'Ret. #' },
  { key: 'returnAmount', label: 'Returns' },
  { key: 'gross', label: 'Gross' },
  { key: 'revenue', label: 'Net Sales', locked: true },
  { key: 'avgBill', label: 'Avg bill' },
  { key: 'profit', label: 'GP' },
  { key: 'margin', label: 'Margin %' },
];

const DEFAULT_DAYWISE_COLS: DaywiseColKey[] = [
  'date',
  'transactions',
  'returnAmount',
  'gross',
  'revenue',
  'profit',
];

type BillColKey =
  | 'invoiceNumber'
  | 'date'
  | 'time'
  | 'customerName'
  | 'salesman'
  | 'paymentMethod'
  | 'itemCount'
  | 'subtotal'
  | 'discount'
  | 'tax'
  | 'total'
  | 'profit'
  | 'creditAmount'
  | 'notes';
const BILL_COL_DEFS: { key: BillColKey; label: string; locked?: boolean }[] = [
  { key: 'invoiceNumber', label: 'Invoice #', locked: true },
  { key: 'date', label: 'Date' },
  { key: 'time', label: 'Time' },
  { key: 'customerName', label: 'Customer' },
  { key: 'salesman', label: 'Salesman' },
  { key: 'paymentMethod', label: 'Payment' },
  { key: 'itemCount', label: 'Lines' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'total', label: 'Total', locked: true },
  { key: 'profit', label: 'GP' },
  { key: 'creditAmount', label: 'Credit' },
  { key: 'notes', label: 'Notes' },
];
const DEFAULT_BILL_COLS: BillColKey[] = [
  'invoiceNumber',
  'date',
  'time',
  'customerName',
  'salesman',
  'paymentMethod',
  'itemCount',
  'discount',
  'total',
];

type ReturnColKey =
  | 'returnNumber'
  | 'invoiceNumber'
  | 'customerName'
  | 'itemCount'
  | 'subtotal'
  | 'discount'
  | 'tax'
  | 'total'
  | 'notes'
  | 'createdAt'
  | 'time';
const RETURN_COL_DEFS: { key: ReturnColKey; label: string; locked?: boolean }[] = [
  { key: 'returnNumber', label: 'Return #', locked: true },
  { key: 'invoiceNumber', label: 'Invoice #' },
  { key: 'customerName', label: 'Customer' },
  { key: 'itemCount', label: 'Lines' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'total', label: 'Total', locked: true },
  { key: 'notes', label: 'Notes' },
  { key: 'createdAt', label: 'Date' },
  { key: 'time', label: 'Time' },
];
const DEFAULT_RETURN_COLS: ReturnColKey[] = [
  'returnNumber',
  'invoiceNumber',
  'customerName',
  'itemCount',
  'discount',
  'total',
  'createdAt',
  'time',
];

type ProductColKey = 'rank' | 'name' | 'qty' | 'revenue';
const PRODUCT_COL_DEFS: { key: ProductColKey; label: string; locked?: boolean }[] = [
  { key: 'rank', label: '#' },
  { key: 'name', label: 'Item', locked: true },
  { key: 'qty', label: 'Qty' },
  { key: 'revenue', label: 'Sales', locked: true },
];
const DEFAULT_PRODUCT_COLS: ProductColKey[] = ['rank', 'name', 'qty', 'revenue'];

type CompareColKey =
  | 'day'
  | 'sales'
  | 'discounts'
  | 'saleReturns'
  | 'netSales'
  | 'purchases'
  | 'purchaseReturns'
  | 'netPurchases';
const COMPARE_COL_DEFS: { key: CompareColKey; label: string; locked?: boolean }[] = [
  { key: 'day', label: 'Date', locked: true },
  { key: 'sales', label: 'Sales' },
  { key: 'discounts', label: 'Discount' },
  { key: 'saleReturns', label: 'Sale ret.' },
  { key: 'netSales', label: 'Net sales', locked: true },
  { key: 'purchases', label: 'Purchases' },
  { key: 'purchaseReturns', label: 'Pur. ret.' },
  { key: 'netPurchases', label: 'Net purch.' },
];
const DEFAULT_COMPARE_COLS: CompareColKey[] = [
  'day',
  'sales',
  'discounts',
  'saleReturns',
  'netSales',
  'purchases',
  'purchaseReturns',
  'netPurchases',
];

type ColDef = { key: string; label: string; locked?: boolean };

function toggleColKey<T extends string>(
  key: T,
  defs: { key: T; locked?: boolean }[],
  set: (updater: (prev: T[]) => T[]) => void
) {
  const def = defs.find((c) => c.key === key);
  if (def?.locked) return;
  set((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
}
type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number] | 'fit';

/** Print / A4 — compact DD-MM-YY. */
function formatReportDate(raw: string | Date | null | undefined): string {
  if (raw == null || raw === '') return '—';
  if (typeof raw === 'string') {
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}-${m[2]}-${m[1].slice(2)}`;
  }
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${String(d.getFullYear()).slice(2)}`;
}

/** Print — HH:mm from timestamp. */
function formatReportTime(raw: string | Date | null | undefined): string {
  if (raw == null || raw === '') return '—';
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const m = String(raw).match(/(\d{2}):(\d{2})/);
    return m ? `${m[1]}:${m[2]}` : '—';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** CSV — full DD-MM-YYYY (optional time for bill timestamps). */
function formatFullDate(raw: string | Date | null | undefined, withTime = false): string {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'string' && !withTime) {
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  }
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  const pad = (n: number) => String(n).padStart(2, '0');
  const base = `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
  if (!withTime) return base;
  return `${base} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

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
  /** Invoice totals before returns. */
  gross?: number;
  /** Return value for the day. */
  returnAmount?: number;
  /** Net sales (gross − returns). */
  revenue: number;
  profit: number;
  transactions: number;
  /** Return document count. */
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

function formatTopProductQty(p: AnalyticsTopProduct): string {
  const tablets = p.quantityTablets ?? p.quantity;
  if (!p.pack || p.pack <= 1) {
    return `${Math.round(tablets * 100) / 100}`;
  }
  const strips = Math.floor(tablets / p.pack);
  const loose = Math.round((tablets - strips * p.pack) * 100) / 100;
  return formatLooseStockDisplay(strips, loose, p.pack, p.unit || 'Pcs');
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
  subtotal?: number;
  discount?: number;
  tax?: number;
  total: number;
  profit?: number;
  paymentMethod?: string;
  cashAmount?: number;
  cardAmount?: number;
  creditAmount?: number;
  bankAmount?: number;
  chequeAmount?: number;
  jazzcashAmount?: number;
  easypaisaAmount?: number;
  notes?: string;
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
  subtotal?: number;
  discount?: number;
  tax?: number;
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
  const {
    formatMoney,
    formatAmount,
    nowParts,
    todayKey,
    subDaysFromKey,
    timezone,
    enablePurchases,
    shopType,
    taxEnabled,
  } = useShopLocale();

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
  const [listSearch, setListSearch] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [visibleDayCols, setVisibleDayCols] = useState<DaywiseColKey[]>(() => [
    ...DEFAULT_DAYWISE_COLS,
  ]);
  const [visibleBillCols, setVisibleBillCols] = useState<BillColKey[]>(() => [
    ...DEFAULT_BILL_COLS,
  ]);
  const [visibleReturnCols, setVisibleReturnCols] = useState<ReturnColKey[]>(() => [
    ...DEFAULT_RETURN_COLS,
  ]);
  const [visibleProductCols, setVisibleProductCols] = useState<ProductColKey[]>(() => [
    ...DEFAULT_PRODUCT_COLS,
  ]);
  const [visibleCompareCols, setVisibleCompareCols] = useState<CompareColKey[]>(() => [
    ...DEFAULT_COMPARE_COLS,
  ]);
  const [pageOrientation, setPageOrientation] = useState<PrintPageOrientation>('portrait');

  const [previewZoom, setPreviewZoom] = useState<PreviewZoom>('fit');
  const [previewPages, setPreviewPages] = useState<PrintPreviewPageInfo>({
    currentPage: 1,
    totalPages: 1,
  });
  const previewRef = useRef<PrintPreviewHandle>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findInfo, setFindInfo] = useState<PrintPreviewFindResult>({
    matchCount: 0,
    activeIndex: 0,
  });
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    const t = parseTab(searchParams.get('tab'), enablePurchases);
    setActiveTab(t);
  }, [searchParams, enablePurchases]);

  const visibleTabs = useMemo(
    () => TABS.filter((t) => t.id !== 'compare' || enablePurchases),
    [enablePurchases]
  );

  const closePreviewFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery('');
    previewRef.current?.clearFind();
    setFindInfo({ matchCount: 0, activeIndex: 0 });
  }, []);

  const setTab = useCallback(
    (id: TabId) => {
      if (id === activeTab) return;
      closePreviewFind();
      setPreviewZoom('fit');
      setPreviewPages({ currentPage: 1, totalPages: 1 });
      setSelectedBillId(null);
      setSelectedReturnId(null);
      setListSearch('');
      setActiveTab(id);
      const next = new URLSearchParams(searchParams);
      if (id === 'trend') next.delete('tab');
      else next.set('tab', id);
      setSearchParams(next, { replace: true });
    },
    [activeTab, closePreviewFind, searchParams, setSearchParams]
  );

  useEffect(() => {
    if (!enablePurchases && activeTab === 'compare') {
      setTab('trend');
    }
    // Only bounce when purchases flag flips off while on compare.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enablePurchases]);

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
  const topProducts = data?.topProducts ?? [];
  const lowStock = data?.lowStock ?? [];
  const periodBills = data?.bills ?? [];
  const selectedBill = periodBills.find((b) => b.id === selectedBillId) || null;
  const selectedReturn = saleReturns?.rows.find((r) => r.id === selectedReturnId) || null;

  const periodLabelCompact = `${formatReportDate(range.from)} → ${formatReportDate(range.to)}`;
  const shopName = settings?.companyName || getEditionShopFallback(shopType);
  const shopAddress = settings?.address || null;
  const shopPhone = settings?.phone || null;
  const vsPriorHint =
    metrics.revenueChange === 0
      ? 'vs prior period'
      : `${metrics.revenueChange >= 0 ? '+' : ''}${metrics.revenueChange.toFixed(1)}% vs prior`;

  const reportBase = useMemo(
    () => ({
      shopName,
      shopAddress,
      shopPhone,
      logoUrl,
      edition: shopType,
      period: periodLabelCompact,
      documentLabel: 'Management report',
      printedAt: false as const,
      orientation: pageOrientation,
    }),
    [shopName, shopAddress, shopPhone, logoUrl, shopType, periodLabelCompact, pageOrientation]
  );

  const toggleDayCol = (key: DaywiseColKey) =>
    toggleColKey(key, DAYWISE_COL_DEFS, setVisibleDayCols);
  const toggleBillCol = (key: BillColKey) => toggleColKey(key, BILL_COL_DEFS, setVisibleBillCols);
  const toggleReturnCol = (key: ReturnColKey) =>
    toggleColKey(key, RETURN_COL_DEFS, setVisibleReturnCols);
  const toggleProductCol = (key: ProductColKey) =>
    toggleColKey(key, PRODUCT_COL_DEFS, setVisibleProductCols);
  const toggleCompareCol = (key: CompareColKey) =>
    toggleColKey(key, COMPARE_COL_DEFS, setVisibleCompareCols);

  const activeColumnPicker = useMemo((): {
    defs: ColDef[];
    visible: string[];
    toggle: (key: string) => void;
  } | null => {
    if (activeTab === 'trend') {
      return {
        defs: DAYWISE_COL_DEFS.filter(
          (c) => showProfit || (c.key !== 'profit' && c.key !== 'margin')
        ),
        visible: visibleDayCols,
        toggle: (k) => toggleDayCol(k as DaywiseColKey),
      };
    }
    if (activeTab === 'bills') {
      return {
        defs: BILL_COL_DEFS.filter((c) => {
          if (c.key === 'tax' && !taxEnabled) return false;
          if (c.key === 'profit' && !showProfit) return false;
          return true;
        }),
        visible: visibleBillCols,
        toggle: (k) => toggleBillCol(k as BillColKey),
      };
    }
    if (activeTab === 'returns') {
      return {
        defs: RETURN_COL_DEFS.filter((c) => !(c.key === 'tax' && !taxEnabled)),
        visible: visibleReturnCols,
        toggle: (k) => toggleReturnCol(k as ReturnColKey),
      };
    }
    if (activeTab === 'products') {
      return {
        defs: PRODUCT_COL_DEFS.map((c) =>
          c.key === 'name' ? { ...c, label: shopType === 'pharmacy' ? 'Medicine' : 'Item' } : c
        ),
        visible: visibleProductCols,
        toggle: (k) => toggleProductCol(k as ProductColKey),
      };
    }
    if (activeTab === 'compare' && enablePurchases) {
      return {
        defs: COMPARE_COL_DEFS,
        visible: visibleCompareCols,
        toggle: (k) => toggleCompareCol(k as CompareColKey),
      };
    }
    return null;
  }, [
    activeTab,
    showProfit,
    visibleDayCols,
    visibleBillCols,
    visibleReturnCols,
    visibleProductCols,
    visibleCompareCols,
    taxEnabled,
    shopType,
    enablePurchases,
  ]);

  const filteredBills = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return periodBills;
    return periodBills.filter(
      (b) =>
        b.invoiceNumber.toLowerCase().includes(q) ||
        (b.customerName || '').toLowerCase().includes(q) ||
        (b.salesman || '').toLowerCase().includes(q)
    );
  }, [periodBills, listSearch]);

  const filteredReturns = useMemo(() => {
    const rows = saleReturns?.rows || [];
    const q = listSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.returnNumber.toLowerCase().includes(q) ||
        (r.invoiceNumber || '').toLowerCase().includes(q) ||
        (r.customerName || '').toLowerCase().includes(q)
    );
  }, [saleReturns, listSearch]);

  const filteredProducts = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return topProducts;
    return topProducts.filter((p) => p.name.toLowerCase().includes(q));
  }, [topProducts, listSearch]);

  const reportHtml = useMemo(() => {
    if (activeTab === 'returns') {
      if (!saleReturns) return '';
      const rows = listSearch.trim() ? filteredReturns : saleReturns.rows;
      if (!rows.length && !(selectedReturn?.items?.length)) return '';
      const show = new Set(visibleReturnCols);
      const colMeta: { key: ReturnColKey; label: string; align?: 'left' | 'right' }[] = [
        { key: 'returnNumber', label: 'Return #' },
        { key: 'invoiceNumber', label: 'Invoice #' },
        { key: 'customerName', label: 'Customer' },
        { key: 'itemCount', label: 'Lines', align: 'right' },
        { key: 'subtotal', label: 'Subtotal', align: 'right' },
        { key: 'discount', label: 'Discount', align: 'right' },
        ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const }] : []),
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'notes', label: 'Notes' },
        { key: 'createdAt', label: 'Date' },
        { key: 'time', label: 'Time' },
      ];
      return buildSimpleA4TableHtml({
        ...reportBase,
        title: 'Sale Returns',
        subtitle: selectedReturn
          ? `Detail: ${selectedReturn.returnNumber}`
          : `${saleReturns.totals.count} returns · ${formatMoney(saleReturns.totals.total)}`,
        tableTitle: 'Returns register',
        kpis: [
          { label: 'Returns', value: String(saleReturns.totals.count) },
          { label: 'Return value', value: formatMoney(saleReturns.totals.total) },
          { label: 'Qty returned', value: String(saleReturns.totals.qty) },
        ],
        columns: colMeta.filter((c) => show.has(c.key)),
        rows: rows.map((r) => ({
          returnNumber: r.returnNumber,
          invoiceNumber: r.invoiceNumber || '—',
          customerName: r.customerName || '—',
          itemCount: r.itemCount,
          subtotal: formatAmount(r.subtotal ?? 0),
          discount: formatAmount(r.discount ?? 0),
          tax: formatAmount(r.tax ?? 0),
          total: formatAmount(r.total),
          notes: r.notes || '—',
          createdAt: formatReportDate(r.createdAt),
          time: formatReportTime(r.createdAt),
        })),
        sections:
          selectedReturn && selectedReturn.items?.length
            ? [
                {
                  title: `Line detail · ${selectedReturn.returnNumber}`,
                  columns: [
                    { key: 'name', label: 'Item' },
                    { key: 'qty', label: 'Qty', align: 'right' as const },
                    { key: 'total', label: 'Total', align: 'right' as const },
                  ],
                  rows: selectedReturn.items.map((it) => ({
                    name: it.productName || '—',
                    qty: formatAnalyticsLineQty(it),
                    total: formatAmount(it.total ?? 0),
                  })),
                },
              ]
            : undefined,
      });
    }

    if (activeTab === 'compare') {
      if (!enablePurchases || !compare?.days.length) return '';
      const show = new Set(visibleCompareCols);
      const colMeta: { key: CompareColKey; label: string; align?: 'left' | 'right' }[] = [
        { key: 'day', label: 'Date' },
        { key: 'sales', label: 'Sales', align: 'right' },
        { key: 'discounts', label: 'Discount', align: 'right' },
        { key: 'saleReturns', label: 'Sale ret.', align: 'right' },
        { key: 'netSales', label: 'Net sales', align: 'right' },
        { key: 'purchases', label: 'Purchases', align: 'right' },
        { key: 'purchaseReturns', label: 'Pur. ret.', align: 'right' },
        { key: 'netPurchases', label: 'Net purch.', align: 'right' },
      ];
      return buildSimpleA4TableHtml({
        ...reportBase,
        title: 'Sale vs Purchase',
        tableTitle: 'Daily movement',
        kpis: [
          { label: 'Net sales', value: formatMoney(compare.summary.netSales) },
          { label: 'Discounts', value: formatMoney(compare.summary.discountsTotal || 0) },
          { label: 'Net purchases', value: formatMoney(compare.summary.netPurchases) },
          {
            label: 'Gross sales',
            value: formatMoney(compare.summary.salesTotal),
          },
        ],
        columns: colMeta.filter((c) => show.has(c.key)),
        rows: [...compare.days].reverse().map((d) => ({
          day: formatReportDate(d.day),
          sales: formatAmount(d.sales),
          discounts: formatAmount(d.discounts || 0),
          saleReturns: formatAmount(d.saleReturns),
          netSales: formatAmount(d.netSales),
          purchases: formatAmount(d.purchases),
          purchaseReturns: formatAmount(d.purchaseReturns),
          netPurchases: formatAmount(d.netPurchases),
        })),
      });
    }

    if (activeTab === 'products') {
      if (!filteredProducts.length) return '';
      const revTotal = filteredProducts.reduce((s, p) => s + (Number(p.revenue) || 0), 0);
      const show = new Set(visibleProductCols);
      const colMeta: { key: ProductColKey; label: string; align?: 'left' | 'right' }[] = [
        { key: 'rank', label: '#', align: 'right' },
        { key: 'name', label: shopType === 'pharmacy' ? 'Medicine' : 'Item' },
        { key: 'qty', label: 'Qty', align: 'right' },
        { key: 'revenue', label: 'Sales', align: 'right' },
      ];
      return buildSimpleA4TableHtml({
        ...reportBase,
        title: 'Top Items',
        tableTitle: 'Ranked by sales amount',
        kpis: [
          { label: 'Items listed', value: String(filteredProducts.length) },
          { label: 'Sales amount', value: formatMoney(revTotal) },
        ],
        columns: colMeta.filter((c) => show.has(c.key)),
        rows: filteredProducts.map((p, i) => ({
          rank: i + 1,
          name: p.name,
          qty: formatTopProductQty(p),
          revenue: formatAmount(p.revenue),
        })),
        footerNote: 'For cost and margin by item, open Item Profit.',
      });
    }

    if (activeTab === 'bills') {
      if (!data) return '';
      const rows = listSearch.trim() ? filteredBills : periodBills;
      if (!rows.length && !(selectedBill?.items?.length)) return '';
      const show = new Set(visibleBillCols);
      const colMeta: { key: BillColKey; label: string; align?: 'left' | 'right' }[] = [
        { key: 'invoiceNumber', label: 'Invoice #' },
        { key: 'date', label: 'Date' },
        { key: 'time', label: 'Time' },
        { key: 'customerName', label: 'Customer' },
        { key: 'salesman', label: 'Salesman' },
        { key: 'paymentMethod', label: 'Payment' },
        { key: 'itemCount', label: 'Lines', align: 'right' },
        { key: 'subtotal', label: 'Subtotal', align: 'right' },
        { key: 'discount', label: 'Discount', align: 'right' },
        ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const }] : []),
        { key: 'total', label: 'Total', align: 'right' },
        ...(showProfit ? [{ key: 'profit' as const, label: 'GP', align: 'right' as const }] : []),
        { key: 'creditAmount', label: 'Credit', align: 'right' },
        { key: 'notes', label: 'Notes' },
      ];
      return buildSimpleA4TableHtml({
        ...reportBase,
        title: 'Sales Bills',
        subtitle: data.billsTruncated
          ? `Showing ${periodBills.length} of ${data.billsTotal ?? periodBills.length} bills (period totals use full set)`
          : selectedBill
            ? `Detail: ${selectedBill.invoiceNumber}`
            : undefined,
        tableTitle: 'Invoice register',
        kpis: [
          { label: 'Bills listed', value: String(rows.length) },
          {
            label: 'Listed total',
            value: formatMoney(rows.reduce((s, b) => s + (Number(b.total) || 0), 0)),
          },
          { label: 'Period net', value: formatMoney(metrics.totalRevenue) },
        ],
        columns: colMeta.filter((c) => show.has(c.key)),
        rows: rows.map((inv) => ({
          invoiceNumber: inv.invoiceNumber,
          date: formatReportDate(inv.createdAt),
          time: formatReportTime(inv.createdAt),
          customerName: inv.customerName || '—',
          salesman: inv.salesman?.trim() || '—',
          paymentMethod: paymentMethodLabel(inv.paymentMethod),
          itemCount: inv.itemCount,
          subtotal: formatAmount(inv.subtotal ?? 0),
          discount: formatAmount(inv.discount ?? 0),
          tax: formatAmount(inv.tax ?? 0),
          total: formatAmount(inv.total),
          profit: inv.profit != null ? formatAmount(inv.profit) : '—',
          creditAmount: formatAmount(inv.creditAmount ?? 0),
          notes: inv.notes?.trim() || '—',
        })),
        sections:
          selectedBill && selectedBill.items?.length
            ? [
                {
                  title: `Line detail · ${selectedBill.invoiceNumber}${
                    selectedBill.salesman?.trim() ? ` · ${selectedBill.salesman.trim()}` : ''
                  }`,
                  columns: [
                    { key: 'name', label: 'Item' },
                    { key: 'qty', label: 'Qty', align: 'right' as const },
                    { key: 'total', label: 'Total', align: 'right' as const },
                  ],
                  rows: selectedBill.items.map((it) => ({
                    name: it.productName || '—',
                    qty: formatAnalyticsLineQty(it),
                    total: formatAmount(it.total),
                  })),
                },
              ]
            : undefined,
      });
    }

    // Day-wise (default)
    const trend = data?.trend ?? [];
    if (!trend.length) return '';
    const dayRows = [...trend].reverse();
    const show = new Set(visibleDayCols);

    const enriched = dayRows.map((row) => {
      const gross = Number(row.gross ?? row.revenue) || 0;
      const returnAmount =
        row.returnAmount != null
          ? Number(row.returnAmount) || 0
          : Math.max(0, gross - (Number(row.revenue) || 0));
      const revenue = Number(row.revenue) || 0;
      const profit = Number(row.profit) || 0;
      const transactions = Number(row.transactions) || 0;
      const returns = Number(row.returns) || 0;
      const avgBill = transactions > 0 ? revenue / transactions : 0;
      const margin = revenue > 0 && showProfit ? (profit / revenue) * 100 : 0;
      return {
        date: formatReportDate(row.key),
        transactions,
        returns,
        returnAmount: formatAmount(returnAmount),
        gross: formatAmount(gross),
        revenue: formatAmount(revenue),
        avgBill: formatAmount(avgBill),
        profit: formatAmount(profit),
        margin: showProfit ? `${margin.toFixed(1)}%` : '',
        _gross: gross,
        _returnAmount: returnAmount,
        _revenue: revenue,
        _profit: profit,
        _avgBill: avgBill,
      };
    });

    const billsSum = enriched.reduce((s, r) => s + r.transactions, 0);
    const returnsSum = enriched.reduce((s, r) => s + r.returns, 0);
    const returnAmtSum = enriched.reduce((s, r) => s + r._returnAmount, 0);
    const grossSum = enriched.reduce((s, r) => s + r._gross, 0);
    const salesSum = enriched.reduce((s, r) => s + r._revenue, 0);
    const profitSum = enriched.reduce((s, r) => s + r._profit, 0);
    const avgBillTotal = billsSum > 0 ? salesSum / billsSum : 0;
    const marginTotal = salesSum > 0 && showProfit ? (profitSum / salesSum) * 100 : 0;

    const colMeta: {
      key: DaywiseColKey;
      label: string;
      align?: 'left' | 'right';
    }[] = [
      { key: 'date', label: 'Date' },
      { key: 'transactions', label: 'Bills', align: 'right' },
      { key: 'returns', label: 'Ret. #', align: 'right' },
      { key: 'returnAmount', label: 'Returns', align: 'right' },
      { key: 'gross', label: 'Gross', align: 'right' },
      { key: 'revenue', label: 'Net Sales', align: 'right' },
      { key: 'avgBill', label: 'Avg bill', align: 'right' },
      ...(showProfit
        ? [
            { key: 'profit' as const, label: 'GP', align: 'right' as const },
            { key: 'margin' as const, label: 'Margin %', align: 'right' as const },
          ]
        : []),
    ];
    const columns = colMeta.filter((c) => show.has(c.key));

    return buildSimpleA4TableHtml({
      ...reportBase,
      title: 'Sales Report',
      subtitle: `Avg bill ${formatMoney(metrics.avgTransactionValue)} · Net items ${
        metrics.itemsSold - metrics.itemsReturned
      }`,
      tableTitle: 'Day-wise sales',
      kpis: [
        { label: 'Gross sales', value: formatMoney(metrics.grossRevenue) },
        {
          label: 'Returns',
          value: formatMoney(metrics.totalRefunds),
          hint: `${metrics.totalReturns} return(s)`,
        },
        {
          label: 'Net sales',
          value: formatMoney(metrics.totalRevenue),
          hint: vsPriorHint,
        },
        { label: 'Bills', value: String(metrics.totalTransactions) },
        ...(showProfit
          ? [
              {
                label: 'Gross profit',
                value: formatMoney(metrics.totalProfit),
                hint: `${metrics.profitMargin.toFixed(1)}% margin`,
              },
            ]
          : [
              {
                label: 'Avg bill',
                value: formatMoney(metrics.avgTransactionValue),
              },
            ]),
      ],
      columns,
      rows: enriched,
      totalsRow: {
        date: 'Total',
        transactions: billsSum,
        returns: returnsSum,
        returnAmount: formatAmount(returnAmtSum),
        gross: formatAmount(grossSum),
        revenue: formatAmount(salesSum),
        avgBill: formatAmount(avgBillTotal),
        profit: showProfit ? formatAmount(profitSum) : '',
        margin: showProfit ? `${marginTotal.toFixed(1)}%` : '',
      },
    });
  }, [
    activeTab,
    saleReturns,
    filteredReturns,
    selectedReturn,
    reportBase,
    formatMoney,
    formatAmount,
    enablePurchases,
    compare,
    filteredProducts,
    shopType,
    data,
    listSearch,
    filteredBills,
    periodBills,
    selectedBill,
    metrics,
    showProfit,
    vsPriorHint,
    visibleDayCols,
    visibleBillCols,
    visibleReturnCols,
    visibleProductCols,
    visibleCompareCols,
    taxEnabled,
  ]);

  const printReport = useCallback(() => {
    if (!reportHtml) return;
    const fallback =
      activeTab === 'returns'
        ? 'Sale Returns Report'
        : activeTab === 'compare'
          ? 'Sale vs Purchase'
          : activeTab === 'products'
            ? 'Top Items'
            : activeTab === 'bills'
              ? 'Sales Bill List'
              : 'Sales Report';
    const ok = openPrintDocument(reportHtml, titleFromPrintHtml(reportHtml, fallback));
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [reportHtml, activeTab, toast]);

  const exportCsv = useCallback(() => {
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
          date: formatFullDate(inv.createdAt, true),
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
          { key: 'date', label: 'Date' },
          { key: 'total', label: 'Total' },
        ],
        saleReturns.rows.map((r) => ({
          returnNumber: r.returnNumber,
          invoiceNumber: r.invoiceNumber || '',
          customer: r.customerName || '',
          date: formatFullDate(r.createdAt),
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
          day: formatFullDate(d.day),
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
    const trend = data?.trend ?? [];
    const n = downloadCsv(
      `sales-trend-${todayCsvStamp()}.csv`,
      [
        { key: 'day', label: 'Day' },
        { key: 'gross', label: 'Gross' },
        { key: 'returnAmount', label: 'Returns' },
        { key: 'returnCount', label: 'Ret. #' },
        { key: 'revenue', label: 'Net sales' },
        { key: 'transactions', label: 'Bills' },
        { key: 'avgBill', label: 'Avg bill' },
        ...(showProfit
          ? [
              { key: 'profit', label: 'Profit' },
              { key: 'margin', label: 'Margin %' },
            ]
          : []),
      ],
      [...trend].reverse().map((r) => {
        const gross = Number(r.gross ?? r.revenue) || 0;
        const returnAmount =
          r.returnAmount != null
            ? Number(r.returnAmount) || 0
            : Math.max(0, gross - (Number(r.revenue) || 0));
        const revenue = Number(r.revenue) || 0;
        const transactions = Number(r.transactions) || 0;
        const profit = Number(r.profit) || 0;
        return {
          day: formatFullDate(r.key),
          gross,
          returnAmount,
          returnCount: r.returns,
          revenue,
          transactions,
          avgBill: transactions > 0 ? revenue / transactions : 0,
          profit,
          margin: revenue > 0 && showProfit ? (profit / revenue) * 100 : 0,
        };
      })
    );
    toast({ title: 'CSV exported', description: `${n} row(s)` });
  }, [
    activeTab,
    periodBills,
    data,
    topProducts,
    saleReturns,
    enablePurchases,
    compare,
    showProfit,
    toast,
  ]);

  const tabLoading =
    activeTab === 'returns'
      ? returnsLoading
      : activeTab === 'compare'
        ? compareLoading
        : loading;

  const canExport =
    activeTab === 'returns'
      ? !!saleReturns?.rows.length
      : activeTab === 'compare'
        ? !!compare?.days.length
        : activeTab === 'products'
          ? topProducts.length > 0
          : activeTab === 'bills'
            ? periodBills.length > 0
            : (data?.trend?.length ?? 0) > 0;

  const nudgePreviewZoom = (dir: -1 | 1) => {
    if (previewZoom === 'fit') {
      setPreviewZoom(dir > 0 ? 1 : 0.75);
      return;
    }
    const idx = PREVIEW_ZOOM_STEPS.indexOf(previewZoom);
    const next = PREVIEW_ZOOM_STEPS[Math.min(PREVIEW_ZOOM_STEPS.length - 1, Math.max(0, idx + dir))];
    setPreviewZoom(next);
  };

  const scrollPreviewPage = useCallback((page: number) => {
    previewRef.current?.scrollToPage(page);
  }, []);

  const runPreviewFind = useCallback((query: string) => {
    const q = query.trim();
    if (!q) {
      previewRef.current?.clearFind();
      setFindInfo({ matchCount: 0, activeIndex: 0 });
      return;
    }
    const result = previewRef.current?.find(q) ?? { matchCount: 0, activeIndex: 0 };
    setFindInfo(result);
  }, []);

  const openPreviewFind = useCallback(() => {
    setFindOpen(true);
    window.requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!findOpen) return;
      runPreviewFind(findQuery);
    }, 120);
    return () => window.clearTimeout(t);
  }, [findQuery, reportHtml, findOpen, runPreviewFind]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        const t = e.target;
        if (t instanceof HTMLElement && t.closest('textarea, [contenteditable="true"]')) return;
        e.preventDefault();
        openPreviewFind();
        return;
      }
      if (e.key === 'Escape' && findOpen) {
        e.preventDefault();
        closePreviewFind();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [findOpen, openPreviewFind, closePreviewFind]);

  const emptyMessage =
    activeTab === 'returns'
      ? 'No sale returns in selected period'
      : activeTab === 'compare'
        ? 'No activity in range'
        : activeTab === 'products'
          ? 'No item sales in this period'
          : activeTab === 'bills'
            ? 'No bills in selected period'
            : 'No day-wise data';

  return (
    <PageShell fillViewport className="flex min-h-0 flex-col gap-2">
      <PageTitleBar
        title="Sales Report"
        icon={BarChart3}
        className="pb-1.5"
        actions={
          <div className="flex max-w-full flex-wrap overflow-hidden rounded-md border">
            {visibleTabs.map((t) => (
              <Button
                key={t.id}
                type="button"
                size="sm"
                variant={activeTab === t.id ? 'default' : 'ghost'}
                className="h-7 rounded-none px-2 text-xs"
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </Button>
            ))}
          </div>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[260px_1fr]">
          <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="space-y-2 border-b border-border/50 p-2.5">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Period</Label>
                  <Select value={dateRange} onValueChange={(v) => setDateRange(v as DateRange)}>
                    <SelectTrigger className="h-8 text-xs" aria-label="Period">
                      <SelectValue placeholder="Period" />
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
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label htmlFor="salesFrom" className="text-[11px] text-muted-foreground">
                        From
                      </Label>
                      <Input
                        id="salesFrom"
                        type="date"
                        value={customStart}
                        onChange={(e) => setCustomStart(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="salesTo" className="text-[11px] text-muted-foreground">
                        To
                      </Label>
                      <Input
                        id="salesTo"
                        type="date"
                        value={customEnd}
                        onChange={(e) => setCustomEnd(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                )}
                {(activeTab === 'bills' ||
                  activeTab === 'returns' ||
                  activeTab === 'products') && (
                  <div className="space-y-1">
                    <Label htmlFor="salesSearch" className="text-[11px] text-muted-foreground">
                      Search
                    </Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="salesSearch"
                        value={listSearch}
                        onChange={(e) => setListSearch(e.target.value)}
                        placeholder={
                          activeTab === 'products'
                            ? 'Item name…'
                            : activeTab === 'bills'
                              ? 'Invoice # or customer…'
                              : 'Return # or customer…'
                        }
                        className="h-8 pl-7 text-xs"
                      />
                    </div>
                  </div>
                )}

                {activeColumnPicker && (
                  <div className="space-y-1 border-t border-border/50 pt-2">
                    <Label className="text-[11px] text-muted-foreground">Columns</Label>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                      {activeColumnPicker.defs.map((c) => (
                        <label
                          key={c.key}
                          className={cn(
                            'flex items-center gap-1.5 text-[11px]',
                            c.locked ? 'opacity-70' : 'cursor-pointer'
                          )}
                        >
                          <Checkbox
                            checked={activeColumnPicker.visible.includes(c.key)}
                            disabled={c.locked}
                            onCheckedChange={() => activeColumnPicker.toggle(c.key)}
                            className="h-3.5 w-3.5"
                          />
                          {c.label}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {(activeTab === 'bills' || activeTab === 'returns') && (
                <>
                  <div className="border-b border-border/50 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    {activeTab === 'bills' ? 'Bills' : 'Returns'}
                    {(selectedBillId || selectedReturnId) && (
                      <button
                        type="button"
                        className="ml-2 normal-case font-normal tracking-normal text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          setSelectedBillId(null);
                          setSelectedReturnId(null);
                        }}
                      >
                        Clear detail
                      </button>
                    )}
                  </div>
                  <div className="app-h-scroll min-h-0 flex-1">
                    {tabLoading ? (
                      <div className="flex h-20 items-center justify-center">
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                      </div>
                    ) : activeTab === 'bills' ? (
                      !filteredBills.length ? (
                        <p className="p-3 text-center text-[11px] text-muted-foreground">{emptyMessage}.</p>
                      ) : (
                        <ul>
                          {data?.billsTruncated ? (
                            <li className="border-b border-border/40 bg-muted/30 px-2.5 py-1.5 text-[10px] text-muted-foreground">
                              Showing {periodBills.length} of {data.billsTotal} — totals use full
                              period.
                            </li>
                          ) : null}
                          {filteredBills.map((inv) => (
                            <li key={inv.id}>
                              <button
                                type="button"
                                className={cn(
                                  'w-full border-b border-border/40 px-2.5 py-1.5 text-left transition-colors',
                                  selectedBillId === inv.id ? 'bg-primary/10' : 'hover:bg-muted/50'
                                )}
                                onClick={() =>
                                  setSelectedBillId((prev) => (prev === inv.id ? null : inv.id))
                                }
                              >
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="truncate font-mono text-[11px] font-medium">
                                    {inv.invoiceNumber}
                                  </span>
                                  <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">
                                    {formatMoney(inv.total)}
                                  </span>
                                </div>
                                <div className="truncate text-[10px] text-muted-foreground">
                                  {inv.customerName || '—'} · {formatReportDate(inv.createdAt)} ·{' '}
                                  {inv.itemCount} lines
                                </div>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )
                    ) : !filteredReturns.length ? (
                      <p className="p-3 text-center text-[11px] text-muted-foreground">{emptyMessage}.</p>
                    ) : (
                      <ul>
                        {filteredReturns.map((r) => (
                          <li key={r.id}>
                            <button
                              type="button"
                              className={cn(
                                'w-full border-b border-border/40 px-2.5 py-1.5 text-left transition-colors',
                                selectedReturnId === r.id ? 'bg-primary/10' : 'hover:bg-muted/50'
                              )}
                              onClick={() =>
                                setSelectedReturnId((prev) => (prev === r.id ? null : r.id))
                              }
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="truncate font-mono text-[11px] font-medium">
                                  {r.returnNumber}
                                </span>
                                <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">
                                  {formatMoney(r.total)}
                                </span>
                              </div>
                              <div className="truncate text-[10px] text-muted-foreground">
                                {r.invoiceNumber || '—'} · {r.customerName || '—'} ·{' '}
                                {formatReportDate(r.createdAt)}
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}

              {activeTab === 'products' && (
                <div className="app-h-scroll min-h-0 flex-1">
                  <div className="border-b border-border/50 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Top items
                  </div>
                  {loading ? (
                    <div className="flex h-20 items-center justify-center">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : !filteredProducts.length ? (
                    <p className="p-3 text-center text-[11px] text-muted-foreground">{emptyMessage}.</p>
                  ) : (
                    <ul>
                      {filteredProducts.slice(0, 40).map((p, i) => (
                        <li
                          key={p.productId || p.name}
                          className="flex items-baseline justify-between gap-2 border-b border-border/40 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="truncate">
                            <span className="text-muted-foreground">{i + 1}. </span>
                            {p.name}
                          </span>
                          <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">
                            {formatMoney(p.revenue)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="border-t border-border/50 px-2.5 py-2 text-[10px] leading-snug text-muted-foreground">
                    Cost &amp; margin:{' '}
                    <Link to="/item-profit" className="underline underline-offset-2 hover:text-foreground">
                      Item Profit
                    </Link>
                  </p>
                </div>
              )}

              {(activeTab === 'trend' || activeTab === 'compare') && lowStock.length > 0 && (
                <div className="max-h-[35%] shrink-0 overflow-hidden border-b border-border/50">
                  <div className="flex items-center justify-between gap-2 border-b border-border/50 px-2.5 py-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                      Low stock · {lowStock.length}
                    </span>
                    <Link
                      to="/products"
                      className="text-[10px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    >
                      Products
                    </Link>
                  </div>
                  <div className="app-h-scroll max-h-full">
                    {lowStock.slice(0, 20).map((p) => {
                      const pack = Number(p.unitsPerPack) || 0;
                      const stockLabel =
                        pack > 1
                          ? formatStripTabStockDisplay(
                              Number(p.stock) || 0,
                              Number(p.looseQty) || 0,
                              pack,
                              'Pack'
                            )
                          : String(Number(p.stock) || 0);
                      return (
                        <div
                          key={p.id}
                          className="border-b border-border/40 px-2.5 py-1 text-[11px]"
                        >
                          <div className="truncate font-medium">{p.name}</div>
                          <div className="text-[10px] text-muted-foreground">
                            {stockLabel}
                            {p.reorderLevel != null ? ` · reorder ${p.reorderLevel}` : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(activeTab === 'trend' || activeTab === 'compare') && (
                <div className="app-h-scroll min-h-0 flex-1" />
              )}
            </div>
          </aside>

          <section className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-neutral-200/70 dark:bg-neutral-950/50">
            <div className="grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 bg-card px-2">
              <div className="min-w-0" />
              <ReportPreviewPageNav
                currentPage={previewPages.currentPage}
                totalPages={previewPages.totalPages}
                disabled={!reportHtml}
                onPrev={() => scrollPreviewPage(previewPages.currentPage - 1)}
                onNext={() => scrollPreviewPage(previewPages.currentPage + 1)}
                onGoToPage={scrollPreviewPage}
              />

              <div className="flex min-w-0 items-center justify-end gap-0.5">
                <ReportOrientationToggle
                  value={pageOrientation}
                  onChange={setPageOrientation}
                  disabled={!reportHtml}
                />
                <div className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className={cn('h-7 w-7 px-0', findOpen && 'bg-muted')}
                  disabled={!reportHtml}
                  onClick={() => (findOpen ? closePreviewFind() : openPreviewFind())}
                  title="Find in report (Ctrl+F)"
                >
                  <Search className="h-3.5 w-3.5" />
                </Button>
                <div className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-xs"
                  disabled={!reportHtml}
                  onClick={printReport}
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Print</span>
                </Button>
                <Popover open={exportOpen} onOpenChange={setExportOpen}>
                  <PopoverTrigger asChild>
                    <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs">
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Export</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-44 p-1">
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                      disabled={!canExport}
                      onClick={() => {
                        exportCsv();
                        setExportOpen(false);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV spreadsheet
                    </button>
                    <p className="px-2 pb-1.5 pt-1 text-[10px] leading-snug text-muted-foreground">
                      For PDF use Print → Save as PDF
                    </p>
                  </PopoverContent>
                </Popover>
                <div className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 px-0"
                  onClick={() => setPreviewZoom('fit')}
                  title="Fit width"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 px-0"
                  disabled={previewZoom !== 'fit' && previewZoom <= PREVIEW_ZOOM_STEPS[0]}
                  onClick={() => nudgePreviewZoom(-1)}
                  title="Zoom out"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <span className="hidden min-w-[2.5rem] text-center text-[10px] tabular-nums text-muted-foreground sm:inline">
                  {previewZoom === 'fit' ? 'Fit' : `${Math.round(previewZoom * 100)}%`}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 px-0"
                  disabled={
                    previewZoom !== 'fit' &&
                    previewZoom >= PREVIEW_ZOOM_STEPS[PREVIEW_ZOOM_STEPS.length - 1]
                  }
                  onClick={() => nudgePreviewZoom(1)}
                  title="Zoom in"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </Button>
                <div className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 px-0"
                  disabled={tabLoading}
                  onClick={() => setRefreshKey((k) => k + 1)}
                  title="Refresh"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', tabLoading && 'animate-spin')} />
                </Button>
              </div>
            </div>

            {findOpen && (
              <div className="absolute right-3 top-11 z-20 flex items-center gap-1 rounded-md border border-border/80 bg-card px-1.5 py-1 shadow-md">
                <Input
                  ref={findInputRef}
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (!findQuery.trim()) return;
                      let result: PrintPreviewFindResult | undefined;
                      if (!findInfo.matchCount) {
                        result = previewRef.current?.find(findQuery);
                      } else {
                        result = e.shiftKey
                          ? previewRef.current?.findPrev()
                          : previewRef.current?.findNext();
                      }
                      if (result) setFindInfo(result);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      closePreviewFind();
                    }
                  }}
                  placeholder="Find in report"
                  className="h-7 w-44 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
                  aria-label="Find in report"
                />
                <span className="min-w-[2.75rem] shrink-0 text-center text-[10px] tabular-nums text-muted-foreground">
                  {findQuery.trim()
                    ? findInfo.matchCount
                      ? `${findInfo.activeIndex}/${findInfo.matchCount}`
                      : '0/0'
                    : '—'}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 shrink-0 px-0"
                  disabled={!findQuery.trim() || findInfo.matchCount === 0}
                  onClick={() => {
                    const result = previewRef.current?.findPrev();
                    if (result) setFindInfo(result);
                  }}
                  title="Previous match"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 shrink-0 px-0"
                  disabled={!findQuery.trim() || findInfo.matchCount === 0}
                  onClick={() => {
                    const result = previewRef.current?.findNext();
                    if (result) setFindInfo(result);
                  }}
                  title="Next match"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 shrink-0 px-0"
                  onClick={closePreviewFind}
                  title="Close find"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}

            <div className="min-h-0 flex-1 p-3">
              {tabLoading ? (
                <div className="flex h-full items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : reportHtml ? (
                <PrintPreviewFrame
                  ref={previewRef}
                  html={reportHtml}
                  variant="a4"
                  orientation={pageOrientation}
                  scale={previewZoom === 'fit' ? undefined : previewZoom}
                  onPageInfo={setPreviewPages}
                  className="h-full min-h-0 rounded-sm bg-transparent"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  {emptyMessage}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
