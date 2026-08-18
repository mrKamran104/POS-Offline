import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Loader2,
  RefreshCw,
  ClipboardList,
  Download,
  Printer,
  ZoomIn,
  ZoomOut,
  ChevronUp,
  ChevronDown,
  Search,
  X,
} from 'lucide-react';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { StockInsights } from '@/lib/stockInsights';
import { purchaseSuggestionLabel } from '@/lib/stockInsights';
import { formatLooseStockDisplay } from '@/lib/looseStock';
import { getEditionShopFallback } from '@/lib/branding';
import { paymentMethodLabel } from '@/lib/paymentSplit';
import {
  pickReportColumns,
  reportSnColDefEntry,
  reportSnColMeta,
  formatReportDate,
  formatReportDateTime,
  formatReportPeriod,
  reportAppliedFiltersLine,
  reportSectionHeading,
  reportDateColMeta,
  reportDateTimeColMeta,
  reportTimestampCells,
  withReportSerial,
} from '@/lib/reportColumns';

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;
type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number];

type PurchaseColKey =
  | 'sn'
  | 'purchaseNumber'
  | 'supplierName'
  | 'createdByName'
  | 'payMethod'
  | 'itemCount'
  | 'subtotal'
  | 'discount'
  | 'tax'
  | 'returnAmount'
  | 'total'
  | 'date'
  | 'dateTime';
const PURCHASE_COL_DEFS: { key: PurchaseColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'purchaseNumber', label: 'Bill #', locked: true },
  { key: 'supplierName', label: 'Supplier' },
  { key: 'createdByName', label: 'User' },
  { key: 'payMethod', label: 'Payment' },
  { key: 'itemCount', label: 'Lines' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'discount', label: 'Discount' },
  { key: 'tax', label: 'Tax' },
  { key: 'returnAmount', label: 'Returns' },
  reportDateColMeta(),
  reportDateTimeColMeta(),
  { key: 'total', label: 'Total', locked: true },
];
const DEFAULT_PURCHASE_COLS: PurchaseColKey[] = [
  'sn',
  'purchaseNumber',
  'supplierName',
  'payMethod',
  'itemCount',
  'subtotal',
  'discount',
  'tax',
  'returnAmount',
  'dateTime',
  'total',
];

type PurchaseLineColKey =
  | 'sn'
  | 'productName'
  | 'quantity'
  | 'price'
  | 'subtotal'
  | 'discPct'
  | 'discAmt'
  | 'tax'
  | 'total'
  | 'returnAmount';
const PURCHASE_LINE_COL_DEFS: { key: PurchaseLineColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'productName', label: 'Item', locked: true },
  { key: 'quantity', label: 'Qty' },
  { key: 'price', label: 'Rate' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'discPct', label: 'Disc%' },
  { key: 'discAmt', label: 'DiscAmnt' },
  { key: 'tax', label: 'Tax' },
  { key: 'total', label: 'Total', locked: true },
  { key: 'returnAmount', label: 'Returns' },
];
const DEFAULT_PURCHASE_LINE_COLS: PurchaseLineColKey[] = [
  'sn',
  'productName',
  'quantity',
  'price',
  'subtotal',
  'discPct',
  'discAmt',
  'tax',
  'total',
  'returnAmount',
];

type RestockColKey =
  | 'sn'
  | 'name'
  | 'sku'
  | 'stock'
  | 'reorderLevel'
  | 'suggestQty'
  | 'reason'
  | 'expiryDate';
const RESTOCK_COL_DEFS: { key: RestockColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'name', label: 'Item', locked: true },
  { key: 'sku', label: 'SKU' },
  { key: 'stock', label: 'Stock' },
  { key: 'reorderLevel', label: 'Reorder' },
  { key: 'reason', label: 'Reason' },
  { key: 'expiryDate', label: 'Expiry' },
  { key: 'suggestQty', label: 'Suggest', locked: true },
];
const DEFAULT_RESTOCK_COLS: RestockColKey[] = [
  'sn',
  'name',
  'sku',
  'stock',
  'reason',
  'expiryDate',
  'suggestQty',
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

/** CSV — full DD-MM-YYYY. */
function formatFullDate(raw: string | Date | null | undefined): string {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'string') {
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  }
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

type LineItem = {
  productName?: string;
  quantity?: number;
  receivedQty?: number;
  looseQty?: number;
  unitsPerPack?: number;
  tradePrice?: number;
  total?: number;
  tax?: number;
  taxRatePercent?: number;
  unit?: string;
  batchNo?: string;
  expiryDate?: string | null;
};

type PurchaseReportRow = {
  id: string;
  purchaseNumber: string;
  supplierName: string;
  itemCount: number;
  items: LineItem[];
  subtotal: number;
  discount: number;
  tax?: number;
  total: number;
  payMethod?: string;
  createdAt: string;
  createdBy?: string;
  createdByName?: string;
};

type PurchaseReportData = {
  from: string | null;
  to: string | null;
  rows: PurchaseReportRow[];
  bySupplier: { supplierName: string; count: number; total: number }[];
  totals: { count: number; total: number };
};

type PurchaseReturnRow = {
  id: string;
  returnNumber: string;
  purchaseNumber: string;
  supplierName: string;
  itemCount: number;
  items: LineItem[];
  subtotal?: number;
  discount?: number;
  tax?: number;
  total: number;
  notes: string;
  createdAt: string;
};

type PurchaseReturnsData = {
  from: string | null;
  to: string | null;
  rows: PurchaseReturnRow[];
  bySupplier?: { supplierName: string; count: number; total: number }[];
  totals: { count: number; total: number };
};

type Tab =
  | 'purchases'
  | 'detail'
  | 'invoice'
  | 'supplierSummary'
  | 'supplierDetail'
  | 'userSummary'
  | 'userDetail'
  | 'products'
  | 'returns'
  | 'restock';

const PURCHASE_REPORTS: { id: Tab; label: string }[] = [
  { id: 'purchases', label: 'Purchase Summary' },
  { id: 'detail', label: 'Purchase Detail' },
  { id: 'invoice', label: 'Invoice Wise' },
  { id: 'supplierSummary', label: 'Supplier Summary' },
  { id: 'supplierDetail', label: 'Supplier Detail' },
  { id: 'userSummary', label: 'User Summary' },
  { id: 'userDetail', label: 'User Detail' },
  { id: 'products', label: 'Product Wise' },
  { id: 'returns', label: 'Purchase Returns' },
  { id: 'restock', label: 'Restock' },
];

function lineItemQty(item: LineItem) {
  const received = Number(item.receivedQty ?? item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  const pack = Number(item.unitsPerPack) || 0;
  if (pack > 1) return formatLooseStockDisplay(received, loose, pack, 'Pcs');
  if (loose > 0) return received > 0 ? `${received} Pack + ${loose} Loose` : `${loose} Loose`;
  return String(received);
}

function suggestionStockLabel(s: {
  stock: number;
  looseQty?: number;
  unitsPerPack?: number;
}) {
  const strips = Math.max(0, Math.floor(Number(s.stock) || 0));
  const loose = Math.max(0, Math.round((Number(s.looseQty) || 0) * 100) / 100);
  const pack = Number(s.unitsPerPack) || 0;
  if (pack > 1) {
    if (strips > 0 && loose > 0) return `${strips}P+${loose}L`;
    if (strips > 0) return `${strips}P`;
    if (loose > 0) return `${loose}L`;
    return '0';
  }
  if (loose > 0) return strips > 0 ? `${strips}P+${loose}L` : `${loose}L`;
  return String(strips);
}

/** suggestQty is whole-strip PO qty — not tablet-level Str+Tab. */
function suggestionQtyLabel(s: { suggestQty: number; unitsPerPack?: number }) {
  const pack = Number(s.unitsPerPack) || 0;
  const qty = Number(s.suggestQty) || 0;
  return pack > 1 ? `${qty} Str` : String(qty);
}

function lineItemPrice(item: LineItem) {
  return item.tradePrice ?? (item as { costPrice?: number }).costPrice ?? 0;
}

function lineItemTotal(item: LineItem) {
  const qty = Number(item.receivedQty ?? item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  const pack = Number(item.unitsPerPack) || 0;
  const price = lineItemPrice(item);
  if (item.total != null) return item.total;
  if (pack > 1 && loose > 0) return (qty + loose / pack) * price;
  return qty * price;
}

function mapPurchaseDetailLines(
  items: LineItem[],
  billDiscount: number,
  formatAmount: (n: number) => string,
  billReturnAmount = 0
) {
  const list = items || [];
  const grosses = list.map((it) => lineItemTotal(it));
  const grossSum = grosses.reduce((s, g) => s + g, 0);
  const discTotal = Math.max(0, Number(billDiscount) || 0);
  let allocated = 0;
  let subtotalSum = 0;
  let discSum = 0;
  let taxSum = 0;
  let netSum = 0;
  const rows = list.map((it, i) => {
    const gross = Math.round((grosses[i] || 0) * 100) / 100;
    const isLast = i === list.length - 1;
    let amt = 0;
    if (discTotal > 0.001 && grossSum > 0.001) {
      amt = isLast
        ? Math.round((discTotal - allocated) * 100) / 100
        : Math.round(((discTotal * gross) / grossSum) * 100) / 100;
      allocated += amt;
    }
    const pct = gross > 0.001 && amt > 0.001 ? Math.round((amt / gross) * 10000) / 100 : 0;
    const net = Math.max(0, Math.round((gross - amt) * 100) / 100);
    const tax = Math.max(0, Number(it.tax) || 0);
    subtotalSum += gross;
    discSum += amt;
    taxSum += tax;
    netSum += net;
    return {
      productName: it.productName || '—',
      quantity: lineItemQty(it),
      price: formatAmount(lineItemPrice(it)),
      subtotal: formatAmount(gross),
      discPct: pct > 0.001 ? String(pct) : '—',
      discAmt: amt > 0.001 ? formatAmount(amt) : '—',
      tax: tax > 0.001 ? formatAmount(tax) : '—',
      total: formatAmount(net),
      returnAmount: '',
    };
  });
  return {
    rows: withReportSerial(rows),
    totalsRow: {
      sn: '',
      productName: 'Total',
      quantity: '',
      price: '',
      subtotal: formatAmount(subtotalSum),
      discPct: '',
      discAmt: formatAmount(discSum),
      tax: formatAmount(taxSum),
      total: formatAmount(netSum),
      returnAmount: billReturnAmount > 0.001 ? formatAmount(billReturnAmount) : '',
    },
  };
}

function purchaseTaxKpis(
  rows: PurchaseReportRow[],
  formatAmount: (n: number) => string
): { label: string; value: string; hint?: string }[] {
  const taxSum = rows.reduce((s, r) => s + (Number(r.tax) || 0), 0);
  const taxable = rows.reduce((s, r) => {
    const sub = Number(r.subtotal) || 0;
    const disc = Number(r.discount) || 0;
    return s + Math.max(0, sub - disc);
  }, 0);
  const byRate = new Map<number, number>();
  for (const r of rows) {
    for (const it of r.items || []) {
      const tax = Number(it.tax) || 0;
      if (tax <= 0) continue;
      const rate = Number(it.taxRatePercent) || 0;
      byRate.set(rate, (byRate.get(rate) || 0) + tax);
    }
  }
  const rateHint =
    byRate.size > 1
      ? [...byRate.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([rate, amt]) => `${rate > 0 ? `${rate}%` : 'other'} ${formatAmount(amt)}`)
          .join(' · ')
      : undefined;
  if (taxSum <= 0.001) return [];
  return [
    { label: 'Taxable', value: formatAmount(taxable) },
    { label: 'Tax', value: formatAmount(taxSum), hint: rateHint },
  ];
}

export default function PurchaseReport() {
  useEnsurePOSData('suppliers');
  const { suppliers } = usePOS();
  const { formatAmount, showBatchExpiry, timezone, shopType } = useShopLocale();
  const period = useReportPeriodRange();
  const { from, to } = period;
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [tab, setTab] = useState<Tab>('purchases');
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [supplierFilter, setSupplierFilter] = useState<string[]>([]);
  const [userFilter, setUserFilter] = useState<string[]>([]);
  const [billSearch, setBillSearch] = useState('');
  const [data, setData] = useState<PurchaseReportData | null>(null);
  const [returnsData, setReturnsData] = useState<PurchaseReturnsData | null>(null);
  const [restockData, setRestockData] = useState<StockInsights | null>(null);
  const [loading, setLoading] = useState(true);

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
  const [visiblePurchaseCols, setVisiblePurchaseCols] = useState<PurchaseColKey[]>(() => [
    ...DEFAULT_PURCHASE_COLS,
  ]);
  const [visiblePurchaseLineCols, setVisiblePurchaseLineCols] = useState<PurchaseLineColKey[]>(
    () => [...DEFAULT_PURCHASE_LINE_COLS]
  );
  const [visibleRestockCols, setVisibleRestockCols] = useState<RestockColKey[]>(() => [
    ...DEFAULT_RESTOCK_COLS,
  ]);
  const [pageOrientation, setPageOrientation] = useState<PrintPageOrientation>('portrait');
  const [exportOpen, setExportOpen] = useState(false);

  const togglePurchaseCol = (key: PurchaseColKey) =>
    toggleColKey(key, PURCHASE_COL_DEFS, setVisiblePurchaseCols);
  const togglePurchaseLineCol = (key: PurchaseLineColKey) =>
    toggleColKey(key, PURCHASE_LINE_COL_DEFS, setVisiblePurchaseLineCols);
  const toggleRestockCol = (key: RestockColKey) =>
    toggleColKey(key, RESTOCK_COL_DEFS, setVisibleRestockCols);

  const activeColumnPicker = useMemo((): {
    defs: ColDef[];
    visible: string[];
    toggle: (key: string) => void;
  } | null => {
    if (tab === 'restock') {
      return {
        defs: RESTOCK_COL_DEFS.filter((c) => showBatchExpiry || c.key !== 'expiryDate'),
        visible: visibleRestockCols,
        toggle: (k) => toggleRestockCol(k as RestockColKey),
      };
    }
    if (tab === 'detail' || tab === 'invoice') {
      return {
        defs: PURCHASE_LINE_COL_DEFS,
        visible: visiblePurchaseLineCols,
        toggle: (k) => togglePurchaseLineCol(k as PurchaseLineColKey),
      };
    }
    if (tab === 'returns') {
      return {
        defs: PURCHASE_LINE_COL_DEFS.filter((c) => c.key !== 'returnAmount'),
        visible: visiblePurchaseLineCols,
        toggle: (k) => togglePurchaseLineCol(k as PurchaseLineColKey),
      };
    }
    if (tab === 'products' || tab === 'supplierSummary' || tab === 'userSummary') {
      return null;
    }
    return {
      defs: PURCHASE_COL_DEFS.filter((c) => {
        if (tab === 'userDetail' && c.key === 'createdByName') return false;
        if (tab === 'supplierDetail' && c.key === 'supplierName') return false;
        return true;
      }),
      visible: visiblePurchaseCols,
      toggle: (k) => togglePurchaseCol(k as PurchaseColKey),
    };
  }, [
    tab,
    visiblePurchaseCols,
    visiblePurchaseLineCols,
    visibleRestockCols,
    showBatchExpiry,
  ]);

  const showSupplierFilter = tab !== 'restock';
  const showUserFilter =
    tab === 'purchases' ||
    tab === 'detail' ||
    tab === 'invoice' ||
    tab === 'supplierSummary' ||
    tab === 'supplierDetail' ||
    tab === 'userSummary' ||
    tab === 'userDetail' ||
    tab === 'products';
  const showBillSearch =
    tab === 'purchases' ||
    tab === 'detail' ||
    tab === 'invoice' ||
    tab === 'supplierDetail' ||
    tab === 'userDetail' ||
    tab === 'products' ||
    tab === 'returns';

  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const params = {
        from: from || undefined,
        to: to || undefined,
        tz: timezone,
      };
      if (tab === 'restock') {
        const result = (await api.getStockInsights({ limit: 0 })) as StockInsights;
        if (requestIdRef.current === requestId) setRestockData(result);
      } else if (tab === 'returns') {
        const result = (await api.getPurchaseReturnsReport(params)) as PurchaseReturnsData;
        if (requestIdRef.current === requestId) setReturnsData(result);
      } else {
        const [result, returnsResult] = await Promise.all([
          api.getPurchaseReport(params),
          api.getPurchaseReturnsReport(params),
        ]);
        if (requestIdRef.current === requestId) {
          setData(result as PurchaseReportData);
          setReturnsData(returnsResult as PurchaseReturnsData);
        }
      }
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        toast({
          title:
            tab === 'returns'
              ? 'Failed to load purchase returns'
              : tab === 'restock'
                ? 'Failed to load restock suggestions'
                : 'Failed to load purchase report',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, [from, to, tab, timezone, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const closePreviewFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery('');
    previewRef.current?.clearFind();
    setFindInfo({ matchCount: 0, activeIndex: 0 });
  }, []);

  const switchTab = useCallback(
    (next: Tab) => {
      if (next === tab) return;
      closePreviewFind();
      setPreviewZoom(1);
      setPreviewPages({ currentPage: 1, totalPages: 1 });
      setBillSearch('');
      setTab(next);
    },
    [tab, closePreviewFind]
  );

  const purchaseRows = useMemo(() => {
    const rows = data?.rows || [];
    const suppliersSet = new Set(showSupplierFilter ? supplierFilter : []);
    const usersSet = new Set(showUserFilter ? userFilter : []);
    const q = showBillSearch && tab !== 'returns' ? billSearch.trim().toLowerCase() : '';
    return rows.filter((r) => {
      if (suppliersSet.size && !suppliersSet.has(namedOrFallback(r.supplierName, 'No supplier'))) {
        return false;
      }
      if (usersSet.size && !usersSet.has(namedOrFallback(r.createdByName, 'No user'))) return false;
      if (!q) return true;
      return (
        r.purchaseNumber.toLowerCase().includes(q) ||
        (r.supplierName || '').toLowerCase().includes(q) ||
        (r.createdByName || '').toLowerCase().includes(q)
      );
    });
  }, [
    data,
    billSearch,
    supplierFilter,
    userFilter,
    showSupplierFilter,
    showUserFilter,
    showBillSearch,
    tab,
  ]);

  const returnRows = useMemo(() => {
    const rows = returnsData?.rows || [];
    const suppliersSet = new Set(showSupplierFilter ? supplierFilter : []);
    const q = showBillSearch ? billSearch.trim().toLowerCase() : '';
    return rows.filter((r) => {
      if (suppliersSet.size && !suppliersSet.has(namedOrFallback(r.supplierName, 'No supplier'))) {
        return false;
      }
      if (!q) return true;
      return (
        r.returnNumber.toLowerCase().includes(q) ||
        (r.purchaseNumber || '').toLowerCase().includes(q) ||
        (r.supplierName || '').toLowerCase().includes(q)
      );
    });
  }, [returnsData, billSearch, supplierFilter, showSupplierFilter, showBillSearch]);

  const supplierOptions = useMemo(
    () =>
      uniqueSorted([
        ...suppliers.map((s) => s.name),
        ...(data?.rows || []).map((r) => namedOrFallback(r.supplierName, 'No supplier')),
        ...(returnsData?.rows || []).map((r) => namedOrFallback(r.supplierName, 'No supplier')),
      ]),
    [suppliers, data, returnsData]
  );
  const userOptions = useMemo(
    () =>
      uniqueSorted((data?.rows || []).map((r) => namedOrFallback(r.createdByName, 'No user'))),
    [data]
  );

  const periodLabelCompact = formatReportPeriod(from, to);
  const reportBase = useMemo(
    () => ({
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      shopAddress: settings?.address || null,
      shopPhone: settings?.phone || null,
      shopEmail: settings?.email || null,
      logoUrl,
      edition: shopType,
      period: periodLabelCompact,
      printedAt: formatReportDateTime(new Date()),
      orientation: pageOrientation,
    }),
    [
      settings?.companyName,
      settings?.address,
      settings?.phone,
      settings?.email,
      shopType,
      logoUrl,
      periodLabelCompact,
      pageOrientation,
    ]
  );

  const reportPayload = useMemo((): JsreportTablePayload | null => {
    if (tab === 'restock') {
      if (!restockData) return null;
      const shown = restockData.purchaseSuggestions.length;
      if (!shown) return null;
      const total = restockData.purchaseSuggestionsTotal ?? shown;
      const capped = total > shown;
      const show = new Set(visibleRestockCols);
      const colMeta: { key: RestockColKey; label: string; align?: 'left' | 'right'; hug?: boolean }[] = [
        { key: 'name', label: 'Item' },
        { key: 'sku', label: 'SKU', hug: true },
        { key: 'stock', label: 'Stock', align: 'right', hug: true },
        { key: 'reorderLevel', label: 'Reorder', align: 'right', hug: true },
        { key: 'reason', label: 'Reason', hug: true },
        ...(showBatchExpiry ? [{ key: 'expiryDate' as const, label: 'Expiry', hug: true }] : []),
        { key: 'suggestQty', label: 'Suggest', align: 'right', hug: true },
      ];
      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Purchase Restock Suggestions',
        subtitle: capped
          ? `Showing ${shown} of ${total} item(s) · low / out / expiring`
          : `${shown} item(s) · low / out / expiring`,
        tableTitle: 'Restock suggestions',
        kpis: [{ label: 'Items listed', value: String(shown) }],
        columns: pickReportColumns(colMeta, show),
        rows: withReportSerial(
          restockData.purchaseSuggestions.map((s) => ({
            name: s.name,
            sku: s.sku || '—',
            stock: suggestionStockLabel(s),
            reorderLevel: s.reorderLevel,
            suggestQty: suggestionQtyLabel(s),
            reason: purchaseSuggestionLabel(s),
            expiryDate: s.expiryDate ? formatReportDate(s.expiryDate) : '—',
          }))
        ),
      });
    }

    const filters = reportAppliedFiltersLine([
      { label: 'Supplier', on: showSupplierFilter ? supplierFilter : [] },
      { label: 'User', on: showUserFilter ? userFilter : [] },
      { label: 'Search', on: showBillSearch ? billSearch : '' },
    ]);

    if (tab !== 'returns') {
      if (!data) return null;
      const rows = purchaseRows;
      const periodReturnRows = returnsData?.rows || [];
      if (!rows.length && !(tab === 'purchases' && periodReturnRows.length)) return null;
      const returnAmountByBill = new Map<string, number>();
      for (const r of periodReturnRows) {
        const key = (r.purchaseNumber || '').trim().toLowerCase();
        if (!key) continue;
        returnAmountByBill.set(key, (returnAmountByBill.get(key) || 0) + (Number(r.total) || 0));
      }
      const billReturnAmount = (bill: PurchaseReportRow) =>
        returnAmountByBill.get((bill.purchaseNumber || '').trim().toLowerCase()) || 0;
      const show = new Set(visiblePurchaseCols);
      const colMeta: { key: PurchaseColKey; label: string; align?: 'left' | 'right'; hug?: boolean }[] = [
        { key: 'purchaseNumber', label: 'Bill #', hug: true },
        { key: 'supplierName', label: 'Supplier' },
        { key: 'createdByName', label: 'User', hug: tab !== 'supplierDetail' },
        { key: 'payMethod', label: 'Payment', hug: true },
        { key: 'itemCount', label: 'Lines', align: 'right', hug: true },
        { key: 'subtotal', label: 'Subtotal', align: 'right', hug: true },
        { key: 'discount', label: 'Discount', align: 'right', hug: true },
        { key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true },
        { key: 'returnAmount', label: 'Returns', align: 'right', hug: true },
        { ...reportDateColMeta(), hug: true },
        { ...reportDateTimeColMeta(), hug: true },
        { key: 'total', label: 'Total', align: 'right', hug: true },
      ];
      const billCols = pickReportColumns(colMeta, show, (c) => {
        if (tab === 'userDetail' && c.key === 'createdByName') return false;
        if (tab === 'supplierDetail' && c.key === 'supplierName') return false;
        return true;
      });
      const mapBill = (r: PurchaseReportRow) => ({
        purchaseNumber: r.purchaseNumber,
        supplierName: r.supplierName,
        createdByName: r.createdByName?.trim() || 'No user',
        payMethod: paymentMethodLabel(r.payMethod),
        itemCount: r.itemCount,
        subtotal: formatAmount(r.subtotal ?? 0),
        discount: formatAmount(r.discount ?? 0),
        tax: formatAmount(r.tax ?? 0),
        returnAmount: formatAmount(billReturnAmount(r)),
        total: formatAmount(r.total),
        ...reportTimestampCells(r.createdAt),
      });
      const billTotals = (list: PurchaseReportRow[]) => {
        const linesSum = list.reduce((s, r) => s + (Number(r.itemCount) || 0), 0);
        const subtotalSum = list.reduce((s, r) => s + (Number(r.subtotal) || 0), 0);
        const discountSum = list.reduce((s, r) => s + (Number(r.discount) || 0), 0);
        const taxSum = list.reduce((s, r) => s + (Number(r.tax) || 0), 0);
        const totalSum = list.reduce((s, r) => s + (Number(r.total) || 0), 0);
        const returnSum = list.reduce((s, r) => s + billReturnAmount(r), 0);
        return {
          sn: '',
          purchaseNumber: 'Total',
          supplierName: '',
          createdByName: '',
          payMethod: '',
          itemCount: linesSum,
          subtotal: formatAmount(subtotalSum),
          discount: formatAmount(discountSum),
          tax: formatAmount(taxSum),
          returnAmount: formatAmount(returnSum),
          total: formatAmount(totalSum),
          date: '',
          dateTime: '',
        };
      };
      const taxKpis = purchaseTaxKpis(rows, formatAmount);
      const listedTotal = rows.reduce((s, r) => s + (Number(r.total) || 0), 0);
      const listedReturnTotal = rows.reduce((s, r) => s + billReturnAmount(r), 0);
      const returnsKpi =
        listedReturnTotal > 0.001
          ? [{ label: 'Returns', value: formatAmount(listedReturnTotal) }]
          : [];

      const lineColMeta: { key: PurchaseLineColKey; label: string; align?: 'left' | 'right'; hug?: boolean }[] = [
        { key: 'productName', label: 'Item' },
        { key: 'quantity', label: 'Qty', align: 'right', hug: true },
        { key: 'price', label: 'Rate', align: 'right', hug: true },
        { key: 'subtotal', label: 'Subtotal', align: 'right', hug: true },
        { key: 'discPct', label: 'Disc%', align: 'right', hug: true },
        { key: 'discAmt', label: 'DiscAmnt', align: 'right', hug: true },
        { key: 'tax', label: 'Tax', align: 'right', hug: true },
        { key: 'total', label: 'Total', align: 'right', hug: true },
        { key: 'returnAmount', label: 'Returns', align: 'right', hug: true },
      ];
      const purchaseItemSections = (list: PurchaseReportRow[]) => {
        const lineCols = pickReportColumns(lineColMeta, new Set(visiblePurchaseLineCols));
        return list.map((r) => {
          const ret = billReturnAmount(r);
          const lines = mapPurchaseDetailLines(
            r.items || [],
            Number(r.discount) || 0,
            formatAmount,
            ret
          );
          return {
            ...reportSectionHeading(r.purchaseNumber, [
              r.supplierName || '—',
              r.payMethod ? paymentMethodLabel(r.payMethod) : null,
              ret > 0.001 ? `Returns ${formatAmount(ret)}` : null,
              formatReportDateTime(r.createdAt),
            ]),
            columns: lineCols,
            rows: lines.rows,
            totalsRow: lines.totalsRow,
          };
        });
      };

      if (tab === 'detail') {
        if (!rows.some((r) => (r.items || []).length)) return null;
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Purchase Detail Report',
          filters,
          kpis: [
            { label: 'Bills', value: String(rows.length) },
            { label: 'Listed total', value: formatAmount(listedTotal) },
            ...taxKpis,
            ...returnsKpi,
          ],
          columns: [],
          rows: [],
          sections: purchaseItemSections(rows),
        });
      }

      if (tab === 'invoice') {
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Invoice Wise Report',
          filters,
          kpis: [
            { label: 'Bills', value: String(rows.length) },
            { label: 'Total', value: formatAmount(listedTotal) },
            ...taxKpis,
            ...returnsKpi,
          ],
          columns: [],
          rows: [],
          sections: purchaseItemSections(rows),
        });
      }

      if (tab === 'supplierSummary') {
        const map = new Map<string, { count: number; total: number; returnAmount: number }>();
        for (const r of rows) {
          const key = namedOrFallback(r.supplierName, 'No supplier');
          const prev = map.get(key) || { count: 0, total: 0, returnAmount: 0 };
          prev.count += 1;
          prev.total += Number(r.total) || 0;
          prev.returnAmount += billReturnAmount(r);
          map.set(key, prev);
        }
        const list = Array.from(map.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([supplierName, v]) => ({
            supplierName,
            count: v.count,
            returnAmount: v.returnAmount,
            total: v.total,
          }));
        if (!list.length) return null;
        const countSum = list.reduce((s, x) => s + (Number(x.count) || 0), 0);
        const totalSum = list.reduce((s, x) => s + (Number(x.total) || 0), 0);
        const returnSum = list.reduce((s, x) => s + (Number(x.returnAmount) || 0), 0);
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Supplier Wise Summary Report',
          filters,
          kpis: [
            { label: 'Suppliers', value: String(list.length) },
            { label: 'Bills', value: String(countSum) },
            ...returnsKpi,
            { label: 'Total', value: formatAmount(totalSum) },
          ],
          columns: [
            reportSnColMeta(),
            { key: 'supplierName', label: 'Supplier' },
            { key: 'count', label: 'Bills', align: 'right', hug: true },
            { key: 'returnAmount', label: 'Returns', align: 'right', hug: true },
            { key: 'total', label: 'Total', align: 'right', hug: true },
          ],
          rows: withReportSerial(
            list.map((s) => ({
              supplierName: s.supplierName,
              count: s.count,
              returnAmount: formatAmount(s.returnAmount),
              total: formatAmount(s.total),
            }))
          ),
          totalsRow: {
            sn: '',
            supplierName: 'Total',
            count: countSum,
            returnAmount: formatAmount(returnSum),
            total: formatAmount(totalSum),
          },
        });
      }

      if (tab === 'supplierDetail') {
        const map = new Map<string, PurchaseReportRow[]>();
        for (const r of rows) {
          const key = (r.supplierName || '').trim() || 'No supplier';
          const list = map.get(key);
          if (list) list.push(r);
          else map.set(key, [r]);
        }
        const grouped = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Supplier Wise Detail Report',
          filters,
          kpis: [
            { label: 'Bills listed', value: String(rows.length) },
            { label: 'Listed total', value: formatAmount(listedTotal) },
            ...taxKpis,
            ...returnsKpi,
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

      if (tab === 'userSummary') {
        const map = new Map<string, { bills: number; total: number; returnAmount: number }>();
        for (const r of rows) {
          const key = (r.createdByName || '').trim() || 'No user';
          const prev = map.get(key) || { bills: 0, total: 0, returnAmount: 0 };
          prev.bills += 1;
          prev.total += Number(r.total) || 0;
          prev.returnAmount += billReturnAmount(r);
          map.set(key, prev);
        }
        const list = Array.from(map.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([user, v]) => ({
            user,
            bills: v.bills,
            returnAmount: formatAmount(v.returnAmount),
            total: formatAmount(v.total),
            _total: v.total,
            _bills: v.bills,
            _returnAmount: v.returnAmount,
          }));
        if (!list.length) return null;
        const billsSum = list.reduce((s, x) => s + x._bills, 0);
        const totalSum = list.reduce((s, x) => s + x._total, 0);
        const returnSum = list.reduce((s, x) => s + x._returnAmount, 0);
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'User Wise Summary Report',
          filters,
          kpis: [
            { label: 'Users', value: String(list.length) },
            { label: 'Bills', value: String(billsSum) },
            ...returnsKpi,
            { label: 'Total', value: formatAmount(totalSum) },
          ],
          columns: [
            reportSnColMeta(),
            { key: 'user', label: 'User', hug: false },
            { key: 'bills', label: 'Bills', align: 'right', hug: true },
            { key: 'returnAmount', label: 'Returns', align: 'right', hug: true },
            { key: 'total', label: 'Total', align: 'right', hug: true },
          ],
          rows: withReportSerial(list.map(({ _total, _bills, _returnAmount, ...row }) => row)),
          totalsRow: {
            sn: '',
            user: 'Total',
            bills: billsSum,
            returnAmount: formatAmount(returnSum),
            total: formatAmount(totalSum),
          },
        });
      }

      if (tab === 'userDetail') {
        const map = new Map<string, PurchaseReportRow[]>();
        for (const r of rows) {
          const key = (r.createdByName || '').trim() || 'No user';
          const list = map.get(key);
          if (list) list.push(r);
          else map.set(key, [r]);
        }
        const grouped = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'User Wise Detail Report',
          filters,
          kpis: [
            { label: 'Bills listed', value: String(rows.length) },
            { label: 'Listed total', value: formatAmount(listedTotal) },
            ...taxKpis,
            ...returnsKpi,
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

      if (tab === 'products') {
        const map = new Map<string, { qty: number; total: number }>();
        for (const r of rows) {
          for (const it of r.items || []) {
            const key = (it.productName || '').trim() || 'Unknown';
            const prev = map.get(key) || { qty: 0, total: 0 };
            prev.qty += Number(it.receivedQty ?? it.quantity) || 0;
            prev.total += lineItemTotal(it);
            map.set(key, prev);
          }
        }
        const productRows = Array.from(map.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([name, v]) => ({
            productName: name,
            quantity: String(Math.round(v.qty * 1000) / 1000),
            total: formatAmount(v.total),
            _total: v.total,
          }));
        if (!productRows.length) return null;
        const totalSum = productRows.reduce((s, r) => s + r._total, 0);
        return simpleA4ToJsreport({
          ...reportBase,
          title: 'Product Wise Report',
          filters,
          kpis: [
            { label: 'Items', value: String(productRows.length) },
            { label: 'Total', value: formatAmount(totalSum) },
          ],
          columns: [
            reportSnColMeta(),
            { key: 'productName', label: 'Item' },
            { key: 'quantity', label: 'Qty', align: 'right', hug: true },
            { key: 'total', label: 'Total', align: 'right', hug: true },
          ],
          rows: withReportSerial(productRows.map(({ _total, ...row }) => row)),
          totalsRow: {
            sn: '',
            productName: 'Total',
            quantity: '',
            total: formatAmount(totalSum),
          },
        });
      }

      const listedBillKeys = new Set(
        rows.map((r) => (r.purchaseNumber || '').trim().toLowerCase()).filter(Boolean)
      );
      const orphanReturns = periodReturnRows.filter((r) => {
        const key = (r.purchaseNumber || '').trim().toLowerCase();
        return !key || !listedBillKeys.has(key);
      });
      const summaryReturnTotal =
        listedReturnTotal + orphanReturns.reduce((s, r) => s + (Number(r.total) || 0), 0);

      return simpleA4ToJsreport({
        ...reportBase,
        title: 'Purchase Summary Report',
        filters,
        kpis: [
          { label: 'Bills listed', value: String(rows.length) },
          { label: 'Listed total', value: formatAmount(listedTotal) },
          ...taxKpis,
          {
            label: 'Returns',
            value: formatAmount(returnsData?.totals.total ?? summaryReturnTotal),
            hint: returnsData?.totals.count ? `${returnsData.totals.count} return(s)` : undefined,
          },
          {
            label: 'Period total',
            value: formatAmount(data.totals.total),
            hint: `${data.totals.count} bill(s)`,
          },
        ],
        columns: billCols,
        rows: withReportSerial([
          ...rows.map(mapBill),
          ...orphanReturns.map((r) => ({
            purchaseNumber: r.purchaseNumber || r.returnNumber,
            supplierName: r.supplierName || '—',
            createdByName: '—',
            payMethod: 'Return',
            itemCount: r.itemCount,
            subtotal: '',
            discount: '',
            tax: '',
            returnAmount: formatAmount(r.total),
            total: '',
            ...reportTimestampCells(r.createdAt),
          })),
        ]),
        totalsRow: {
          ...billTotals(rows),
          returnAmount: formatAmount(summaryReturnTotal),
        },
      });
    }

    if (!returnsData) return null;
    const rows = returnRows;
    if (!rows.length) return null;
    const totalSum = rows.reduce((s, r) => s + (Number(r.total) || 0), 0);
    const lineCols = pickReportColumns(
      [
        { key: 'productName' as const, label: 'Item' },
        { key: 'quantity' as const, label: 'Qty', align: 'right' as const, hug: true },
        { key: 'price' as const, label: 'Rate', align: 'right' as const, hug: true },
        { key: 'subtotal' as const, label: 'Subtotal', align: 'right' as const, hug: true },
        { key: 'discPct' as const, label: 'Disc%', align: 'right' as const, hug: true },
        { key: 'discAmt' as const, label: 'DiscAmnt', align: 'right' as const, hug: true },
        { key: 'tax' as const, label: 'Tax', align: 'right' as const, hug: true },
        { key: 'total' as const, label: 'Total', align: 'right' as const, hug: true },
      ],
      new Set(visiblePurchaseLineCols)
    );
    return simpleA4ToJsreport({
      ...reportBase,
      title: 'Purchase Returns Report',
      filters,
      kpis: [
        { label: 'Returns listed', value: String(rows.length) },
        { label: 'Listed total', value: formatAmount(totalSum) },
        {
          label: 'Period total',
          value: formatAmount(returnsData.totals.total),
          hint: `${returnsData.totals.count} return(s)`,
        },
      ],
      columns: [],
      rows: [],
      sections: rows.map((r) => {
        const lines = mapPurchaseDetailLines(r.items || [], Number(r.discount) || 0, formatAmount);
        return {
          ...reportSectionHeading(r.returnNumber, [
            r.purchaseNumber ? `Bill ${r.purchaseNumber}` : null,
            r.supplierName || '—',
            formatReportDateTime(r.createdAt),
          ]),
          columns: lineCols,
          rows: lines.rows,
          totalsRow: lines.totalsRow,
        };
      }),
    });
  }, [
    tab,
    restockData,
    data,
    returnsData,
    formatAmount,
    reportBase,
    showBatchExpiry,
    billSearch,
    purchaseRows,
    returnRows,
    visiblePurchaseCols,
    visiblePurchaseLineCols,
    visibleRestockCols,
    supplierFilter,
    userFilter,
    showSupplierFilter,
    showUserFilter,
    showBillSearch,
  ]);

  const { html: reportHtml, loading: reportRenderLoading } = useJsreportHtml(
    reportPayload,
    pageOrientation
  );

  const printReport = useCallback(() => {
    if (!reportHtml) return;
    const fallback = `${PURCHASE_REPORTS.find((r) => r.id === tab)?.label || 'Purchase'} Report`;
    const ok = openPrintDocument(htmlFromPreview(previewRef.current, reportHtml), titleFromPrintHtml(reportHtml, fallback));
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [reportHtml, tab, toast]);

  const exportSummaryCsv = useCallback(() => {
    const returnByBill = new Map<string, number>();
    for (const ret of returnsData?.rows || []) {
      const key = (ret.purchaseNumber || '').trim().toLowerCase();
      if (!key) continue;
      returnByBill.set(key, (returnByBill.get(key) || 0) + (Number(ret.total) || 0));
    }
    const retAmt = (r: PurchaseReportRow) =>
      returnByBill.get((r.purchaseNumber || '').trim().toLowerCase()) || 0;

    if (tab === 'restock' && restockData) {
      const n = downloadCsv(
        `restock-suggestions-${todayCsvStamp()}.csv`,
        [
          { key: 'name', label: 'Item' },
          { key: 'sku', label: 'SKU' },
          { key: 'stock', label: 'Stock' },
          { key: 'reorderLevel', label: 'Reorder' },
          { key: 'suggestQty', label: 'Suggest Qty' },
          { key: 'reason', label: 'Reason' },
          ...(showBatchExpiry ? [{ key: 'expiryDate', label: 'Nearest Expiry' }] : []),
        ],
        restockData.purchaseSuggestions.map((s) => ({
          name: s.name,
          sku: s.sku || '',
          stock: suggestionStockLabel(s),
          reorderLevel: s.reorderLevel,
          suggestQty: suggestionQtyLabel(s),
          reason: purchaseSuggestionLabel(s),
          expiryDate: s.expiryDate ? formatFullDate(s.expiryDate) : '',
        }))
      );
      toast({ title: 'CSV exported', description: `${n} suggestion(s)` });
      return;
    }
    if (tab === 'returns' && returnsData) {
      const n = downloadCsv(
        `purchase-returns-${from}_to_${to}.csv`,
        [
          { key: 'returnNumber', label: 'Return #' },
          { key: 'date', label: 'Date' },
          { key: 'supplier', label: 'Supplier' },
          { key: 'items', label: 'Lines' },
          { key: 'total', label: 'Total' },
        ],
        returnRows.map((r) => ({
          returnNumber: r.returnNumber,
          date: r.createdAt ? formatFullDate(r.createdAt) : '',
          supplier: r.supplierName || '',
          items: r.items?.length ?? 0,
          total: r.total,
        }))
      );
      toast({ title: 'CSV exported', description: `${n} return(s)` });
      return;
    }
    if (tab === 'supplierSummary') {
      const map = new Map<string, { count: number; total: number; returnAmount: number }>();
      for (const r of purchaseRows) {
        const key = namedOrFallback(r.supplierName, 'No supplier');
        const prev = map.get(key) || { count: 0, total: 0, returnAmount: 0 };
        prev.count += 1;
        prev.total += Number(r.total) || 0;
        prev.returnAmount += retAmt(r);
        map.set(key, prev);
      }
      const n = downloadCsv(
        `purchase-supplier-summary-${from}_to_${to}.csv`,
        [
          { key: 'sn', label: 'S.#' },
          { key: 'supplier', label: 'Supplier' },
          { key: 'count', label: 'Bills' },
          { key: 'returnAmount', label: 'Returns' },
          { key: 'total', label: 'Total' },
        ],
        Array.from(map.entries()).map(([supplier, v], i) => ({ sn: i + 1, supplier, ...v }))
      );
      toast({ title: 'CSV exported', description: `${n} row(s)` });
      return;
    }
    if (tab === 'userSummary') {
      const map = new Map<string, { bills: number; total: number; returnAmount: number }>();
      for (const r of purchaseRows) {
        const key = (r.createdByName || '').trim() || 'No user';
        const prev = map.get(key) || { bills: 0, total: 0, returnAmount: 0 };
        prev.bills += 1;
        prev.total += Number(r.total) || 0;
        prev.returnAmount += retAmt(r);
        map.set(key, prev);
      }
      const n = downloadCsv(
        `purchase-user-summary-${from}_to_${to}.csv`,
        [
          { key: 'sn', label: 'S.#' },
          { key: 'user', label: 'User' },
          { key: 'bills', label: 'Bills' },
          { key: 'returnAmount', label: 'Returns' },
          { key: 'total', label: 'Total' },
        ],
        Array.from(map.entries()).map(([user, v], i) => ({ sn: i + 1, user, ...v }))
      );
      toast({ title: 'CSV exported', description: `${n} row(s)` });
      return;
    }
    if (tab === 'products') {
      const map = new Map<string, { qty: number; total: number }>();
      for (const r of purchaseRows) {
        for (const it of r.items || []) {
          const key = (it.productName || '').trim() || 'Unknown';
          const prev = map.get(key) || { qty: 0, total: 0 };
          prev.qty += Number(it.receivedQty ?? it.quantity) || 0;
          prev.total += lineItemTotal(it);
          map.set(key, prev);
        }
      }
      const n = downloadCsv(
        `purchase-products-${from}_to_${to}.csv`,
        [
          { key: 'sn', label: 'S.#' },
          { key: 'productName', label: 'Item' },
          { key: 'qty', label: 'Qty' },
          { key: 'total', label: 'Total' },
        ],
        Array.from(map.entries()).map(([productName, v], i) => ({
          sn: i + 1,
          productName,
          qty: Math.round(v.qty * 1000) / 1000,
          total: v.total,
        }))
      );
      toast({ title: 'CSV exported', description: `${n} item(s)` });
      return;
    }
    if (!purchaseRows.length && tab !== 'purchases') return;
    const n = downloadCsv(
      `purchases-${tab}-${from}_to_${to}.csv`,
      [
        { key: 'purchaseNumber', label: 'Purchase #' },
        { key: 'date', label: 'Date' },
        { key: 'supplier', label: 'Supplier' },
        { key: 'user', label: 'User' },
        { key: 'items', label: 'Lines' },
        { key: 'tax', label: 'Tax' },
        { key: 'total', label: 'Total' },
        { key: 'returnAmount', label: 'Returns' },
      ],
      purchaseRows.map((r) => ({
        purchaseNumber: r.purchaseNumber,
        date: r.createdAt ? formatFullDate(r.createdAt) : '',
        supplier: r.supplierName || '',
        user: r.createdByName || '',
        items: r.items?.length ?? 0,
        tax: r.tax ?? 0,
        total: r.total,
        returnAmount: retAmt(r),
      }))
    );
    toast({ title: 'CSV exported', description: `${n} purchase(s)` });
  }, [
    tab,
    restockData,
    purchaseRows,
    returnRows,
    returnsData,
    from,
    to,
    showBatchExpiry,
    toast,
  ]);

  const exportLineDetailCsv = useCallback(() => {
    const isReturns = tab === 'returns';
    const rows = isReturns ? returnRows : purchaseRows;
    if (!rows?.length || tab === 'restock') return;
    const flat: Record<string, string | number>[] = [];
    for (const bill of rows) {
      const billNo = isReturns
        ? (bill as PurchaseReturnRow).returnNumber
        : (bill as PurchaseReportRow).purchaseNumber;
      for (const item of bill.items || []) {
        flat.push({
          billNo,
          date: bill.createdAt ? formatFullDate(bill.createdAt) : '',
          supplier: bill.supplierName || '',
          item: item.productName || '',
          ...(showBatchExpiry
            ? {
                batch: item.batchNo || '',
                expiry: item.expiryDate ? formatFullDate(item.expiryDate) : '',
              }
            : {}),
          qty: lineItemQty(item),
          price: lineItemPrice(item),
          total: lineItemTotal(item),
        });
      }
    }
    const cols = [
      { key: 'billNo', label: isReturns ? 'Return #' : 'Purchase #' },
      { key: 'date', label: 'Date' },
      { key: 'supplier', label: 'Supplier' },
      { key: 'item', label: 'Item' },
      ...(showBatchExpiry
        ? [
            { key: 'batch', label: 'Batch' },
            { key: 'expiry', label: 'Expiry' },
          ]
        : []),
      { key: 'qty', label: 'Qty' },
      { key: 'price', label: 'Price' },
      { key: 'total', label: 'Total' },
    ];
    const n = downloadCsv(`${tab}-lines-${from}_to_${to}.csv`, cols, flat);
    toast({ title: 'Line detail CSV exported', description: `${n} row(s)` });
  }, [tab, purchaseRows, returnRows, showBatchExpiry, from, to, toast]);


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
    tab === 'restock'
      ? 'No restock suggestions — stock levels look OK'
      : tab === 'returns'
        ? 'No purchase returns in range'
        : 'No purchases in range';

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar title="Purchase Report" icon={ClipboardList} className="pb-1.5" />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[300px_1fr]">
          <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
            <ReportStudioAsideHeader />
            <ReportStudioAsideScroll>
              <ReportStudioFilterSection>
                  <ReportFilterField label="Report">
                    <Select value={tab} onValueChange={(v) => switchTab(v as Tab)}>
                      <SelectTrigger className={reportFilterInputClass}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className={reportFilterSelectContentClass}>
                        {PURCHASE_REPORTS.map((r) => (
                          <SelectItem key={r.id} value={r.id}>
                            {r.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </ReportFilterField>
                  {tab === 'restock' ? (
                    <p className="text-xs font-normal leading-snug text-muted-foreground">
                      Low / out / expiring items with suggested purchase quantities (whole strips where
                      pack size applies).
                    </p>
                  ) : (
                    <>
                  <ReportPeriodSelect
                    idPrefix="purchase"
                    preset={period.preset}
                    onPresetChange={period.setPreset}
                    customStart={period.customStart}
                    customEnd={period.customEnd}
                    onCustomStartChange={period.setCustomStart}
                    onCustomEndChange={period.setCustomEnd}
                  />
                  {showSupplierFilter && (
                    <ReportMultiFilter
                      label="Supplier"
                      options={supplierOptions}
                      selected={supplierFilter}
                      onChange={setSupplierFilter}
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
                  {showBillSearch && (
                  <ReportFilterField label="Search" htmlFor="purchaseBillSearch">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="purchaseBillSearch"
                        value={billSearch}
                        onChange={(e) => setBillSearch(e.target.value)}
                        placeholder={
                          tab === 'returns'
                            ? 'Return # or supplier…'
                            : 'Bill # or supplier…'
                        }
                        className={reportFilterSearchInputClass}
                      />
                    </div>
                  </ReportFilterField>
                  )}
                    </>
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
                </ReportStudioFilterSection>
            </ReportStudioAsideScroll>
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
                  <PopoverContent align="end" className="w-48 p-1">
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                      disabled={
                        tab === 'restock'
                          ? !restockData?.purchaseSuggestions.length
                          : tab === 'returns'
                            ? !returnRows.length
                            : !purchaseRows.length
                      }
                      onClick={() => {
                        exportSummaryCsv();
                        setExportOpen(false);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {tab === 'restock' ? 'Suggestions CSV' : 'Summary CSV'}
                    </button>
                    {(tab === 'purchases' ||
                      tab === 'detail' ||
                      tab === 'invoice' ||
                      tab === 'supplierDetail' ||
                      tab === 'userDetail' ||
                      tab === 'returns') && (
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                        disabled={tab === 'returns' ? !returnRows.length : !purchaseRows.length}
                        onClick={() => {
                          exportLineDetailCsv();
                          setExportOpen(false);
                        }}
                      >
                        <Download className="h-3.5 w-3.5" />
                        Line detail CSV
                      </button>
                    )}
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
                  disabled={loading}
                  onClick={() => void load()}
                  title="Refresh"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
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
              {loading || reportRenderLoading ? (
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
