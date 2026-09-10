import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePermissions } from '@/hooks/usePermissions';
import { htmlFromPreview, titleFromPrintHtml, type PrintPageOrientation } from '@/lib/print';
import { simpleA4ToJsreport, type JsreportTablePayload } from '@/lib/reportJsreport';
import { useJsreportHtml } from '@/hooks/useJsreportHtml';
import { openPrintDocument } from '@/lib/print/utils';
import {
  PrintPreviewFrame,
  type PrintPreviewHandle,
  type PrintPreviewPageInfo,
  type PrintPreviewFindResult,
} from '@/components/PrintPreviewFrame';
import { ReportOrientationToggle } from '@/components/ReportOrientationToggle';
import { ReportPreviewPageNav } from '@/components/ReportPreviewPageNav';
import { ReportStudioAsideHeader } from '@/components/ReportStudioAsideHeader';
import {
  ReportStudioAsideScroll,
  ReportStudioFilterSection,
  ReportFilterField,
  reportFilterSearchInputClass,
  reportFilterInputClass,
  reportFilterSelectContentClass,
} from '@/components/ReportStudioAsideLayout';
import { ReportPeriodSelect } from '@/components/ReportPeriodSelect';
import { ReportMultiFilter } from '@/components/ReportMultiFilter';
import { ReportColumnsCollapsible } from '@/components/ReportColumnsCollapsible';
import { useReportPeriodRange } from '@/hooks/useReportPeriodRange';
import {
  ReportItemProductFilter,
  type ReportItemPick,
} from '@/components/analytics/ReportItemProductFilter';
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
  ChevronUp,
  ChevronDown,
  ChevronLeft,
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
  type SaleUnit,
} from '@/lib/looseStock';
import { getEditionShopFallback } from '@/lib/branding';
import { paymentMethodLabel, getInvoicePaymentSplit, PAYMENT_METHOD_OPTIONS } from '@/lib/paymentSplit';
import {
  pickReportColumns,
  reportSnColDefEntry,
  formatReportDate,
  formatReportDateTime,
  formatReportPeriod,
  reportAppliedFiltersLine,
  reportSectionHeading,
  reportDateColMeta,
  reportDateColMetaLeft,
  reportDateTimeColMeta,
  reportTimestampCells,
  withReportSerial,
} from '@/lib/reportColumns';

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;

type DaywiseColKey =
  | 'date'
  | 'transactions'
  | 'returns'
  | 'returnAmount'
  | 'gross'
  | 'discount'
  | 'tax'
  | 'revenue'
  | 'avgBill'
  | 'profit'
  | 'margin';

const DAYWISE_COL_DEFS: { key: DaywiseColKey; label: string; locked?: boolean }[] = [
  { ...reportDateColMetaLeft(), locked: true },
  { key: 'transactions', label: 'Bills' },
  { key: 'returns', label: 'Ret. #' },
  { key: 'returnAmount', label: 'Returns' },
  { key: 'gross', label: 'Gross' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'avgBill', label: 'Avg bill' },
  { key: 'profit', label: 'GP' },
  { key: 'margin', label: 'Margin %' },
  { key: 'revenue', label: 'Net Sales', locked: true },
];

const DEFAULT_DAYWISE_COLS: DaywiseColKey[] = [
  'date',
  'transactions',
  'returns',
  'returnAmount',
  'gross',
  'discount',
  'tax',
  'profit',
  'revenue',
];

type BillColKey =
  | 'sn'
  | 'invoiceNumber'
  | 'date'
  | 'dateTime'
  | 'customerName'
  | 'salesman'
  | 'createdByName'
  | 'paymentMethod'
  | 'itemCount'
  | 'subtotal'
  | 'discount'
  | 'tax'
  | 'total'
  | 'profit'
  | 'returnAmount'
  | 'creditAmount'
  | 'notes';
const BILL_COL_DEFS: { key: BillColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'invoiceNumber', label: 'Invoice #', locked: true },
  { key: 'customerName', label: 'Customer' },
  { key: 'salesman', label: 'Salesman' },
  { key: 'createdByName', label: 'User' },
  { key: 'paymentMethod', label: 'Payment' },
  { key: 'itemCount', label: 'Items' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'profit', label: 'GP' },
  { key: 'returnAmount', label: 'Returns' },
  { key: 'creditAmount', label: 'Credit' },
  { key: 'notes', label: 'Notes' },
  reportDateColMeta(),
  reportDateTimeColMeta(),
  { key: 'total', label: 'Total', locked: true },
];
const DEFAULT_BILL_COLS: BillColKey[] = [
  'sn',
  'invoiceNumber',
  'customerName',
  'salesman',
  'createdByName',
  'paymentMethod',
  'itemCount',
  'subtotal',
  'discount',
  'tax',
  'profit',
  'returnAmount',
  'dateTime',
  'total',
];
const DEFAULT_SALESMAN_DETAIL_COLS: BillColKey[] = DEFAULT_BILL_COLS.filter(
  (k) => k !== 'createdByName'
);

type ProductColKey = 'sn' | 'name' | 'qty' | 'discount' | 'tax' | 'revenue';
const PRODUCT_COL_DEFS: { key: ProductColKey; label: string; locked?: boolean }[] = [
  { ...reportSnColDefEntry(), locked: true },
  { key: 'name', label: 'Item', locked: true },
  { key: 'qty', label: 'Qty' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'revenue', label: 'Sales', locked: true },
];
const DEFAULT_PRODUCT_COLS: ProductColKey[] = ['sn', 'name', 'qty', 'discount', 'tax', 'revenue'];

type ItemHistoryColKey =
  | 'sn'
  | 'invoiceNumber'
  | 'customerName'
  | 'dateTime'
  | 'qty'
  | 'rate'
  | 'discount'
  | 'tax'
  | 'amount';
const ITEM_HISTORY_COL_DEFS: { key: ItemHistoryColKey; label: string; locked?: boolean }[] = [
  { ...reportSnColDefEntry(), locked: true },
  { key: 'invoiceNumber', label: 'Bill #', locked: true },
  { key: 'customerName', label: 'Customer' },
  reportDateTimeColMeta(),
  { key: 'qty', label: 'Qty' },
  { key: 'rate', label: 'Rate' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'amount', label: 'Amount', locked: true },
];
const DEFAULT_ITEM_HISTORY_COLS: ItemHistoryColKey[] = [
  'sn',
  'invoiceNumber',
  'customerName',
  'dateTime',
  'qty',
  'rate',
  'discount',
  'tax',
  'amount',
];

type GroupDim = 'customer' | 'company' | 'category';
type GroupColKey = 'sn' | 'name' | 'bills' | 'qty' | 'discount' | 'tax' | 'amount';
const GROUP_COL_DEFS: { key: GroupColKey; label: string; locked?: boolean }[] = [
  { ...reportSnColDefEntry(), locked: true },
  { key: 'name', label: 'Name', locked: true },
  { key: 'bills', label: 'Bills' },
  { key: 'qty', label: 'Qty' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'amount', label: 'Amount', locked: true },
];
const DEFAULT_GROUP_COLS: GroupColKey[] = ['sn', 'name', 'bills', 'qty', 'discount', 'tax', 'amount'];
const GROUP_DIM_LABEL: Record<GroupDim, string> = {
  customer: 'Customer',
  company: 'Company',
  category: 'Category',
};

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
  { ...reportDateColMetaLeft('day'), locked: true },
  { key: 'sales', label: 'Sale amt' },
  { key: 'discounts', label: 'Discount' },
  { key: 'saleReturns', label: 'Sale ret.' },
  { key: 'netSales', label: 'Net sale', locked: true },
  { key: 'purchases', label: 'Pur. amt' },
  { key: 'purchaseReturns', label: 'Pur. ret.' },
  { key: 'netPurchases', label: 'Net purch.', locked: true },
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
function uniqueSorted(values: Iterable<string>): string[] {
  return Array.from(new Set(values)).filter(Boolean).sort((a, b) => a.localeCompare(b));
}

function namedOrFallback(raw: string | undefined, fallback: string) {
  return (raw || '').trim() || fallback;
}

type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number];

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

type TabId =
  | 'bills'
  | 'detail'
  | 'invoice'
  | 'salesmanSummary'
  | 'salesmanDetail'
  | 'userSummary'
  | 'userDetail'
  | 'products'
  | 'itemHistory'
  | 'groups'
  | 'collection'
  | 'discounts'
  | 'trend'
  | 'returns'
  | 'compare';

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
  discount?: number;
  tax?: number;
}

interface AnalyticsTopProduct {
  productId?: string;
  name: string;
  quantity: number;
  quantityTablets: number;
  pack: number;
  unit: string;
  revenue: number;
  discount?: number;
  tax?: number;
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
  lineId?: string;
  quantity: number;
  saleUnit?: SaleUnit | string;
  unitsPerPack?: number;
  company?: string;
  category?: string;
  sellingPrice?: number;
  discount?: number;
  discountPercent?: number;
  tax?: number;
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

function analyticsLineRate(it: {
  sellingPrice?: number;
  quantity?: number;
  total?: number;
}): number {
  const price = Number(it.sellingPrice);
  if (Number.isFinite(price) && price > 0) return price;
  const qty = Number(it.quantity) || 0;
  if (qty) return (Number(it.total) || 0) / qty;
  return 0;
}

function analyticsLineDiscountParts(it: {
  sellingPrice?: number;
  quantity?: number;
  total?: number;
  discount?: number;
  discountPercent?: number;
}): { pct: number; amt: number } {
  const amt = Math.max(0, Number(it.discount) || 0);
  const storedPct = Number(it.discountPercent) || 0;
  if (storedPct > 0.001) return { pct: Math.round(storedPct * 100) / 100, amt };
  const qty = Number(it.quantity) || 0;
  const gross = Number(it.total) || analyticsLineRate(it) * qty;
  const pct = gross > 0.001 && amt > 0.001 ? Math.round((amt / gross) * 10000) / 100 : 0;
  return { pct, amt };
}

function analyticsLineGross(it: {
  sellingPrice?: number;
  quantity?: number;
  total?: number;
}): number {
  const qty = Number(it.quantity) || 0;
  const fromRate = analyticsLineRate(it) * qty;
  if (fromRate > 0.001) return Math.round(fromRate * 100) / 100;
  return Math.max(0, Number(it.total) || 0);
}

function analyticsLineNet(it: {
  sellingPrice?: number;
  quantity?: number;
  total?: number;
  discount?: number;
  discountPercent?: number;
}): number {
  const stored = Number(it.total);
  if (Number.isFinite(stored) && stored > 0.001) return Math.round(stored * 100) / 100;
  const { amt } = analyticsLineDiscountParts(it);
  const gross = analyticsLineGross(it);
  return Math.max(0, Math.round((gross - amt) * 100) / 100);
}

function returnLineFingerprint(it: {
  productId?: string;
  productName?: string;
  quantity?: number;
}): string {
  const id = String(it.productId || '').trim();
  const name = (it.productName || '').trim().toLowerCase();
  const qty = Number(it.quantity) || 0;
  return `${id || name}|${qty}`;
}

function saleItemsWithoutAppendedReturns(
  items: AnalyticsBillItem[],
  returnRows: SaleReturnRow[]
): AnalyticsBillItem[] {
  const pool = returnRows.flatMap((r) => r.items || []);
  if (!items.length || !pool.length) return items;
  const sale = [...items];
  const unused = [...pool];
  while (sale.length > 1) {
    const last = sale[sale.length - 1];
    const idx = unused.findIndex((ri) => returnLineFingerprint(ri) === returnLineFingerprint(last));
    if (idx < 0) break;
    const earlier = sale.slice(0, -1).some(
      (s) =>
        (last.productId && s.productId === last.productId) ||
        (s.productName || '').trim().toLowerCase() === (last.productName || '').trim().toLowerCase()
    );
    if (!earlier) break;
    sale.pop();
    unused.splice(idx, 1);
  }
  return sale;
}

function billLooksLikeReturnEcho(bill: AnalyticsBill, returnRows: SaleReturnRow[]): boolean {
  const items = bill.items || [];
  if (!items.length || !returnRows.length) return false;
  const num = (bill.invoiceNumber || '').trim().toUpperCase();
  if (num.startsWith('RET')) return true;
  if (returnRows.some((r) => r.id === bill.id || (r.returnNumber && r.returnNumber === bill.invoiceNumber))) {
    return true;
  }
  const retItems = returnRows.flatMap((r) => r.items || []);
  if (!retItems.length) return false;
  const itemsMatch = items.every((ni) =>
    retItems.some((ri) => returnLineFingerprint(ri) === returnLineFingerprint(ni))
  );
  if (!itemsMatch) return false;
  const nextTotal = Number(bill.total) || 0;
  return returnRows.some((r) => Math.abs((Number(r.total) || 0) - nextTotal) < 0.05);
}

function allocateInvoiceLineReturns(
  saleItems: AnalyticsBillItem[],
  returnRows: SaleReturnRow[],
  billReturnTotal = 0
): number[] {
  const lineNets = saleItems.map((it) => {
    const { amt } = analyticsLineDiscountParts(it);
    const gross = analyticsLineGross(it);
    return Math.max(0, Math.round((gross - amt) * 100) / 100);
  });
  const saleSum = lineNets.reduce((s, n) => s + n, 0);
  if (billReturnTotal > 0.001 && saleSum > 0 && Math.abs(billReturnTotal - saleSum) < 0.05) {
    return lineNets;
  }
  const allocated = saleItems.map(() => 0);
  for (const ret of returnRows) {
    for (const it of ret.items || []) {
      const amt = analyticsLineNet(it);
      if (!(amt > 0.001)) continue;
      let idx = -1;
      const lineId = String(it.lineId || '').trim();
      if (lineId) idx = saleItems.findIndex((s) => String(s.lineId || '').trim() === lineId);
      if (idx < 0 && it.productId) {
        idx = saleItems.findIndex((s) => s.productId && s.productId === it.productId);
      }
      if (idx < 0) {
        const name = (it.productName || '').trim().toLowerCase();
        if (name) {
          idx = saleItems.findIndex((s) => (s.productName || '').trim().toLowerCase() === name);
        }
      }
      if (idx >= 0) allocated[idx] += amt;
    }
  }
  return allocated;
}

function mapSaleDetailLines(
  items: Array<{
    productName?: string;
    quantity?: number;
    saleUnit?: SaleUnit | string;
    unitsPerPack?: number;
    sellingPrice?: number;
    discount?: number;
    discountPercent?: number;
    tax?: number;
    total?: number;
  }>,
  formatAmount: (n: number) => string,
  billReturnAmount = 0,
  lineReturnAmounts: number[] = []
) {
  let subtotalSum = 0;
  let discSum = 0;
  let taxSum = 0;
  let netSum = 0;
  const rows = (items || []).map((it, idx) => {
    const { pct, amt } = analyticsLineDiscountParts(it);
    const gross = analyticsLineGross(it);
    const net = Math.max(0, Math.round((gross - amt) * 100) / 100);
    const tax = Math.max(0, Number(it.tax) || 0);
    subtotalSum += gross;
    discSum += amt;
    taxSum += tax;
    netSum += net;
    return {
      name: it.productName || '—',
      qty: formatAnalyticsLineQty(it),
      rate: formatAmount(analyticsLineRate(it)),
      subtotal: formatAmount(gross),
      discPct: pct > 0.001 ? String(pct) : '—',
      discAmt: amt > 0.001 ? formatAmount(amt) : '—',
      tax: tax > 0.001 ? formatAmount(tax) : '—',
      total: formatAmount(net),
      returnAmount:
        (Number(lineReturnAmounts[idx]) || 0) > 0.001
          ? formatAmount(Number(lineReturnAmounts[idx]) || 0)
          : '',
    };
  });
  return {
    rows: withReportSerial(rows),
    totalsRow: {
      sn: '',
      name: 'Total',
      qty: '',
      rate: '',
      subtotal: formatAmount(subtotalSum),
      discPct: '',
      discAmt: formatAmount(discSum),
      tax: formatAmount(taxSum),
      total: formatAmount(netSum),
      returnAmount: billReturnAmount > 0.001 ? formatAmount(billReturnAmount) : '',
    },
  };
}

interface AnalyticsBill {
  id: string;
  invoiceNumber: string;
  createdAt: string;
  customerName: string;
  salesman?: string;
  createdBy?: string;
  createdByName?: string;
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
  bills: AnalyticsBill[];
  billsTotal?: number;
  billsTruncated?: boolean;
  billLimit?: number;
}

interface SaleReturnItem {
  productId?: string;
  productName?: string;
  lineId?: string;
  quantity?: number;
  total?: number;
  sellingPrice?: number;
  discount?: number;
  discountPercent?: number;
  tax?: number;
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
  profitReversed?: number;
  notes: string;
  createdAt: string;
}

interface SaleReturnsData {
  from: string | null;
  to: string | null;
  rows: SaleReturnRow[];
  totals: { count: number; total: number; qty: number; profitReversed?: number };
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

const EMPTY_TOP_PRODUCTS: AnalyticsTopProduct[] = [];
const EMPTY_BILLS: AnalyticsBill[] = [];

type DetailColKey =
  | 'sn'
  | 'name'
  | 'qty'
  | 'rate'
  | 'subtotal'
  | 'discPct'
  | 'discAmt'
  | 'tax'
  | 'total'
  | 'returnAmount';
const DETAIL_COL_DEFS: { key: DetailColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'name', label: 'Item', locked: true },
  { key: 'qty', label: 'Qty' },
  { key: 'rate', label: 'Rate' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'discPct', label: 'Disc%' },
  { key: 'discAmt', label: 'DiscAmnt' },
  { key: 'tax', label: 'Tax' },
  { key: 'total', label: 'Total', locked: true },
  { key: 'returnAmount', label: 'Returns' },
];
const DEFAULT_DETAIL_COLS: DetailColKey[] = [
  'sn',
  'name',
  'qty',
  'rate',
  'subtotal',
  'discPct',
  'discAmt',
  'tax',
  'total',
  'returnAmount',
];

type ReturnLineColKey = Exclude<DetailColKey, 'returnAmount'>;
const RETURN_LINE_COL_DEFS: { key: ReturnLineColKey; label: string; locked?: boolean }[] =
  DETAIL_COL_DEFS.filter((c) => c.key !== 'returnAmount') as {
    key: ReturnLineColKey;
    label: string;
    locked?: boolean;
  }[];
const DEFAULT_RETURN_LINE_COLS: ReturnLineColKey[] = DEFAULT_DETAIL_COLS.filter(
  (k) => k !== 'returnAmount'
);

type UserSummaryColKey = 'sn' | 'user' | 'bills' | 'discount' | 'tax' | 'returnAmount' | 'total';
const USER_SUMMARY_COL_DEFS: { key: UserSummaryColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'user', label: 'User', locked: true },
  { key: 'bills', label: 'Bills' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'returnAmount', label: 'Returns' },
  { key: 'total', label: 'Total', locked: true },
];
const DEFAULT_USER_SUMMARY_COLS: UserSummaryColKey[] = [
  'sn',
  'user',
  'bills',
  'discount',
  'tax',
  'returnAmount',
  'total',
];

type SalesmanSummaryColKey = 'sn' | 'salesman' | 'bills' | 'discount' | 'tax' | 'returnAmount' | 'total';
const SALESMAN_SUMMARY_COL_DEFS: { key: SalesmanSummaryColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'salesman', label: 'Salesman', locked: true },
  { key: 'bills', label: 'Bills' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'returnAmount', label: 'Returns' },
  { key: 'total', label: 'Total', locked: true },
];
const DEFAULT_SALESMAN_SUMMARY_COLS: SalesmanSummaryColKey[] = [
  'sn',
  'salesman',
  'bills',
  'discount',
  'tax',
  'returnAmount',
  'total',
];

const SALES_REPORTS: { id: TabId; label: string; purchases?: boolean }[] = [
  { id: 'bills', label: 'Sale Summary' },
  { id: 'detail', label: 'Sale Detail' },
  { id: 'invoice', label: 'Invoice Wise' },
  { id: 'salesmanSummary', label: 'Salesman Summary' },
  { id: 'salesmanDetail', label: 'Salesman Detail' },
  { id: 'userSummary', label: 'User Summary' },
  { id: 'userDetail', label: 'User Detail' },
  { id: 'products', label: 'Product Wise' },
  { id: 'itemHistory', label: 'Item History' },
  { id: 'groups', label: 'Customer / Company' },
  { id: 'collection', label: 'Collection' },
  { id: 'discounts', label: 'Discounts' },
  { id: 'trend', label: 'Day-wise' },
  { id: 'returns', label: 'Sale Returns' },
  { id: 'compare', label: 'Sale / Purchase Summary', purchases: true },
];

const TAB_IDS = new Set<TabId>(SALES_REPORTS.map((r) => r.id));

function parseTab(raw: string | null, allowCompare = true): TabId {
  if (raw && TAB_IDS.has(raw as TabId)) {
    if (raw === 'compare' && !allowCompare) return 'bills';
    return raw as TabId;
  }
  return 'bills';
}

function groupKeyForItem(item: AnalyticsBillItem, dim: GroupDim): string {
  if (dim === 'company') return String(item.company || '').trim() || 'Unspecified';
  if (dim === 'category') return String(item.category || '').trim() || 'Unspecified';
  return '';
}

function aggregateSaleGroups(bills: AnalyticsBill[], dim: GroupDim) {
  const map = new Map<
    string,
    { name: string; bills: Set<string>; qty: number; amount: number; discount: number; tax: number }
  >();
  const bump = (
    name: string,
    billId: string,
    qty: number,
    amount: number,
    discount: number,
    tax: number
  ) => {
    let row = map.get(name);
    if (!row) {
      row = { name, bills: new Set(), qty: 0, amount: 0, discount: 0, tax: 0 };
      map.set(name, row);
    }
    row.bills.add(billId);
    row.qty += qty;
    row.amount += amount;
    row.discount += discount;
    row.tax += tax;
  };
  for (const b of bills) {
    if (dim === 'customer') {
      const name = String(b.customerName || '').trim() || 'Walk-in';
      const qty = (b.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
      bump(name, b.id, qty, Number(b.total) || 0, Number(b.discount) || 0, Number(b.tax) || 0);
      continue;
    }
    for (const it of b.items || []) {
      bump(
        groupKeyForItem(it, dim),
        b.id,
        Number(it.quantity) || 0,
        Number(it.total) || 0,
        Number(it.discount) || 0,
        Number(it.tax) || 0
      );
    }
  }
  return Array.from(map.values())
    .map((r) => ({
      name: r.name,
      bills: r.bills.size,
      qty: Math.round(r.qty * 1000) / 1000,
      amount: Math.round(r.amount * 100) / 100,
      discount: Math.round(r.discount * 100) / 100,
      tax: Math.round(r.tax * 100) / 100,
    }))
    .sort((a, b) => b.amount - a.amount);
}

function aggregateCollections(bills: AnalyticsBill[]) {
  const map = new Map<string, { method: string; bills: number; amount: number }>();
  for (const b of bills) {
    const split = getInvoicePaymentSplit(b as Parameters<typeof getInvoicePaymentSplit>[0]);
    for (const opt of PAYMENT_METHOD_OPTIONS) {
      const amount = Number(split[opt.id]) || 0;
      if (amount <= 0.001) continue;
      const prev = map.get(opt.label) || { method: opt.label, bills: 0, amount: 0 };
      prev.bills += 1;
      prev.amount += amount;
      map.set(opt.label, prev);
    }
  }
  const order = PAYMENT_METHOD_OPTIONS.map((o) => o.label);
  return Array.from(map.values())
    .map((r) => ({ ...r, amount: Math.round(r.amount * 100) / 100 }))
    .sort((a, b) => order.indexOf(a.method) - order.indexOf(b.method));
}

function billMatchesSidebar(
  b: AnalyticsBill,
  pay: Set<string>,
  salesmen: Set<string>,
  users: Set<string>,
  customers: Set<string>
) {
  if (pay.size && !pay.has(paymentMethodLabel(b.paymentMethod))) return false;
  if (salesmen.size && !salesmen.has(namedOrFallback(b.salesman, 'No salesman'))) return false;
  if (users.size && !users.has(namedOrFallback(b.createdByName, 'No user'))) return false;
  if (customers.size && !customers.has(namedOrFallback(b.customerName, 'Walk-in'))) return false;
  return true;
}

function aggregateProductsFromBills(bills: AnalyticsBill[]): AnalyticsTopProduct[] {
  const map = new Map<string, AnalyticsTopProduct>();
  for (const b of bills) {
    for (const it of b.items || []) {
      const id = it.productId || it.productName || '';
      if (!id) continue;
      let row = map.get(id);
      if (!row) {
        row = {
          productId: it.productId,
          name: it.productName || 'Item',
          quantity: 0,
          quantityTablets: 0,
          pack: Number(it.unitsPerPack) || 0,
          unit: 'Pcs',
          revenue: 0,
          discount: 0,
          tax: 0,
        };
        map.set(id, row);
      }
      const qty = Number(it.quantity) || 0;
      row.quantity += qty;
      row.quantityTablets += qty;
      row.revenue += Number(it.total) || 0;
      row.discount = (row.discount || 0) + (Number(it.discount) || 0);
      row.tax = (row.tax || 0) + (Number(it.tax) || 0);
      if (!row.pack && Number(it.unitsPerPack) > 1) row.pack = Number(it.unitsPerPack) || 0;
    }
  }
  return Array.from(map.values())
    .map((r) => ({
      ...r,
      quantity: Math.round(r.quantity * 1000) / 1000,
      quantityTablets: Math.round(r.quantityTablets * 1000) / 1000,
      revenue: Math.round(r.revenue * 100) / 100,
    }))
    .sort((a, b) => b.revenue - a.revenue);
}

function trendFromBills(
  bills: AnalyticsBill[],
  dateKeyFn: (d: Date | string) => string,
  returnRows: SaleReturnRow[]
): AnalyticsTrendRow[] {
  const map = new Map<string, AnalyticsTrendRow>();
  const bump = (key: string) => {
    let row = map.get(key);
    if (!row) {
      row = {
        key,
        gross: 0,
        returnAmount: 0,
        revenue: 0,
        profit: 0,
        transactions: 0,
        returns: 0,
        discount: 0,
        tax: 0,
      };
      map.set(key, row);
    }
    return row;
  };
  for (const b of bills) {
    const row = bump(dateKeyFn(b.createdAt));
    const total = Number(b.total) || 0;
    row.gross = (row.gross || 0) + total;
    row.revenue += total;
    row.profit += Number(b.profit) || 0;
    row.discount = (row.discount || 0) + (Number(b.discount) || 0);
    row.tax = (row.tax || 0) + (Number(b.tax) || 0);
    row.transactions += 1;
  }
  const invoiceKeys = new Set(
    bills.map((b) => (b.invoiceNumber || '').trim().toLowerCase()).filter(Boolean)
  );
  for (const r of returnRows) {
    const inv = (r.invoiceNumber || '').trim().toLowerCase();
    if (invoiceKeys.size && inv && !invoiceKeys.has(inv)) continue;
    const row = bump(dateKeyFn(r.createdAt));
    const refund = Number(r.total) || 0;
    row.returnAmount = (row.returnAmount || 0) + refund;
    row.revenue -= refund;
    row.profit -= Number(r.profitReversed) || 0;
    row.returns += 1;
  }
  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

export default function Analytics() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { settings, logoUrl } = usePrintAssets();
  const { canViewProfit } = usePermissions();
  const { toast } = useToast();
  const {
    formatMoney,
    formatAmount,
    timezone,
    dateKey,
    enablePurchases,
    shopType,
    taxEnabled,
  } = useShopLocale();
  const period = useReportPeriodRange({ includePriorPeriod: true });
  const range = useMemo(
    () => ({
      from: period.from,
      to: period.to,
      prevFrom: period.prevFrom ?? period.from,
      prevTo: period.prevTo ?? period.to,
    }),
    [period.from, period.to, period.prevFrom, period.prevTo]
  );
  const [activeTab, setActiveTab] = useState<TabId>(() =>
    parseTab(searchParams.get('tab'), true)
  );
  const [data, setData] = useState<AnalyticsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saleReturns, setSaleReturns] = useState<SaleReturnsData | null>(null);
  const [returnsLoading, setReturnsLoading] = useState(false);
  const [compare, setCompare] = useState<CompareData | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [listSearch, setListSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<string[]>([]);
  const [salesmanFilter, setSalesmanFilter] = useState<string[]>([]);
  const [userFilter, setUserFilter] = useState<string[]>([]);
  const [customerFilter, setCustomerFilter] = useState<string[]>([]);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [visibleDayCols, setVisibleDayCols] = useState<DaywiseColKey[]>(() => [
    ...DEFAULT_DAYWISE_COLS,
  ]);
  const [visibleBillCols, setVisibleBillCols] = useState<BillColKey[]>(() => [
    ...DEFAULT_BILL_COLS,
  ]);
  const [visibleSalesmanDetailCols, setVisibleSalesmanDetailCols] = useState<BillColKey[]>(() => [
    ...DEFAULT_SALESMAN_DETAIL_COLS,
  ]);
  const [visibleProductCols, setVisibleProductCols] = useState<ProductColKey[]>(() => [
    ...DEFAULT_PRODUCT_COLS,
  ]);
  const [visibleItemHistoryCols, setVisibleItemHistoryCols] = useState<ItemHistoryColKey[]>(() => [
    ...DEFAULT_ITEM_HISTORY_COLS,
  ]);
  const [historyProduct, setHistoryProduct] = useState<ReportItemPick | null>(null);
  const [visibleGroupCols, setVisibleGroupCols] = useState<GroupColKey[]>(() => [
    ...DEFAULT_GROUP_COLS,
  ]);
  const [groupDim, setGroupDim] = useState<GroupDim>('customer');
  const [drillDay, setDrillDay] = useState<string | null>(null);
  const [drillInvoice, setDrillInvoice] = useState<string | null>(null);
  const [drillGroup, setDrillGroup] = useState<string | null>(null);
  const [drillOrigin, setDrillOrigin] = useState<TabId | null>(null);
  const [visibleDetailCols, setVisibleDetailCols] = useState<DetailColKey[]>(() => [
    ...DEFAULT_DETAIL_COLS,
  ]);
  const [visibleReturnCols, setVisibleReturnCols] = useState<ReturnLineColKey[]>(() => [
    ...DEFAULT_RETURN_LINE_COLS,
  ]);
  const [visibleSalesmanSummaryCols, setVisibleSalesmanSummaryCols] = useState<
    SalesmanSummaryColKey[]
  >(() => [...DEFAULT_SALESMAN_SUMMARY_COLS]);
  const [visibleUserSummaryCols, setVisibleUserSummaryCols] = useState<UserSummaryColKey[]>(() => [
    ...DEFAULT_USER_SUMMARY_COLS,
  ]);
  const [visibleCompareCols, setVisibleCompareCols] = useState<CompareColKey[]>(() => [
    ...DEFAULT_COMPARE_COLS,
  ]);
  const [pageOrientation, setPageOrientation] = useState<PrintPageOrientation>('portrait');

  const [previewZoom, setPreviewZoom] = useState<PreviewZoom>(1);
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

  useEffect(() => {
    setDrillDay(null);
    setDrillInvoice(null);
    setDrillGroup(null);
    setDrillOrigin(null);
  }, [range.from, range.to]);

  const visibleTabs = useMemo(
    () => SALES_REPORTS.filter((t) => !t.purchases || enablePurchases),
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
      setPreviewZoom(1);
      setPreviewPages({ currentPage: 1, totalPages: 1 });
      setListSearch('');
      setActiveTab(id);
      const next = new URLSearchParams(searchParams);
      if (id === 'bills') next.delete('tab');
      else next.set('tab', id);
      setSearchParams(next, { replace: true });
    },
    [activeTab, closePreviewFind, searchParams, setSearchParams]
  );

  const exitDrill = useCallback(() => {
    const origin = drillOrigin;
    setDrillDay(null);
    setDrillInvoice(null);
    setDrillGroup(null);
    setDrillOrigin(null);
    if (origin) setTab(origin);
  }, [drillOrigin, setTab]);

  const popDrill = useCallback(() => {
    if (drillInvoice) {
      setDrillInvoice(null);
      if (activeTab === 'detail' || activeTab === 'invoice') {
        const fromList =
          drillOrigin === 'discounts' ||
          drillOrigin === 'salesmanDetail' ||
          drillOrigin === 'userDetail';
        if (fromList && drillOrigin) {
          setTab(drillOrigin);
          setDrillOrigin(null);
        } else {
          setTab('bills');
        }
      }
      return;
    }
    exitDrill();
  }, [drillInvoice, activeTab, drillOrigin, setTab, exitDrill]);

  useEffect(() => {
    if (!enablePurchases && activeTab === 'compare') {
      setTab('bills');
    }
    // Only bounce when purchases flag flips off while on compare.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enablePurchases]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getAnalyticsSummary({ ...range, tz: timezone })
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
    if (
      activeTab !== 'returns' &&
      activeTab !== 'bills' &&
      activeTab !== 'detail' &&
      activeTab !== 'invoice' &&
      activeTab !== 'salesmanSummary' &&
      activeTab !== 'salesmanDetail' &&
      activeTab !== 'userSummary' &&
      activeTab !== 'userDetail' &&
      activeTab !== 'trend' &&
      activeTab !== 'products' &&
      activeTab !== 'groups'
    ) {
      return;
    }
    let cancelled = false;
    setReturnsLoading(true);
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
  }, [activeTab, range.from, range.to, refreshKey, timezone]);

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
  const topProducts = data?.topProducts ?? EMPTY_TOP_PRODUCTS;
  const periodBills = data?.bills ?? EMPTY_BILLS;

  const periodLabelCompact = formatReportPeriod(range.from, range.to);
  const shopName = settings?.companyName || getEditionShopFallback(shopType);
  const shopAddress = settings?.address || null;
  const shopPhone = settings?.phone || null;
  const shopEmail = settings?.email || null;
  const vsPriorHint =
    metrics.revenueChange === 0
      ? 'vs prior period'
      : `${metrics.revenueChange >= 0 ? '+' : ''}${metrics.revenueChange.toFixed(1)}% vs prior`;

  const reportBase = useMemo(
    () => ({
      shopName,
      shopAddress,
      shopPhone,
      shopEmail,
      logoUrl,
      edition: shopType,
      period: periodLabelCompact,
      printedAt: formatReportDateTime(new Date()),
      orientation: pageOrientation,
    }),
    [shopName, shopAddress, shopPhone, shopEmail, logoUrl, shopType, periodLabelCompact, pageOrientation]
  );

  const toggleDayCol = (key: DaywiseColKey) =>
    toggleColKey(key, DAYWISE_COL_DEFS, setVisibleDayCols);
  const toggleBillCol = (key: BillColKey) => toggleColKey(key, BILL_COL_DEFS, setVisibleBillCols);
  const toggleSalesmanDetailCol = (key: BillColKey) =>
    toggleColKey(key, BILL_COL_DEFS, setVisibleSalesmanDetailCols);
  const toggleProductCol = (key: ProductColKey) =>
    toggleColKey(key, PRODUCT_COL_DEFS, setVisibleProductCols);
  const toggleItemHistoryCol = (key: ItemHistoryColKey) =>
    toggleColKey(key, ITEM_HISTORY_COL_DEFS, setVisibleItemHistoryCols);
  const toggleGroupCol = (key: GroupColKey) =>
    toggleColKey(key, GROUP_COL_DEFS, setVisibleGroupCols);
  const toggleDetailCol = (key: DetailColKey) =>
    toggleColKey(key, DETAIL_COL_DEFS, setVisibleDetailCols);
  const toggleReturnCol = (key: ReturnLineColKey) =>
    toggleColKey(key, RETURN_LINE_COL_DEFS, setVisibleReturnCols);
  const toggleSalesmanSummaryCol = (key: SalesmanSummaryColKey) =>
    toggleColKey(key, SALESMAN_SUMMARY_COL_DEFS, setVisibleSalesmanSummaryCols);
  const toggleUserSummaryCol = (key: UserSummaryColKey) =>
    toggleColKey(key, USER_SUMMARY_COL_DEFS, setVisibleUserSummaryCols);
  const toggleCompareCol = (key: CompareColKey) =>
    toggleColKey(key, COMPARE_COL_DEFS, setVisibleCompareCols);

  const activeColumnPicker = useMemo((): {
    defs: ColDef[];
    visible: string[];
    toggle: (key: string) => void;
  } | null => {
    if (activeTab === 'trend') {
      return {
        defs: DAYWISE_COL_DEFS.filter((c) => {
          if (!showProfit && (c.key === 'profit' || c.key === 'margin')) return false;
          if (!taxEnabled && c.key === 'tax') return false;
          return true;
        }),
        visible: visibleDayCols,
        toggle: (k) => toggleDayCol(k as DaywiseColKey),
      };
    }
    if (activeTab === 'bills' || activeTab === 'userDetail') {
      return {
        defs: BILL_COL_DEFS.filter((c) => {
          if (c.key === 'tax' && !taxEnabled) return false;
          if (c.key === 'profit' && !showProfit) return false;
          if (activeTab === 'userDetail' && c.key === 'createdByName') return false;
          return true;
        }),
        visible: visibleBillCols,
        toggle: (k) => toggleBillCol(k as BillColKey),
      };
    }
    if (activeTab === 'salesmanDetail') {
      return {
        defs: BILL_COL_DEFS.filter((c) => {
          if (c.key === 'tax' && !taxEnabled) return false;
          if (c.key === 'profit' && !showProfit) return false;
          if (c.key === 'salesman') return false;
          return true;
        }),
        visible: visibleSalesmanDetailCols,
        toggle: (k) => toggleSalesmanDetailCol(k as BillColKey),
      };
    }
    if (activeTab === 'detail' || activeTab === 'invoice') {
      return {
        defs: DETAIL_COL_DEFS.filter((c) => taxEnabled || c.key !== 'tax'),
        visible: visibleDetailCols,
        toggle: (k) => toggleDetailCol(k as DetailColKey),
      };
    }
    if (activeTab === 'returns') {
      return {
        defs: RETURN_LINE_COL_DEFS.filter((c) => taxEnabled || c.key !== 'tax'),
        visible: visibleReturnCols,
        toggle: (k) => toggleReturnCol(k as Exclude<DetailColKey, 'returnAmount'>),
      };
    }
    if (activeTab === 'salesmanSummary') {
      return {
        defs: SALESMAN_SUMMARY_COL_DEFS.filter((c) => taxEnabled || c.key !== 'tax'),
        visible: visibleSalesmanSummaryCols,
        toggle: (k) => toggleSalesmanSummaryCol(k as SalesmanSummaryColKey),
      };
    }
    if (activeTab === 'userSummary') {
      return {
        defs: USER_SUMMARY_COL_DEFS.filter((c) => taxEnabled || c.key !== 'tax'),
        visible: visibleUserSummaryCols,
        toggle: (k) => toggleUserSummaryCol(k as UserSummaryColKey),
      };
    }
    if (activeTab === 'products') {
      return {
        defs: PRODUCT_COL_DEFS.filter((c) => taxEnabled || c.key !== 'tax'),
        visible: visibleProductCols,
        toggle: (k) => toggleProductCol(k as ProductColKey),
      };
    }
    if (activeTab === 'itemHistory') {
      return {
        defs: ITEM_HISTORY_COL_DEFS.filter((c) => taxEnabled || c.key !== 'tax'),
        visible: visibleItemHistoryCols,
        toggle: (k) => toggleItemHistoryCol(k as ItemHistoryColKey),
      };
    }
    if (activeTab === 'groups') {
      return {
        defs: GROUP_COL_DEFS.filter((c) => taxEnabled || c.key !== 'tax').map((c) =>
          c.key === 'name' ? { ...c, label: GROUP_DIM_LABEL[groupDim] } : c
        ),
        visible: visibleGroupCols,
        toggle: (k) => toggleGroupCol(k as GroupColKey),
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
    visibleSalesmanDetailCols,
    visibleProductCols,
    visibleItemHistoryCols,
    visibleGroupCols,
    groupDim,
    visibleDetailCols,
    visibleReturnCols,
    visibleSalesmanSummaryCols,
    visibleUserSummaryCols,
    visibleCompareCols,
    taxEnabled,
    enablePurchases,
  ]);

  const showPaymentFilter =
    activeTab === 'bills' ||
    activeTab === 'detail' ||
    activeTab === 'invoice' ||
    activeTab === 'salesmanSummary' ||
    activeTab === 'salesmanDetail' ||
    activeTab === 'userSummary' ||
    activeTab === 'userDetail' ||
    activeTab === 'products' ||
    activeTab === 'itemHistory' ||
    activeTab === 'groups' ||
    activeTab === 'collection' ||
    activeTab === 'discounts' ||
    activeTab === 'trend' ||
    activeTab === 'returns';
  const showSalesmanFilter =
    activeTab === 'bills' ||
    activeTab === 'detail' ||
    activeTab === 'invoice' ||
    activeTab === 'salesmanSummary' ||
    activeTab === 'salesmanDetail' ||
    activeTab === 'products' ||
    activeTab === 'itemHistory' ||
    activeTab === 'groups' ||
    activeTab === 'collection' ||
    activeTab === 'discounts' ||
    activeTab === 'trend';
  const showUserFilter =
    activeTab === 'bills' ||
    activeTab === 'detail' ||
    activeTab === 'invoice' ||
    activeTab === 'userSummary' ||
    activeTab === 'userDetail' ||
    activeTab === 'products' ||
    activeTab === 'itemHistory' ||
    activeTab === 'groups' ||
    activeTab === 'collection' ||
    activeTab === 'discounts' ||
    activeTab === 'trend';
  const showCustomerFilter =
    activeTab === 'bills' ||
    activeTab === 'detail' ||
    activeTab === 'invoice' ||
    activeTab === 'products' ||
    activeTab === 'itemHistory' ||
    activeTab === 'groups' ||
    activeTab === 'collection' ||
    activeTab === 'discounts' ||
    activeTab === 'trend' ||
    activeTab === 'returns';
  const showListSearch =
    activeTab === 'bills' ||
    activeTab === 'detail' ||
    activeTab === 'invoice' ||
    activeTab === 'salesmanDetail' ||
    activeTab === 'userDetail' ||
    activeTab === 'returns' ||
    activeTab === 'products' ||
    activeTab === 'groups' ||
    activeTab === 'collection' ||
    activeTab === 'discounts';

  const sidebarBills = useMemo(() => {
    const pay = new Set(paymentFilter);
    const salesmen = new Set(salesmanFilter);
    const users = new Set(userFilter);
    const customers = new Set(customerFilter);
    if (!pay.size && !salesmen.size && !users.size && !customers.size) return periodBills;
    return periodBills.filter((b) => billMatchesSidebar(b, pay, salesmen, users, customers));
  }, [periodBills, paymentFilter, salesmanFilter, userFilter, customerFilter]);

  const scopedBills = useMemo(() => {
    if (!drillDay) return sidebarBills;
    return sidebarBills.filter((b) => dateKey(b.createdAt) === drillDay);
  }, [sidebarBills, drillDay, dateKey]);

  const hasSidebarFilters =
    paymentFilter.length > 0 ||
    salesmanFilter.length > 0 ||
    userFilter.length > 0 ||
    customerFilter.length > 0;

  const filteredBills = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return scopedBills.filter((b) => {
      if (drillInvoice && b.invoiceNumber !== drillInvoice) return false;
      if (drillGroup) {
        if (groupDim === 'customer') {
          const name = String(b.customerName || '').trim() || 'Walk-in';
          if (name !== drillGroup) return false;
        } else {
          const hit = (b.items || []).some((it) => groupKeyForItem(it, groupDim) === drillGroup);
          if (!hit) return false;
        }
      }
      if (!q || !showListSearch) return true;
      return (
        b.invoiceNumber.toLowerCase().includes(q) ||
        (b.customerName || '').toLowerCase().includes(q) ||
        (b.salesman || '').toLowerCase().includes(q) ||
        (b.createdByName || '').toLowerCase().includes(q)
      );
    });
  }, [
    scopedBills,
    listSearch,
    showListSearch,
    drillInvoice,
    drillGroup,
    groupDim,
  ]);

  const salesFilterLine = useMemo(
    () =>
      reportAppliedFiltersLine([
        { label: 'Item', on: historyProduct?.name || '' },
        { label: 'Payment', on: paymentFilter },
        { label: 'Salesman', on: salesmanFilter },
        { label: 'User', on: userFilter },
        { label: 'Customer', on: customerFilter },
        { label: 'Search', on: listSearch },
        { label: 'Day', on: drillDay ? formatReportDate(drillDay) : '' },
        { label: GROUP_DIM_LABEL[groupDim], on: drillGroup || '' },
        { label: 'Invoice', on: drillInvoice || '' },
      ]),
    [
      historyProduct?.name,
      paymentFilter,
      salesmanFilter,
      userFilter,
      customerFilter,
      listSearch,
      drillDay,
      drillGroup,
      drillInvoice,
      groupDim,
    ]
  );

  const paymentOptions = useMemo(
    () => uniqueSorted(periodBills.map((b) => paymentMethodLabel(b.paymentMethod))),
    [periodBills]
  );
  const salesmanOptions = useMemo(
    () => uniqueSorted(periodBills.map((b) => namedOrFallback(b.salesman, 'No salesman'))),
    [periodBills]
  );
  const userOptions = useMemo(
    () => uniqueSorted(periodBills.map((b) => namedOrFallback(b.createdByName, 'No user'))),
    [periodBills]
  );
  const customerOptions = useMemo(
    () => uniqueSorted(periodBills.map((b) => namedOrFallback(b.customerName, 'Walk-in'))),
    [periodBills]
  );

  const filteredReturns = useMemo(() => {
    let rows = saleReturns?.rows || [];
    if (hasSidebarFilters) {
      const inv = new Set(
        sidebarBills.map((b) => (b.invoiceNumber || '').trim().toLowerCase()).filter(Boolean)
      );
      rows = rows.filter((r) => {
        const key = (r.invoiceNumber || '').trim().toLowerCase();
        return Boolean(key && inv.has(key));
      });
    }
    if (customerFilter.length) {
      const set = new Set(customerFilter);
      rows = rows.filter((r) => set.has(namedOrFallback(r.customerName, 'Walk-in')));
    }
    if (drillDay) rows = rows.filter((r) => dateKey(r.createdAt) === drillDay);
    if (drillInvoice) {
      const inv = drillInvoice.trim().toLowerCase();
      rows = rows.filter((r) => (r.invoiceNumber || '').trim().toLowerCase() === inv);
    }
    const q = listSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.returnNumber.toLowerCase().includes(q) ||
        (r.invoiceNumber || '').toLowerCase().includes(q) ||
        (r.customerName || '').toLowerCase().includes(q)
    );
  }, [
    saleReturns,
    listSearch,
    hasSidebarFilters,
    sidebarBills,
    customerFilter,
    drillDay,
    drillInvoice,
    dateKey,
  ]);

  const filteredProducts = useMemo(() => {
    const source =
      hasSidebarFilters || drillDay || drillGroup || drillInvoice
        ? aggregateProductsFromBills(filteredBills)
        : topProducts;
    const q = listSearch.trim().toLowerCase();
    if (!q) return source;
    return source.filter((p) => p.name.toLowerCase().includes(q));
  }, [
    topProducts,
    listSearch,
    hasSidebarFilters,
    drillDay,
    drillGroup,
    drillInvoice,
    filteredBills,
  ]);

  const periodItemOptions = useMemo((): ReportItemPick[] => {
    const map = new Map<string, ReportItemPick>();
    for (const b of periodBills) {
      for (const it of b.items || []) {
        const id = String(it.productId || '').trim();
        if (!id || map.has(id)) continue;
        map.set(id, { id, name: String(it.productName || id).trim() || id });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [periodBills]);

  const itemHistoryRows = useMemo(() => {
    if (!historyProduct?.id) return [];
    const rows: {
      invoiceId: string;
      invoiceNumber: string;
      customerName: string;
      createdAt: string;
      qtyLabel: string;
      rate: number;
      discount: number;
      tax: number;
      amount: number;
    }[] = [];
    for (const b of sidebarBills) {
      for (const it of b.items || []) {
        if (String(it.productId) !== historyProduct.id) continue;
        rows.push({
          invoiceId: b.id,
          invoiceNumber: b.invoiceNumber,
          customerName: b.customerName || 'Walk-in',
          createdAt: b.createdAt,
          qtyLabel: formatAnalyticsLineQty(it),
          rate: analyticsLineRate(it),
          discount: Number(it.discount) || 0,
          tax: Number(it.tax) || 0,
          amount: Number(it.total) || 0,
        });
      }
    }
    rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return rows;
  }, [historyProduct?.id, sidebarBills]);

  const filteredGroups = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return aggregateSaleGroups(scopedBills, groupDim).filter(
      (r) => !q || r.name.toLowerCase().includes(q)
    );
  }, [scopedBills, groupDim, listSearch]);

  const collectionRows = useMemo(() => aggregateCollections(filteredBills), [filteredBills]);
  const discountBills = useMemo(
    () => filteredBills.filter((b) => (Number(b.discount) || 0) > 0.001),
    [filteredBills]
  );

  const displayTrend = useMemo(() => {
    if (hasSidebarFilters) {
      return trendFromBills(sidebarBills, dateKey, saleReturns?.rows || []);
    }
    return data?.trend ?? [];
  }, [hasSidebarFilters, sidebarBills, dateKey, saleReturns, data?.trend]);

  const reportPayload = useMemo((): JsreportTablePayload | null => {
    if (activeTab === 'itemHistory') {
      if (!historyProduct?.id || !itemHistoryRows.length) return null;
      const show = new Set(visibleItemHistoryCols);
      show.add('sn');
      const amtSum = itemHistoryRows.reduce((s, r) => s + r.amount, 0);
      const discSum = itemHistoryRows.reduce((s, r) => s + r.discount, 0);
      const taxSum = itemHistoryRows.reduce((s, r) => s + r.tax, 0);
      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Item Sale History',
        filters: salesFilterLine,
        tableTitle: historyProduct.name,
        kpis: [
          { label: 'Lines', value: String(itemHistoryRows.length) },
          { label: 'Amount', value: formatMoney(amtSum) },
        ],
        columns: pickReportColumns(
          [
            { key: 'invoiceNumber' as const, label: 'Bill #', hug: true },
            { key: 'customerName' as const, label: 'Customer' },
            { key: 'dateTime' as const, label: 'Date / time', hug: true },
            { key: 'qty' as const, label: 'Qty', align: 'right' as const, hug: true },
            { key: 'rate' as const, label: 'Rate', align: 'right' as const, hug: true },
            { key: 'discount' as const, label: 'Discount', align: 'right' as const, hug: true },
            ...(taxEnabled
              ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true }]
              : []),
            { key: 'amount' as const, label: 'Amount', align: 'right' as const, hug: true },
          ],
          show
        ),
        rows: withReportSerial(
          itemHistoryRows.map((r) => ({
            invoiceNumber: r.invoiceNumber,
            customerName: r.customerName,
            dateTime: formatReportDateTime(r.createdAt),
            qty: r.qtyLabel,
            rate: formatAmount(r.rate),
            discount: formatAmount(r.discount),
            tax: formatAmount(r.tax),
            amount: formatAmount(r.amount),
          }))
        ),
        totalsRow: {
          sn: '',
          invoiceNumber: 'Total',
          customerName: '',
          dateTime: '',
          qty: '',
          rate: '',
          discount: formatAmount(discSum),
          tax: formatAmount(taxSum),
          amount: formatAmount(amtSum),
        },
        footerNote: 'Bill lines for the selected item in this period (newest first).',
      });
    }
    if (activeTab === 'returns') {
      if (!saleReturns) return null;
      const rows = filteredReturns;
      if (!rows.length) return null;
      const lineCols = pickReportColumns(
        [
          { key: 'name' as const, label: 'Item' },
          { key: 'qty' as const, label: 'Qty', align: 'right' as const, hug: true },
          { key: 'rate' as const, label: 'Rate', align: 'right' as const, hug: true },
          { key: 'subtotal' as const, label: 'Subtotal', align: 'right' as const, hug: true },
          { key: 'discPct' as const, label: 'Disc%', align: 'right' as const, hug: true },
          { key: 'discAmt' as const, label: 'DiscAmnt', align: 'right' as const, hug: true },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true }] : []),
          { key: 'total' as const, label: 'Total', align: 'right' as const, hug: true },
        ],
        new Set(visibleReturnCols)
      );
      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Sale Returns Report',
        filters: salesFilterLine,
        kpis: [
          { label: 'Returns', value: String(saleReturns.totals.count) },
          { label: 'Return value', value: formatMoney(saleReturns.totals.total) },
          { label: 'Qty returned', value: String(saleReturns.totals.qty) },
          ...(showProfit && Number(saleReturns.totals.profitReversed) > 0.001
            ? [
                {
                  label: 'Profit reversed',
                  value: formatMoney(Number(saleReturns.totals.profitReversed) || 0),
                },
              ]
            : []),
        ],
        columns: [],
        rows: [],
        sections: rows.map((r) => {
          const lines = mapSaleDetailLines(r.items || [], formatAmount);
          return {
            ...reportSectionHeading(r.returnNumber, [
              r.invoiceNumber ? `Inv ${r.invoiceNumber}` : null,
              r.customerName || '—',
              formatReportDateTime(r.createdAt),
            ]),
            columns: lineCols,
            rows: lines.rows,
            totalsRow: lines.totalsRow,
          };
        }),
      });
    }

    if (activeTab === 'compare') {
      if (!enablePurchases || !compare?.days.length) return null;
      const show = new Set(visibleCompareCols);
      const colMeta: { key: CompareColKey; label: string; align?: 'left' | 'right' }[] = [
        reportDateColMetaLeft('day'),
        { key: 'sales', label: 'Sale amt', align: 'right' },
        { key: 'discounts', label: 'Discount', align: 'right' },
        { key: 'saleReturns', label: 'Sale ret.', align: 'right' },
        { key: 'netSales', label: 'Net sale', align: 'right' },
        { key: 'purchases', label: 'Pur. amt', align: 'right' },
        { key: 'purchaseReturns', label: 'Pur. ret.', align: 'right' },
        { key: 'netPurchases', label: 'Net purch.', align: 'right' },
      ];
      const days = compare.days;
      const salesSum = days.reduce((s, d) => s + (Number(d.sales) || 0), 0);
      const discountsSum = days.reduce((s, d) => s + (Number(d.discounts) || 0), 0);
      const saleReturnsSum = days.reduce((s, d) => s + (Number(d.saleReturns) || 0), 0);
      const netSalesSum = days.reduce((s, d) => s + (Number(d.netSales) || 0), 0);
      const purchasesSum = days.reduce((s, d) => s + (Number(d.purchases) || 0), 0);
      const purchaseReturnsSum = days.reduce((s, d) => s + (Number(d.purchaseReturns) || 0), 0);
      const netPurchasesSum = days.reduce((s, d) => s + (Number(d.netPurchases) || 0), 0);
      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Sale / Purchase Summary Report',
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
        rows: [...days].reverse().map((d) => ({
          day: formatReportDate(d.day),
          sales: formatAmount(d.sales),
          discounts: formatAmount(d.discounts || 0),
          saleReturns: formatAmount(d.saleReturns),
          netSales: formatAmount(d.netSales),
          purchases: formatAmount(d.purchases),
          purchaseReturns: formatAmount(d.purchaseReturns),
          netPurchases: formatAmount(d.netPurchases),
        })),
        totalsRow: {
          day: 'Total',
          sales: formatAmount(salesSum),
          discounts: formatAmount(discountsSum),
          saleReturns: formatAmount(saleReturnsSum),
          netSales: formatAmount(netSalesSum),
          purchases: formatAmount(purchasesSum),
          purchaseReturns: formatAmount(purchaseReturnsSum),
          netPurchases: formatAmount(netPurchasesSum),
        },
      });
    }

    if (activeTab === 'products') {
      if (!filteredProducts.length) return null;
      const revTotal = filteredProducts.reduce((s, p) => s + (Number(p.revenue) || 0), 0);
      const show = new Set(visibleProductCols);
      show.add('sn');
      const colMeta: { key: ProductColKey; label: string; align?: 'left' | 'right'; hug?: boolean }[] = [
        { key: 'name', label: 'Item' },
        { key: 'qty', label: 'Qty', align: 'right', hug: true },
        { key: 'discount', label: 'Discount', align: 'right', hug: true },
        ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true }] : []),
        { key: 'revenue', label: 'Sales', align: 'right', hug: true },
      ];
      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Product Wise Report',
        filters: salesFilterLine,
        tableTitle: 'Ranked by sales amount',
        kpis: [
          { label: 'Items listed', value: String(filteredProducts.length) },
          { label: 'Sales amount', value: formatMoney(revTotal) },
        ],
        columns: pickReportColumns(colMeta, show),
        rows: withReportSerial(
          filteredProducts.map((p) => ({
            name: p.name,
            qty: formatTopProductQty(p),
            discount: formatAmount(p.discount || 0),
            tax: formatAmount(p.tax || 0),
            revenue: formatAmount(p.revenue),
          }))
        ),
        totalsRow: {
          sn: '',
          name: 'Total',
          qty: '',
          discount: formatAmount(
            filteredProducts.reduce((s, p) => s + (Number(p.discount) || 0), 0)
          ),
          tax: formatAmount(filteredProducts.reduce((s, p) => s + (Number(p.tax) || 0), 0)),
          revenue: formatAmount(revTotal),
        },
        footerNote: 'For cost and margin by item, open Item Profit.',
      });
    }

    if (activeTab === 'groups') {
      if (!filteredGroups.length) return null;
      const show = new Set(visibleGroupCols);
      show.add('sn');
      const dimLabel = GROUP_DIM_LABEL[groupDim];
      const uniqueBills = scopedBills.filter((b) => {
        if (groupDim === 'customer') {
          const name = String(b.customerName || '').trim() || 'Walk-in';
          return filteredGroups.some((g) => g.name === name);
        }
        return (b.items || []).some((it) =>
          filteredGroups.some((g) => g.name === groupKeyForItem(it, groupDim))
        );
      }).length;
      const qtySum = filteredGroups.reduce((s, r) => s + r.qty, 0);
      const amtSum = filteredGroups.reduce((s, r) => s + r.amount, 0);
      const discSumG = filteredGroups.reduce((s, r) => s + r.discount, 0);
      const taxSumG = filteredGroups.reduce((s, r) => s + r.tax, 0);
      return simpleA4ToJsreport({
        ...reportBase,
        title: `${dimLabel} Sale Report`,
        filters: salesFilterLine,
        kpis: [
          {
            label:
              groupDim === 'customer'
                ? 'Customers'
                : groupDim === 'company'
                  ? 'Companies'
                  : 'Categories',
            value: String(filteredGroups.length),
          },
          { label: 'Amount', value: formatMoney(amtSum) },
        ],
        columns: pickReportColumns(
          [
            { key: 'name' as const, label: dimLabel },
            { key: 'bills' as const, label: 'Bills', align: 'right' as const, hug: true },
            { key: 'qty' as const, label: 'Qty', align: 'right' as const, hug: true },
            { key: 'discount' as const, label: 'Discount', align: 'right' as const, hug: true },
            ...(taxEnabled
              ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true }]
              : []),
            { key: 'amount' as const, label: 'Amount', align: 'right' as const, hug: true },
          ],
          show
        ),
        rows: withReportSerial(
          filteredGroups.map((r) => ({
            name: r.name,
            bills: r.bills,
            qty: String(r.qty),
            discount: formatAmount(r.discount),
            tax: formatAmount(r.tax),
            amount: formatAmount(r.amount),
          }))
        ),
        totalsRow: {
          sn: '',
          name: 'Total',
          bills: uniqueBills,
          qty: String(Math.round(qtySum * 1000) / 1000),
          discount: formatAmount(discSumG),
          tax: formatAmount(taxSumG),
          amount: formatAmount(amtSum),
        },
      });
    }

    if (activeTab === 'collection') {
      if (!collectionRows.length) return null;
      const billCount = filteredBills.length;
      const amtSum = collectionRows.reduce((s, r) => s + r.amount, 0);
      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Collection Report',
        filters: salesFilterLine,
        kpis: [
          { label: 'Bills', value: String(billCount) },
          { label: 'Methods', value: String(collectionRows.length) },
          { label: 'Collected', value: formatMoney(amtSum) },
        ],
        columns: [
          { key: 'method', label: 'Payment' },
          { key: 'bills', label: 'Bills', align: 'right', hug: true },
          { key: 'amount', label: 'Amount', align: 'right', hug: true },
        ],
        rows: collectionRows.map((r) => ({
          method: r.method,
          bills: r.bills,
          amount: formatAmount(r.amount),
        })),
        totalsRow: {
          method: 'Total',
          bills: billCount,
          amount: formatAmount(amtSum),
        },
        footerNote: 'Mixed bills split across methods. Bill count is per method that received money.',
      });
    }

    if (activeTab === 'discounts') {
      if (!discountBills.length) return null;
      const discSum = discountBills.reduce((s, b) => s + (Number(b.discount) || 0), 0);
      const taxSum = discountBills.reduce((s, b) => s + (Number(b.tax) || 0), 0);
      const totSum = discountBills.reduce((s, b) => s + (Number(b.total) || 0), 0);
      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Discount Report',
        filters: salesFilterLine,
        kpis: [
          { label: 'Discounted bills', value: String(discountBills.length) },
          { label: 'Discount', value: formatMoney(discSum) },
        ],
        columns: [
          { key: 'invoiceNumber', label: 'Invoice #' },
          { key: 'customerName', label: 'Customer' },
          { key: 'createdByName', label: 'User' },
          { key: 'discount', label: 'Discount', align: 'right', hug: true },
          ...(taxEnabled
            ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true }]
            : []),
          { key: 'total', label: 'Total', align: 'right', hug: true },
        ],
        rows: discountBills.map((b) => ({
          invoiceNumber: b.invoiceNumber,
          customerName: b.customerName || 'Walk-in',
          createdByName: b.createdByName || '—',
          discount: formatAmount(b.discount || 0),
          tax: formatAmount(b.tax || 0),
          total: formatAmount(b.total),
        })),
        totalsRow: {
          invoiceNumber: 'Total',
          customerName: '',
          createdByName: '',
          discount: formatAmount(discSum),
          tax: formatAmount(taxSum),
          total: formatAmount(totSum),
        },
      });
    }

    const billFamily =
      activeTab === 'bills' ||
      activeTab === 'detail' ||
      activeTab === 'invoice' ||
      activeTab === 'salesmanSummary' ||
      activeTab === 'salesmanDetail' ||
      activeTab === 'userSummary' ||
      activeTab === 'userDetail';
    if (billFamily) {
      if (!data) return null;
      const invoiceRows = filteredBills;
      const periodReturnRows = filteredReturns;
      if (!invoiceRows.length && !(activeTab === 'bills' && periodReturnRows.length)) return null;
      const returnAmountByInvoice = new Map<string, number>();
      for (const r of periodReturnRows) {
        const key = (r.invoiceNumber || '').trim().toLowerCase();
        if (!key) continue;
        returnAmountByInvoice.set(key, (returnAmountByInvoice.get(key) || 0) + (Number(r.total) || 0));
      }
      const billReturnAmount = (inv: AnalyticsBill) =>
        returnAmountByInvoice.get((inv.invoiceNumber || '').trim().toLowerCase()) || 0;
      const showBills = new Set(
        activeTab === 'salesmanDetail' ? visibleSalesmanDetailCols : visibleBillCols
      );
      const billColMeta: { key: BillColKey; label: string; align?: 'left' | 'right' }[] = [
        { key: 'invoiceNumber', label: 'Invoice #' },
        { key: 'customerName', label: 'Customer' },
        { key: 'salesman', label: 'Salesman' },
        { key: 'createdByName', label: 'User' },
        { key: 'paymentMethod', label: 'Payment' },
        { key: 'itemCount', label: 'Items', align: 'right' },
        { key: 'subtotal', label: 'Subtotal', align: 'right' },
        { key: 'discount', label: 'Discount', align: 'right' },
        ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const }] : []),
        ...(showProfit ? [{ key: 'profit' as const, label: 'GP', align: 'right' as const }] : []),
        { key: 'returnAmount', label: 'Returns', align: 'right' },
        { key: 'creditAmount', label: 'Credit', align: 'right' },
        { key: 'notes', label: 'Notes' },
        reportDateColMeta(),
        reportDateTimeColMeta(),
        { key: 'total', label: 'Total', align: 'right' },
      ];
      const mapBill = (inv: AnalyticsBill) => ({
        invoiceNumber: inv.invoiceNumber,
        ...reportTimestampCells(inv.createdAt),
        customerName: inv.customerName || '—',
        salesman: inv.salesman?.trim() || '—',
        createdByName: inv.createdByName?.trim() || 'No user',
        paymentMethod: paymentMethodLabel(inv.paymentMethod),
        itemCount: inv.itemCount,
        subtotal: formatAmount(inv.subtotal ?? 0),
        discount: formatAmount(inv.discount ?? 0),
        tax: formatAmount(inv.tax ?? 0),
        total: formatAmount(inv.total),
        profit: inv.profit != null ? formatAmount(inv.profit) : '—',
        returnAmount: formatAmount(billReturnAmount(inv)),
        creditAmount: formatAmount(inv.creditAmount ?? 0),
        notes: inv.notes?.trim() || '—',
      });
      const billTotals = (list: AnalyticsBill[]) => {
        const linesSum = list.reduce((s, b) => s + (Number(b.itemCount) || 0), 0);
        const subtotalSum = list.reduce((s, b) => s + (Number(b.subtotal) || 0), 0);
        const discountSum = list.reduce((s, b) => s + (Number(b.discount) || 0), 0);
        const taxSum = list.reduce((s, b) => s + (Number(b.tax) || 0), 0);
        const totalSum = list.reduce((s, b) => s + (Number(b.total) || 0), 0);
        const profitSum = list.reduce((s, b) => s + (Number(b.profit) || 0), 0);
        const returnSum = list.reduce((s, b) => s + billReturnAmount(b), 0);
        const creditSum = list.reduce((s, b) => s + (Number(b.creditAmount) || 0), 0);
        const hasProfitVals = list.some((b) => b.profit != null);
        return {
          sn: '',
          invoiceNumber: 'Total',
          customerName: '',
          salesman: '',
          createdByName: '',
          paymentMethod: '',
          itemCount: linesSum,
          subtotal: formatAmount(subtotalSum),
          discount: formatAmount(discountSum),
          tax: formatAmount(taxSum),
          total: formatAmount(totalSum),
          profit: showProfit && hasProfitVals ? formatAmount(profitSum) : '',
          returnAmount: formatAmount(returnSum),
          creditAmount: formatAmount(creditSum),
          notes: '',
          date: '',
          dateTime: '',
        };
      };
      const filterLine = salesFilterLine;
      const listedTotal = invoiceRows.reduce((s, b) => s + (Number(b.total) || 0), 0);

      const listedReturnTotal = invoiceRows.reduce((s, b) => s + billReturnAmount(b), 0);
      const returnsKpi =
        listedReturnTotal > 0.001
          ? [{ label: 'Returns', value: formatMoney(listedReturnTotal) }]
          : [];
      const listedInvKeys = new Set(
        invoiceRows.map((b) => (b.invoiceNumber || '').trim().toLowerCase()).filter(Boolean)
      );
      const listedProfitReversed = periodReturnRows.reduce((s, r) => {
        const key = (r.invoiceNumber || '').trim().toLowerCase();
        if (!key || !listedInvKeys.has(key)) return s;
        return s + (Number(r.profitReversed) || 0);
      }, 0);
      const listedProfitAfterReturn =
        Math.round(
          (invoiceRows.reduce((s, b) => s + (Number(b.profit) || 0), 0) - listedProfitReversed) *
            100
        ) / 100;
      const profitKpi = showProfit
        ? [{ label: 'Profit after return', value: formatMoney(listedProfitAfterReturn) }]
        : [];

      const lineHug = activeTab === 'detail';
      const lineColMeta: { key: DetailColKey; label: string; align?: 'left' | 'right'; hug?: boolean }[] = [
        { key: 'name', label: 'Item' },
        { key: 'qty', label: 'Qty', align: 'right', ...(lineHug ? { hug: true } : {}) },
        { key: 'rate', label: 'Rate', align: 'right', ...(lineHug ? { hug: true } : {}) },
        { key: 'subtotal', label: 'Subtotal', align: 'right', ...(lineHug ? { hug: true } : {}) },
        { key: 'discPct', label: 'Disc%', align: 'right', ...(lineHug ? { hug: true } : {}) },
        { key: 'discAmt', label: 'DiscAmnt', align: 'right', ...(lineHug ? { hug: true } : {}) },
        ...(taxEnabled
          ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const, ...(lineHug ? { hug: true } : {}) }]
          : []),
        { key: 'total', label: 'Total', align: 'right', ...(lineHug ? { hug: true } : {}) },
        { key: 'returnAmount', label: 'Returns', align: 'right', ...(lineHug ? { hug: true } : {}) },
      ];
      const invoiceItemSections = (bills: AnalyticsBill[]) => {
        const lineCols = pickReportColumns(lineColMeta, new Set(visibleDetailCols));
        const echoIds = new Set<string>();
        const seenInvoice = new Set<string>();
        const sections: ReturnType<typeof reportSectionHeading> & {
          columns: typeof lineCols;
          rows: Record<string, string | number>[];
          totalsRow: Record<string, string | number>;
        }[] = [];
        for (let i = 0; i < bills.length; i++) {
          const b = bills[i];
          if (echoIds.has(b.id)) continue;
          const invKey = (b.invoiceNumber || '').trim().toLowerCase();
          if (invKey) {
            if (seenInvoice.has(invKey)) continue;
            seenInvoice.add(invKey);
          }
          const ret = billReturnAmount(b);
          const relatedReturns = periodReturnRows.filter(
            (r) => (r.invoiceNumber || '').trim().toLowerCase() === invKey
          );
          for (let j = i + 1; j < bills.length; j++) {
            const n = bills[j];
            const nKey = (n.invoiceNumber || '').trim().toLowerCase();
            const sameNumber = Boolean(invKey) && nKey === invKey;
            const namedReturn =
              nKey.startsWith('ret') ||
              relatedReturns.some(
                (r) => r.id === n.id || (r.returnNumber && r.returnNumber === n.invoiceNumber)
              );
            const orphanEcho = !nKey && billLooksLikeReturnEcho(n, relatedReturns);
            if (sameNumber || namedReturn || orphanEcho) echoIds.add(n.id);
          }
          const saleItems = saleItemsWithoutAppendedReturns(b.items || [], relatedReturns);
          const lineReturns = allocateInvoiceLineReturns(saleItems, relatedReturns, ret);
          const lines = mapSaleDetailLines(saleItems, formatAmount, ret, lineReturns);
          sections.push({
            ...reportSectionHeading(b.invoiceNumber, [
              b.customerName || '—',
              paymentMethodLabel(b.paymentMethod),
              b.createdByName?.trim() ? `Entered by ${b.createdByName.trim()}` : null,
              ret > 0.001 ? `Returns ${formatAmount(ret)}` : null,
              formatReportDateTime(b.createdAt),
            ]),
            columns: lineCols,
            rows: lines.rows,
            totalsRow: lines.totalsRow,
          });
        }
        return sections;
      };

      if (activeTab === 'detail') {
        if (!invoiceRows.some((b) => (b.items || []).length)) return null;
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Sale Detail Report',
          filters: filterLine,
          kpis: [
            { label: 'Bills', value: String(invoiceRows.length) },
            { label: 'Listed total', value: formatMoney(listedTotal) },
            ...returnsKpi,
            ...profitKpi,
          ],
          columns: [],
          rows: [],
          sections: invoiceItemSections(invoiceRows),
        });
      }

      if (activeTab === 'invoice') {
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Invoice Wise Report',
          filters: filterLine,
          kpis: [
            { label: 'Invoices', value: String(invoiceRows.length) },
            { label: 'Total', value: formatMoney(listedTotal) },
            ...returnsKpi,
            ...profitKpi,
          ],
          columns: [],
          rows: [],
          sections: invoiceItemSections(invoiceRows),
        });
      }

      if (activeTab === 'salesmanSummary') {
        const show = new Set(visibleSalesmanSummaryCols);
        const map = new Map<
          string,
          { bills: number; total: number; returnAmount: number; discount: number; tax: number }
        >();
        for (const b of invoiceRows) {
          const key = (b.salesman || '').trim() || 'No salesman';
          const prev = map.get(key) || { bills: 0, total: 0, returnAmount: 0, discount: 0, tax: 0 };
          prev.bills += 1;
          prev.total += Number(b.total) || 0;
          prev.returnAmount += billReturnAmount(b);
          prev.discount += Number(b.discount) || 0;
          prev.tax += Number(b.tax) || 0;
          map.set(key, prev);
        }
        const rows = Array.from(map.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([salesman, v]) => ({
            salesman,
            bills: v.bills,
            discount: formatAmount(v.discount),
            tax: formatAmount(v.tax),
            returnAmount: formatAmount(v.returnAmount),
            total: formatAmount(v.total),
            _total: v.total,
            _bills: v.bills,
            _returnAmount: v.returnAmount,
            _discount: v.discount,
            _tax: v.tax,
          }));
        const billsSum = rows.reduce((s, r) => s + r._bills, 0);
        const totalSum = rows.reduce((s, r) => s + r._total, 0);
        const returnSum = rows.reduce((s, r) => s + r._returnAmount, 0);
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Salesman Wise Summary Report',
          filters: filterLine,
          kpis: [
            { label: 'Salesmen', value: String(rows.length) },
            { label: 'Bills', value: String(billsSum) },
            ...returnsKpi,
            ...profitKpi,
            { label: 'Total', value: formatMoney(totalSum) },
          ],
          columns: pickReportColumns(
            [
              { key: 'salesman' as const, label: 'Salesman', hug: false },
              { key: 'bills' as const, label: 'Bills', align: 'right' as const, hug: true },
              { key: 'discount' as const, label: 'Discount', align: 'right' as const, hug: true },
              ...(taxEnabled
                ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true }]
                : []),
              { key: 'returnAmount' as const, label: 'Returns', align: 'right' as const, hug: true },
              { key: 'total' as const, label: 'Total', align: 'right' as const, hug: true },
            ],
            show
          ),
          rows: withReportSerial(
            rows.map(({ _total, _bills, _returnAmount, _discount, _tax, ...row }) => row)
          ),
          totalsRow: {
            sn: '',
            salesman: 'Total',
            bills: billsSum,
            discount: formatAmount(rows.reduce((s, r) => s + r._discount, 0)),
            tax: formatAmount(rows.reduce((s, r) => s + r._tax, 0)),
            returnAmount: formatAmount(returnSum),
            total: formatAmount(totalSum),
          },
        });
      }

      const billCols = pickReportColumns(billColMeta, showBills, (c) => {
        if (activeTab === 'salesmanDetail' && c.key === 'salesman') return false;
        if (activeTab === 'userDetail' && c.key === 'createdByName') return false;
        return true;
      });

      if (activeTab === 'userSummary') {
        const show = new Set(visibleUserSummaryCols);
        const map = new Map<
          string,
          { bills: number; total: number; returnAmount: number; discount: number; tax: number }
        >();
        for (const b of invoiceRows) {
          const key = (b.createdByName || '').trim() || 'No user';
          const prev = map.get(key) || { bills: 0, total: 0, returnAmount: 0, discount: 0, tax: 0 };
          prev.bills += 1;
          prev.total += Number(b.total) || 0;
          prev.returnAmount += billReturnAmount(b);
          prev.discount += Number(b.discount) || 0;
          prev.tax += Number(b.tax) || 0;
          map.set(key, prev);
        }
        const rows = Array.from(map.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([user, v]) => ({
            user,
            bills: v.bills,
            discount: formatAmount(v.discount),
            tax: formatAmount(v.tax),
            returnAmount: formatAmount(v.returnAmount),
            total: formatAmount(v.total),
            _total: v.total,
            _bills: v.bills,
            _returnAmount: v.returnAmount,
            _discount: v.discount,
            _tax: v.tax,
          }));
        const billsSum = rows.reduce((s, r) => s + r._bills, 0);
        const totalSum = rows.reduce((s, r) => s + r._total, 0);
        const returnSum = rows.reduce((s, r) => s + r._returnAmount, 0);
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'User Wise Summary Report',
          filters: filterLine,
          kpis: [
            { label: 'Users', value: String(rows.length) },
            { label: 'Bills', value: String(billsSum) },
            ...returnsKpi,
            ...profitKpi,
            { label: 'Total', value: formatMoney(totalSum) },
          ],
          columns: pickReportColumns(
            [
              { key: 'user' as const, label: 'User', hug: false },
              { key: 'bills' as const, label: 'Bills', align: 'right' as const, hug: true },
              { key: 'discount' as const, label: 'Discount', align: 'right' as const, hug: true },
              ...(taxEnabled
                ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true }]
                : []),
              { key: 'returnAmount' as const, label: 'Returns', align: 'right' as const, hug: true },
              { key: 'total' as const, label: 'Total', align: 'right' as const, hug: true },
            ],
            show
          ),
          rows: withReportSerial(
            rows.map(({ _total, _bills, _returnAmount, _discount, _tax, ...row }) => row)
          ),
          totalsRow: {
            sn: '',
            user: 'Total',
            bills: billsSum,
            discount: formatAmount(rows.reduce((s, r) => s + r._discount, 0)),
            tax: formatAmount(rows.reduce((s, r) => s + r._tax, 0)),
            returnAmount: formatAmount(returnSum),
            total: formatAmount(totalSum),
          },
        });
      }

      if (activeTab === 'userDetail') {
        const map = new Map<string, AnalyticsBill[]>();
        for (const b of invoiceRows) {
          const key = (b.createdByName || '').trim() || 'No user';
          const list = map.get(key);
          if (list) list.push(b);
          else map.set(key, [b]);
        }
        const grouped = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'User Wise Detail Report',
          filters: filterLine,
          kpis: [
            { label: 'Bills listed', value: String(invoiceRows.length) },
            { label: 'Listed total', value: formatMoney(listedTotal) },
            ...returnsKpi,
            ...profitKpi,
          ],
          columns: [],
          rows: [],
          sections: grouped.map(([title, list]) => ({
            ...reportSectionHeading(title),
            columns: billCols,
            rows: withReportSerial(list.map(mapBill)),
            totalsRow: billTotals(list),
          })),
        });
      }

      if (activeTab === 'salesmanDetail') {
        const map = new Map<string, AnalyticsBill[]>();
        for (const b of invoiceRows) {
          const key = (b.salesman || '').trim() || 'No salesman';
          const list = map.get(key);
          if (list) list.push(b);
          else map.set(key, [b]);
        }
        const grouped = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Salesman Wise Detail Report',
          filters: filterLine,
          kpis: [
            { label: 'Bills listed', value: String(invoiceRows.length) },
            { label: 'Listed total', value: formatMoney(listedTotal) },
            ...returnsKpi,
            ...profitKpi,
          ],
          columns: [],
          rows: [],
          sections: grouped.map(([title, list]) => ({
            ...reportSectionHeading(title),
            columns: billCols,
            rows: withReportSerial(list.map(mapBill)),
            totalsRow: billTotals(list),
          })),
        });
      }

      const listedInvoiceKeys = new Set(
        invoiceRows.map((b) => (b.invoiceNumber || '').trim().toLowerCase()).filter(Boolean)
      );
      const orphanReturns = periodReturnRows.filter((r) => {
        const key = (r.invoiceNumber || '').trim().toLowerCase();
        return !key || !listedInvoiceKeys.has(key);
      });
      const summaryReturnTotal =
        invoiceRows.reduce((s, b) => s + billReturnAmount(b), 0) +
        orphanReturns.reduce((s, r) => s + (Number(r.total) || 0), 0);

      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Sale Summary Report',
        filters: filterLine,
        kpis: [
          { label: 'Bills listed', value: String(invoiceRows.length) },
          { label: 'Listed total', value: formatMoney(listedTotal) },
          {
            label: 'Returns',
            value: formatMoney(metrics.totalRefunds),
            hint: `${metrics.totalReturns} return(s)`,
          },
          { label: 'Period net', value: formatMoney(metrics.totalRevenue) },
          ...profitKpi,
        ],
        columns: billCols,
        rows: withReportSerial([
          ...invoiceRows.map(mapBill),
          ...orphanReturns.map((r) => ({
            invoiceNumber: r.invoiceNumber || r.returnNumber,
            customerName: r.customerName || '—',
            salesman: '—',
            createdByName: '—',
            paymentMethod: 'Return',
            itemCount: r.itemCount,
            subtotal: '',
            discount: '',
            tax: '',
            total: '',
            profit: '',
            returnAmount: formatAmount(r.total),
            creditAmount: '',
            notes: r.returnNumber,
            ...reportTimestampCells(r.createdAt),
          })),
        ]),
        totalsRow: {
          ...billTotals(invoiceRows),
          returnAmount: formatAmount(summaryReturnTotal),
        },
      });
    }

    // Day-wise
    if (activeTab !== 'trend') return null;
    const trend = displayTrend;
    if (!trend.length) return null;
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
      const discount = Number(row.discount) || 0;
      const tax = Number(row.tax) || 0;
      const avgBill = transactions > 0 ? revenue / transactions : 0;
      const margin = revenue > 0 && showProfit ? (profit / revenue) * 100 : 0;
      return {
        date: formatReportDate(row.key),
        transactions,
        returns,
        returnAmount: formatAmount(returnAmount),
        gross: formatAmount(gross),
        discount: formatAmount(discount),
        tax: formatAmount(tax),
        revenue: formatAmount(revenue),
        avgBill: formatAmount(avgBill),
        profit: formatAmount(profit),
        margin: showProfit ? `${margin.toFixed(1)}%` : '',
        _gross: gross,
        _returnAmount: returnAmount,
        _revenue: revenue,
        _profit: profit,
        _avgBill: avgBill,
        _discount: discount,
        _tax: tax,
      };
    });

    const billsSum = enriched.reduce((s, r) => s + r.transactions, 0);
    const returnsSum = enriched.reduce((s, r) => s + r.returns, 0);
    const returnAmtSum = enriched.reduce((s, r) => s + r._returnAmount, 0);
    const grossSum = enriched.reduce((s, r) => s + r._gross, 0);
    const salesSum = enriched.reduce((s, r) => s + r._revenue, 0);
    const profitSum = enriched.reduce((s, r) => s + r._profit, 0);
    const discountSum = enriched.reduce((s, r) => s + r._discount, 0);
    const taxSum = enriched.reduce((s, r) => s + r._tax, 0);
    const avgBillTotal = billsSum > 0 ? salesSum / billsSum : 0;
    const marginTotal = salesSum > 0 && showProfit ? (profitSum / salesSum) * 100 : 0;

    const colMeta: {
      key: DaywiseColKey;
      label: string;
      align?: 'left' | 'right';
    }[] = [
      reportDateColMetaLeft(),
      { key: 'transactions', label: 'Bills', align: 'right' },
      { key: 'returns', label: 'Ret. #', align: 'right' },
      { key: 'returnAmount', label: 'Returns', align: 'right' },
      { key: 'gross', label: 'Gross', align: 'right' },
      { key: 'discount', label: 'Discount', align: 'right' },
      ...(taxEnabled
        ? [{ key: 'tax' as const, label: 'Tax', align: 'right' as const }]
        : []),
      { key: 'avgBill', label: 'Avg bill', align: 'right' },
      ...(showProfit
        ? [
            { key: 'profit' as const, label: 'GP', align: 'right' as const },
            { key: 'margin' as const, label: 'Margin %', align: 'right' as const },
          ]
        : []),
      { key: 'revenue', label: 'Net Sales', align: 'right' },
    ];
    const columns = colMeta.filter((c) => show.has(c.key));
    const tableRows = enriched.map(
      ({
        _gross: _g,
        _returnAmount: _ra,
        _revenue: _rv,
        _profit: _p,
        _avgBill: _ab,
        _discount: _d,
        _tax: _t,
        ...row
      }) => row
    );

    return simpleA4ToJsreport({
      ...reportBase,
      title: 'Day-wise Sales Report',
      filters: salesFilterLine,
      subtitle: hasSidebarFilters
        ? undefined
        : `Avg bill ${formatMoney(metrics.avgTransactionValue)} · Net items ${
            metrics.itemsSold - metrics.itemsReturned
          }`,
      tableTitle: 'Day-wise sales',
      kpis: hasSidebarFilters
        ? [
            { label: 'Gross sales', value: formatMoney(grossSum) },
            {
              label: 'Returns',
              value: formatMoney(returnAmtSum),
              hint: `${returnsSum} return(s)`,
            },
            { label: 'Net sales', value: formatMoney(salesSum) },
            { label: 'Bills', value: String(billsSum) },
            ...(showProfit
              ? [
                  {
                    label: 'Profit after return',
                    value: formatMoney(profitSum),
                    hint: `${marginTotal.toFixed(1)}% margin`,
                  },
                ]
              : [{ label: 'Avg bill', value: formatMoney(avgBillTotal) }]),
          ]
        : [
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
                    label: 'Profit after return',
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
      rows: tableRows,
      totalsRow: {
        date: 'Total',
        transactions: billsSum,
        returns: returnsSum,
        returnAmount: formatAmount(returnAmtSum),
        gross: formatAmount(grossSum),
        discount: formatAmount(discountSum),
        tax: formatAmount(taxSum),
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
    reportBase,
    formatMoney,
    formatAmount,
    enablePurchases,
    compare,
    filteredProducts,
    filteredGroups,
    collectionRows,
    discountBills,
    data,
    listSearch,
    filteredBills,
    metrics,
    showProfit,
    vsPriorHint,
    visibleDayCols,
    visibleBillCols,
    visibleSalesmanDetailCols,
    visibleProductCols,
    visibleItemHistoryCols,
    itemHistoryRows,
    historyProduct,
    visibleGroupCols,
    groupDim,
    drillDay,
    visibleDetailCols,
    visibleReturnCols,
    visibleSalesmanSummaryCols,
    visibleUserSummaryCols,
    visibleCompareCols,
    taxEnabled,
    paymentFilter,
    salesmanFilter,
    userFilter,
    customerFilter,
    showCustomerFilter,
    showListSearch,
    showPaymentFilter,
    showSalesmanFilter,
    showUserFilter,
    salesFilterLine,
    displayTrend,
    hasSidebarFilters,
    scopedBills,
  ]);

  const { html: reportHtml, loading: reportRenderLoading } = useJsreportHtml(
    reportPayload,
    pageOrientation
  );

  const printReport = useCallback(() => {
    if (!reportHtml) return;
    const fallback =
      SALES_REPORTS.find((r) => r.id === activeTab)?.label
        ? `${SALES_REPORTS.find((r) => r.id === activeTab)!.label} Report`
        : 'Sales Report';
    const ok = openPrintDocument(
      htmlFromPreview(previewRef.current, reportHtml),
      titleFromPrintHtml(reportHtml, fallback)
    );
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [reportHtml, activeTab, toast]);

  const exportCsv = useCallback(() => {
    const returnByInvoice = new Map<string, number>();
    for (const r of saleReturns?.rows || []) {
      const key = (r.invoiceNumber || '').trim().toLowerCase();
      if (!key) continue;
      returnByInvoice.set(key, (returnByInvoice.get(key) || 0) + (Number(r.total) || 0));
    }
    const retAmt = (inv: AnalyticsBill) =>
      returnByInvoice.get((inv.invoiceNumber || '').trim().toLowerCase()) || 0;

    if (activeTab === 'bills' || activeTab === 'salesmanDetail' || activeTab === 'userDetail') {
      const n = downloadCsv(
        `sales-${activeTab}-${todayCsvStamp()}.csv`,
        [
          { key: 'invoiceNumber', label: 'Invoice #' },
          { key: 'date', label: 'Date' },
          { key: 'customer', label: 'Customer' },
          { key: 'salesman', label: 'Salesman' },
          { key: 'user', label: 'User' },
          { key: 'payment', label: 'Payment' },
          { key: 'items', label: 'Items' },
          { key: 'discount', label: 'Discount' },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
          { key: 'total', label: 'Total' },
          { key: 'returnAmount', label: 'Returns' },
        ],
        filteredBills.map((inv) => ({
          invoiceNumber: inv.invoiceNumber,
          date: formatFullDate(inv.createdAt, true),
          customer: inv.customerName || '',
          salesman: inv.salesman || '',
          user: inv.createdByName || '',
          payment: paymentMethodLabel(inv.paymentMethod),
          items: inv.itemCount,
          discount: inv.discount || 0,
          tax: inv.tax || 0,
          total: inv.total,
          returnAmount: retAmt(inv),
        }))
      );
      toast({ title: 'CSV exported', description: `${n} bill(s)` });
      return;
    }
    if (activeTab === 'detail' || activeTab === 'invoice') {
      const flat: Record<string, string | number>[] = [];
      for (const b of filteredBills) {
        for (const it of b.items || []) {
          flat.push({
            invoiceNumber: b.invoiceNumber,
            date: formatFullDate(b.createdAt, true),
            customer: b.customerName || '',
            item: it.productName || '',
            qty: it.quantity ?? '',
            rate: it.sellingPrice ?? '',
            discount: it.discount ?? '',
            tax: it.tax ?? '',
            total: it.total ?? '',
            returnAmount: '',
          });
        }
        const ra = retAmt(b);
        if (ra > 0.001) {
          flat.push({
            invoiceNumber: b.invoiceNumber,
            date: formatFullDate(b.createdAt, true),
            customer: b.customerName || '',
            item: 'Returns',
            qty: '',
            rate: '',
            discount: '',
            tax: '',
            total: '',
            returnAmount: ra,
          });
        }
      }
      const n = downloadCsv(
        `sales-${activeTab}-lines-${todayCsvStamp()}.csv`,
        [
          { key: 'invoiceNumber', label: 'Invoice #' },
          { key: 'date', label: 'Date' },
          { key: 'customer', label: 'Customer' },
          { key: 'item', label: 'Item' },
          { key: 'qty', label: 'Qty' },
          { key: 'rate', label: 'Rate' },
          { key: 'discount', label: 'Discount' },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
          { key: 'total', label: 'Total' },
          { key: 'returnAmount', label: 'Returns' },
        ],
        flat
      );
      toast({ title: 'CSV exported', description: `${n} row(s)` });
      return;
    }
    if (activeTab === 'salesmanSummary') {
      const map = new Map<
        string,
        { bills: number; total: number; returnAmount: number; discount: number; tax: number }
      >();
      for (const b of filteredBills) {
        const key = (b.salesman || '').trim() || 'No salesman';
        const prev = map.get(key) || { bills: 0, total: 0, returnAmount: 0, discount: 0, tax: 0 };
        prev.bills += 1;
        prev.total += Number(b.total) || 0;
        prev.returnAmount += retAmt(b);
        prev.discount += Number(b.discount) || 0;
        prev.tax += Number(b.tax) || 0;
        map.set(key, prev);
      }
      const n = downloadCsv(
        `sales-salesman-summary-${todayCsvStamp()}.csv`,
        [
          { key: 'salesman', label: 'Salesman' },
          { key: 'bills', label: 'Bills' },
          { key: 'discount', label: 'Discount' },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
          { key: 'returnAmount', label: 'Returns' },
          { key: 'total', label: 'Total' },
        ],
        Array.from(map.entries()).map(([salesman, v]) => ({ salesman, ...v }))
      );
      toast({ title: 'CSV exported', description: `${n} row(s)` });
      return;
    }
    if (activeTab === 'userSummary') {
      const map = new Map<
        string,
        { bills: number; total: number; returnAmount: number; discount: number; tax: number }
      >();
      for (const b of filteredBills) {
        const key = (b.createdByName || '').trim() || 'No user';
        const prev = map.get(key) || { bills: 0, total: 0, returnAmount: 0, discount: 0, tax: 0 };
        prev.bills += 1;
        prev.total += Number(b.total) || 0;
        prev.returnAmount += retAmt(b);
        prev.discount += Number(b.discount) || 0;
        prev.tax += Number(b.tax) || 0;
        map.set(key, prev);
      }
      const n = downloadCsv(
        `sales-user-summary-${todayCsvStamp()}.csv`,
        [
          { key: 'user', label: 'User' },
          { key: 'bills', label: 'Bills' },
          { key: 'discount', label: 'Discount' },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
          { key: 'returnAmount', label: 'Returns' },
          { key: 'total', label: 'Total' },
        ],
        Array.from(map.entries()).map(([user, v]) => ({ user, ...v }))
      );
      toast({ title: 'CSV exported', description: `${n} row(s)` });
      return;
    }
    if (activeTab === 'products') {
      const n = downloadCsv(
        `sales-products-${todayCsvStamp()}.csv`,
        [
          { key: 'sn', label: 'S.#' },
          { key: 'name', label: 'Product' },
          { key: 'qty', label: 'Qty' },
          { key: 'discount', label: 'Discount' },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
          { key: 'revenue', label: 'Revenue' },
        ],
        filteredProducts.map((p, i) => ({
          sn: i + 1,
          name: p.name,
          qty: formatTopProductQty(p),
          discount: p.discount || 0,
          tax: p.tax || 0,
          revenue: p.revenue,
        }))
      );
      toast({ title: 'CSV exported', description: `${n} product(s)` });
      return;
    }
    if (activeTab === 'itemHistory') {
      if (!historyProduct || !itemHistoryRows.length) return;
      const n = downloadCsv(
        `item-history-${historyProduct.name.replace(/[^\w.-]+/g, '_').slice(0, 40)}-${todayCsvStamp()}.csv`,
        [
          { key: 'sn', label: 'S.#' },
          { key: 'invoiceNumber', label: 'Bill #' },
          { key: 'customerName', label: 'Customer' },
          { key: 'dateTime', label: 'Date / time' },
          { key: 'qty', label: 'Qty' },
          { key: 'rate', label: 'Rate' },
          { key: 'discount', label: 'Discount' },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
          { key: 'amount', label: 'Amount' },
        ],
        itemHistoryRows.map((r, i) => ({
          sn: i + 1,
          invoiceNumber: r.invoiceNumber,
          customerName: r.customerName,
          dateTime: formatReportDateTime(r.createdAt),
          qty: r.qtyLabel,
          rate: r.rate,
          discount: r.discount,
          tax: r.tax,
          amount: r.amount,
        }))
      );
      toast({ title: 'CSV exported', description: `${n} line(s)` });
      return;
    }
    if (activeTab === 'groups') {
      const dimLabel = GROUP_DIM_LABEL[groupDim];
      const n = downloadCsv(
        `sales-${groupDim}-${todayCsvStamp()}.csv`,
        [
          { key: 'name', label: dimLabel },
          { key: 'bills', label: 'Bills' },
          { key: 'qty', label: 'Qty' },
          { key: 'discount', label: 'Discount' },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
          { key: 'amount', label: 'Amount' },
        ],
        filteredGroups.map((r) => ({
          name: r.name,
          bills: r.bills,
          qty: r.qty,
          discount: r.discount,
          tax: r.tax,
          amount: r.amount,
        }))
      );
      toast({ title: 'CSV exported', description: `${n} row(s)` });
      return;
    }
    if (activeTab === 'collection') {
      const n = downloadCsv(
        `sales-collection-${todayCsvStamp()}.csv`,
        [
          { key: 'method', label: 'Payment' },
          { key: 'bills', label: 'Bills' },
          { key: 'amount', label: 'Amount' },
        ],
        collectionRows
      );
      toast({ title: 'CSV exported', description: `${n} method(s)` });
      return;
    }
    if (activeTab === 'discounts') {
      const n = downloadCsv(
        `sales-discounts-${todayCsvStamp()}.csv`,
        [
          { key: 'invoiceNumber', label: 'Invoice #' },
          { key: 'customer', label: 'Customer' },
          { key: 'user', label: 'User' },
          { key: 'discount', label: 'Discount' },
          ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
          { key: 'total', label: 'Total' },
        ],
        discountBills.map((b) => ({
          invoiceNumber: b.invoiceNumber,
          customer: b.customerName || '',
          user: b.createdByName || '',
          discount: b.discount || 0,
          tax: b.tax || 0,
          total: b.total,
        }))
      );
      toast({ title: 'CSV exported', description: `${n} bill(s)` });
      return;
    }
    if (activeTab === 'returns' && saleReturns) {
      const rows = filteredReturns;
      const n = downloadCsv(
        `sale-returns-${todayCsvStamp()}.csv`,
        [
          { key: 'returnNumber', label: 'Return #' },
          { key: 'invoiceNumber', label: 'Invoice #' },
          { key: 'customer', label: 'Customer' },
          { key: 'date', label: 'Date' },
          { key: 'total', label: 'Total' },
        ],
        rows.map((r) => ({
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
    if (activeTab !== 'trend') return;
    const trend = displayTrend;
    const n = downloadCsv(
      `sales-trend-${todayCsvStamp()}.csv`,
      [
        { key: 'day', label: 'Day' },
        { key: 'gross', label: 'Gross' },
        { key: 'discount', label: 'Discount' },
        ...(taxEnabled ? [{ key: 'tax' as const, label: 'Tax' }] : []),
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
          discount: Number(r.discount) || 0,
          tax: Number(r.tax) || 0,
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
    filteredBills,
    filteredProducts,
    filteredGroups,
    itemHistoryRows,
    historyProduct,
    collectionRows,
    discountBills,
    filteredReturns,
    listSearch,
    data,
    saleReturns,
    enablePurchases,
    compare,
    showProfit,
    groupDim,
    displayTrend,
    taxEnabled,
    toast,
  ]);

  const handlePreviewRowClick = useCallback(
    (cells: string[]) => {
      if (activeTab === 'trend') {
        const hit = displayTrend.find((row) => cells.includes(formatReportDate(row.key)));
        if (!hit) return;
        setDrillOrigin((prev) => prev ?? 'trend');
        setDrillDay(hit.key);
        setDrillInvoice(null);
        setDrillGroup(null);
        setTab('bills');
        return;
      }
      if (activeTab === 'groups') {
        const hit = filteredGroups.find((r) => cells.includes(r.name));
        if (!hit) return;
        setDrillOrigin((prev) => prev ?? 'groups');
        setDrillGroup(hit.name);
        setDrillInvoice(null);
        setTab('bills');
        return;
      }
      if (activeTab === 'itemHistory') {
        const hit = sidebarBills.find(
          (b) => b.invoiceNumber && cells.includes(b.invoiceNumber)
        );
        if (!hit) return;
        setDrillOrigin((prev) => prev ?? 'itemHistory');
        setDrillInvoice(hit.invoiceNumber);
        setTab('detail');
        return;
      }
      if (activeTab === 'bills' || activeTab === 'salesmanDetail' || activeTab === 'userDetail' || activeTab === 'discounts') {
        const hit = (activeTab === 'discounts' ? discountBills : filteredBills).find(
          (b) => b.invoiceNumber && cells.includes(b.invoiceNumber)
        );
        if (!hit) return;
        setDrillOrigin((prev) => prev ?? activeTab);
        setDrillInvoice(hit.invoiceNumber);
        setTab('detail');
      }
    },
    [activeTab, displayTrend, filteredGroups, filteredBills, discountBills, sidebarBills, setTab]
  );

  const tabLoading =
    activeTab === 'returns'
      ? returnsLoading
      : activeTab === 'bills' ||
          activeTab === 'detail' ||
          activeTab === 'invoice' ||
          activeTab === 'salesmanSummary' ||
          activeTab === 'salesmanDetail' ||
          activeTab === 'userSummary' ||
          activeTab === 'userDetail'
        ? loading || returnsLoading
        : activeTab === 'compare'
          ? compareLoading
          : loading;

  const canExport =
    activeTab === 'returns'
      ? !!saleReturns?.rows.length
      : activeTab === 'compare'
        ? !!compare?.days.length
        : activeTab === 'products'
          ? filteredProducts.length > 0
          : activeTab === 'itemHistory'
            ? itemHistoryRows.length > 0
          : activeTab === 'groups'
            ? filteredGroups.length > 0
            : activeTab === 'collection'
              ? collectionRows.length > 0
              : activeTab === 'discounts'
                ? discountBills.length > 0
                : activeTab === 'trend'
              ? (data?.trend?.length ?? 0) > 0
              : filteredBills.length > 0 ||
                (activeTab === 'bills' && !!saleReturns?.rows.length);

  const nudgePreviewZoom = (dir: -1 | 1) => {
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
            : activeTab === 'itemHistory'
              ? historyProduct
                ? 'No sales for this item in the selected period'
                : 'Select an item in the filters'
            : activeTab === 'groups'
              ? `No ${GROUP_DIM_LABEL[groupDim].toLowerCase()} sales in this period`
              : activeTab === 'collection'
                ? 'No collections in this period'
                : activeTab === 'discounts'
                  ? 'No discounted bills in this period'
                  : activeTab === 'trend'
                ? 'No day-wise data'
                : 'No bills in selected period';

  return (
    <PageShell fillViewport className="flex min-h-0 flex-col gap-2">
      <PageTitleBar title="Sales Report" icon={BarChart3} className="pb-1.5" />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[300px_1fr]">
          <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
            <ReportStudioAsideHeader />
            <ReportStudioAsideScroll>
              <ReportStudioFilterSection>
                <ReportFilterField label="Report">
                  <Select value={activeTab} onValueChange={(v) => setTab(v as TabId)}>
                    <SelectTrigger className={reportFilterInputClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={reportFilterSelectContentClass}>
                      {visibleTabs.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </ReportFilterField>
                <ReportPeriodSelect
                  idPrefix="sales"
                  preset={period.preset}
                  onPresetChange={period.setPreset}
                  customStart={period.customStart}
                  customEnd={period.customEnd}
                  onCustomStartChange={period.setCustomStart}
                  onCustomEndChange={period.setCustomEnd}
                />
                {activeTab === 'itemHistory' && (
                  <ReportFilterField label="Item" htmlFor="itemHistoryProduct">
                    <ReportItemProductFilter
                      value={historyProduct}
                      onChange={setHistoryProduct}
                      periodOptions={periodItemOptions}
                    />
                  </ReportFilterField>
                )}
                {activeTab === 'groups' && (
                  <ReportFilterField label="Group by">
                    <Select
                      value={groupDim}
                      onValueChange={(v) => {
                        setGroupDim(v as GroupDim);
                        setDrillGroup(null);
                      }}
                    >
                      <SelectTrigger className={reportFilterInputClass}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className={reportFilterSelectContentClass}>
                        <SelectItem value="customer">Customer</SelectItem>
                        <SelectItem value="company">Company</SelectItem>
                        <SelectItem value="category">Category</SelectItem>
                      </SelectContent>
                    </Select>
                  </ReportFilterField>
                )}
                {showPaymentFilter && (
                  <ReportMultiFilter
                    label="Payment"
                    options={paymentOptions}
                    selected={paymentFilter}
                    onChange={setPaymentFilter}
                  />
                )}
                {showSalesmanFilter && (
                  <ReportMultiFilter
                    label="Salesman"
                    options={salesmanOptions}
                    selected={salesmanFilter}
                    onChange={setSalesmanFilter}
                  />
                )}
                {showUserFilter && (
                  <ReportMultiFilter
                    label="User"
                    options={userOptions}
                    selected={userFilter}
                    onChange={setUserFilter}
                  />
                )}
                {showCustomerFilter && (
                  <ReportMultiFilter
                    label="Customer"
                    options={customerOptions}
                    selected={customerFilter}
                    onChange={setCustomerFilter}
                  />
                )}
                {showListSearch && (
                  <ReportFilterField label="Search" htmlFor="salesSearch">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="salesSearch"
                        value={listSearch}
                        onChange={(e) => setListSearch(e.target.value)}
                        placeholder={
                          activeTab === 'products'
                            ? 'Item name…'
                            : activeTab === 'groups'
                              ? `${GROUP_DIM_LABEL[groupDim]} name…`
                              : activeTab === 'returns'
                                ? 'Return # or customer…'
                                : 'Invoice # or customer…'
                        }
                        className={reportFilterSearchInputClass}
                      />
                    </div>
                  </ReportFilterField>
                )}

                {activeColumnPicker ? (
                  <ReportColumnsCollapsible
                    defs={activeColumnPicker.defs}
                    visible={activeColumnPicker.visible}
                    onToggle={activeColumnPicker.toggle}
                    open={columnsOpen}
                    onOpenChange={setColumnsOpen}
                  />
                ) : null}
                {activeTab === 'products' && (
                  <p className="border-t border-border/50 pt-2.5 text-xs leading-snug text-muted-foreground">
                    Cost &amp; margin:{' '}
                    <Link to="/item-profit" className="underline underline-offset-2 hover:text-foreground">
                      Item Profit
                    </Link>
                  </p>
                )}
                {(activeTab === 'trend' ||
                  activeTab === 'groups' ||
                  activeTab === 'bills' ||
                  activeTab === 'salesmanDetail' ||
                  activeTab === 'userDetail' ||
                  activeTab === 'discounts' ||
                  activeTab === 'itemHistory') && (
                  <p className="border-t border-border/50 pt-2.5 text-xs leading-snug text-muted-foreground">
                    Click a preview row to open the next report.
                  </p>
                )}
                {(drillDay || drillInvoice || drillGroup) && (
                  <p className="border-t border-border/50 pt-2.5 text-xs leading-snug text-muted-foreground">
                    Back goes to the previous report. Period / X clears the drill.
                  </p>
                )}
              </ReportStudioFilterSection>
            </ReportStudioAsideScroll>
          </aside>

          <section className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-neutral-200/70 dark:bg-neutral-950/50">
            <div className="grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 bg-card px-2">
              <div className="flex min-w-0 items-center gap-1 overflow-hidden">
                {(drillDay || drillInvoice || drillGroup) && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 shrink-0 gap-0.5 px-1.5 text-xs"
                      onClick={popDrill}
                      title="Back one step"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Back
                    </Button>
                    <button
                      type="button"
                      className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      onClick={exitDrill}
                    >
                      Period
                    </button>
                    {drillDay ? (
                      <>
                        <span className="shrink-0 text-xs text-muted-foreground">›</span>
                        <button
                          type="button"
                          className="truncate text-xs text-foreground underline-offset-2 hover:underline"
                          onClick={() => {
                            setDrillInvoice(null);
                            setDrillGroup(null);
                            if (activeTab === 'detail' || activeTab === 'invoice') setTab('bills');
                          }}
                        >
                          {formatReportDate(drillDay)}
                        </button>
                      </>
                    ) : null}
                    {drillGroup ? (
                      <>
                        <span className="shrink-0 text-xs text-muted-foreground">›</span>
                        <button
                          type="button"
                          className="truncate text-xs text-foreground underline-offset-2 hover:underline"
                          onClick={() => {
                            setDrillInvoice(null);
                            if (activeTab === 'detail' || activeTab === 'invoice') setTab('bills');
                          }}
                        >
                          {drillGroup}
                        </button>
                      </>
                    ) : null}
                    {drillInvoice ? (
                      <>
                        <span className="shrink-0 text-xs text-muted-foreground">›</span>
                        <span className="truncate text-xs text-foreground">{drillInvoice}</span>
                      </>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 shrink-0 px-0"
                      onClick={exitDrill}
                      title="Clear drill-down"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}
              </div>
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
                  disabled={previewZoom <= PREVIEW_ZOOM_STEPS[0]}
                  onClick={() => nudgePreviewZoom(-1)}
                  title="Zoom out"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <span className="hidden min-w-[2.5rem] text-center text-[10px] tabular-nums text-muted-foreground sm:inline">
                  {`${Math.round(previewZoom * 100)}%`}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 px-0"
                  disabled={previewZoom >= PREVIEW_ZOOM_STEPS[PREVIEW_ZOOM_STEPS.length - 1]}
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
              {tabLoading || reportRenderLoading ? (
                <div className="flex h-full items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : reportHtml ? (
                <PrintPreviewFrame
                  ref={previewRef}
                  html={reportHtml}
                  variant="a4"
                  orientation={pageOrientation}
                  scale={previewZoom}
                  onPageInfo={setPreviewPages}
                  onTableRowClick={
                    activeTab === 'trend' ||
                    activeTab === 'groups' ||
                    activeTab === 'bills' ||
                    activeTab === 'salesmanDetail' ||
                    activeTab === 'userDetail' ||
                    activeTab === 'discounts' ||
                    activeTab === 'itemHistory'
                      ? handlePreviewRowClick
                      : undefined
                  }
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
