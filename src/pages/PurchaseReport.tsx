import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AppSelect } from '@/components/AppSelect';
import {
  Loader2,
  RefreshCw,
  ClipboardList,
  Download,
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
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import type { StockInsights } from '@/lib/stockInsights';
import { purchaseSuggestionLabel } from '@/lib/stockInsights';
import { formatLooseStockDisplay } from '@/lib/looseStock';
import { getEditionShopFallback } from '@/lib/branding';

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;
type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number] | 'fit';

type PurchaseColKey =
  | 'purchaseNumber'
  | 'supplierName'
  | 'itemCount'
  | 'subtotal'
  | 'discount'
  | 'total'
  | 'createdAt'
  | 'time';
const PURCHASE_COL_DEFS: { key: PurchaseColKey; label: string; locked?: boolean }[] = [
  { key: 'purchaseNumber', label: 'Bill #', locked: true },
  { key: 'supplierName', label: 'Supplier' },
  { key: 'itemCount', label: 'Lines' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'discount', label: 'Discount' },
  { key: 'total', label: 'Total', locked: true },
  { key: 'createdAt', label: 'Date' },
  { key: 'time', label: 'Time' },
];
const DEFAULT_PURCHASE_COLS: PurchaseColKey[] = [
  'purchaseNumber',
  'supplierName',
  'itemCount',
  'discount',
  'total',
  'createdAt',
];

type ReturnColKey =
  | 'returnNumber'
  | 'purchaseNumber'
  | 'supplierName'
  | 'itemCount'
  | 'total'
  | 'notes'
  | 'createdAt'
  | 'time';
const RETURN_COL_DEFS: { key: ReturnColKey; label: string; locked?: boolean }[] = [
  { key: 'returnNumber', label: 'Return #', locked: true },
  { key: 'purchaseNumber', label: 'Bill #' },
  { key: 'supplierName', label: 'Supplier' },
  { key: 'itemCount', label: 'Lines' },
  { key: 'total', label: 'Total', locked: true },
  { key: 'notes', label: 'Notes' },
  { key: 'createdAt', label: 'Date' },
  { key: 'time', label: 'Time' },
];
const DEFAULT_RETURN_COLS: ReturnColKey[] = [
  'returnNumber',
  'purchaseNumber',
  'supplierName',
  'itemCount',
  'total',
  'createdAt',
  'time',
];

type RestockColKey =
  | 'name'
  | 'sku'
  | 'stock'
  | 'reorderLevel'
  | 'suggestQty'
  | 'reason'
  | 'expiryDate';
const RESTOCK_COL_DEFS: { key: RestockColKey; label: string; locked?: boolean }[] = [
  { key: 'name', label: 'Item', locked: true },
  { key: 'sku', label: 'SKU' },
  { key: 'stock', label: 'Stock' },
  { key: 'reorderLevel', label: 'Reorder' },
  { key: 'suggestQty', label: 'Suggest' },
  { key: 'reason', label: 'Reason' },
  { key: 'expiryDate', label: 'Expiry' },
];
const DEFAULT_RESTOCK_COLS: RestockColKey[] = [
  'name',
  'sku',
  'stock',
  'reorderLevel',
  'suggestQty',
  'reason',
  'expiryDate',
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
  total: number;
  createdAt: string;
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

type Tab = 'purchases' | 'returns' | 'restock';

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
  const pack = Number(s.unitsPerPack) || 0;
  const loose = Number(s.looseQty) || 0;
  if (pack > 1) return formatLooseStockDisplay(Number(s.stock) || 0, loose, pack, 'Pcs');
  if (loose > 0) {
    const strips = Number(s.stock) || 0;
    return strips > 0 ? `${strips} Pack + ${loose} Loose` : `${loose} Loose`;
  }
  return String(Number(s.stock) || 0);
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

export default function PurchaseReport() {
  useEnsurePOSData('suppliers');
  const { suppliers } = usePOS();
  const { formatMoney, formatAmount, showBatchExpiry, todayKey, monthStartKey, timezone, shopType } =
    useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [tab, setTab] = useState<Tab>('purchases');
  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => todayKey());
  const [supplierId, setSupplierId] = useState('');
  const [billSearch, setBillSearch] = useState('');
  const [data, setData] = useState<PurchaseReportData | null>(null);
  const [returnsData, setReturnsData] = useState<PurchaseReturnsData | null>(null);
  const [restockData, setRestockData] = useState<StockInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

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
  const [visiblePurchaseCols, setVisiblePurchaseCols] = useState<PurchaseColKey[]>(() => [
    ...DEFAULT_PURCHASE_COLS,
  ]);
  const [visibleReturnCols, setVisibleReturnCols] = useState<ReturnColKey[]>(() => [
    ...DEFAULT_RETURN_COLS,
  ]);
  const [visibleRestockCols, setVisibleRestockCols] = useState<RestockColKey[]>(() => [
    ...DEFAULT_RESTOCK_COLS,
  ]);
  const [pageOrientation, setPageOrientation] = useState<PrintPageOrientation>('portrait');
  const [exportOpen, setExportOpen] = useState(false);

  const togglePurchaseCol = (key: PurchaseColKey) =>
    toggleColKey(key, PURCHASE_COL_DEFS, setVisiblePurchaseCols);
  const toggleReturnCol = (key: ReturnColKey) =>
    toggleColKey(key, RETURN_COL_DEFS, setVisibleReturnCols);
  const toggleRestockCol = (key: RestockColKey) =>
    toggleColKey(key, RESTOCK_COL_DEFS, setVisibleRestockCols);

  const activeColumnPicker = useMemo((): {
    defs: ColDef[];
    visible: string[];
    toggle: (key: string) => void;
  } => {
    if (tab === 'purchases') {
      return {
        defs: PURCHASE_COL_DEFS,
        visible: visiblePurchaseCols,
        toggle: (k) => togglePurchaseCol(k as PurchaseColKey),
      };
    }
    if (tab === 'returns') {
      return {
        defs: RETURN_COL_DEFS,
        visible: visibleReturnCols,
        toggle: (k) => toggleReturnCol(k as ReturnColKey),
      };
    }
    return {
      defs: RESTOCK_COL_DEFS.filter((c) => showBatchExpiry || c.key !== 'expiryDate'),
      visible: visibleRestockCols,
      toggle: (k) => toggleRestockCol(k as RestockColKey),
    };
  }, [tab, visiblePurchaseCols, visibleReturnCols, visibleRestockCols, showBatchExpiry]);

  const supplierOptions = useMemo(
    () => [
      { value: '__all__', label: 'All suppliers' },
      ...suppliers.map((s) => ({ value: s.id, label: s.name })),
    ],
    [suppliers]
  );

  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setSelectedId(null);
    try {
      const params = {
        from: from || undefined,
        to: to || undefined,
        supplierId: supplierId || undefined,
        tz: timezone,
      };
      if (tab === 'purchases') {
        const result = (await api.getPurchaseReport(params)) as PurchaseReportData;
        if (requestIdRef.current === requestId) setData(result);
      } else if (tab === 'returns') {
        const result = (await api.getPurchaseReturnsReport(params)) as PurchaseReturnsData;
        if (requestIdRef.current === requestId) setReturnsData(result);
      } else {
        const result = (await api.getStockInsights({ limit: 200 })) as StockInsights;
        if (requestIdRef.current === requestId) setRestockData(result);
      }
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        toast({
          title:
            tab === 'purchases'
              ? 'Failed to load purchase report'
              : tab === 'returns'
                ? 'Failed to load purchase returns'
                : 'Failed to load restock suggestions',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, [from, to, supplierId, tab, timezone, toast]);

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
      setPreviewZoom('fit');
      setPreviewPages({ currentPage: 1, totalPages: 1 });
      setSelectedId(null);
      setBillSearch('');
      setTab(next);
    },
    [tab, closePreviewFind]
  );

  const selectedPurchase = data?.rows.find((r) => r.id === selectedId) ?? null;
  const selectedReturn = returnsData?.rows.find((r) => r.id === selectedId) ?? null;
  const selectedItems =
    tab === 'purchases' ? selectedPurchase?.items ?? [] : selectedReturn?.items ?? [];

  const purchaseRows = useMemo(() => {
    const rows = data?.rows || [];
    const q = billSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.purchaseNumber.toLowerCase().includes(q) ||
        (r.supplierName || '').toLowerCase().includes(q)
    );
  }, [data, billSearch]);

  const returnRows = useMemo(() => {
    const rows = returnsData?.rows || [];
    const q = billSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.returnNumber.toLowerCase().includes(q) ||
        (r.purchaseNumber || '').toLowerCase().includes(q) ||
        (r.supplierName || '').toLowerCase().includes(q)
    );
  }, [returnsData, billSearch]);

  const periodLabelCompact = `${formatReportDate(from)} → ${formatReportDate(to)}`;
  const reportBase = useMemo(
    () => ({
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      shopAddress: settings?.address || null,
      shopPhone: settings?.phone || null,
      logoUrl,
      edition: shopType,
      period: periodLabelCompact,
      documentLabel: 'Management report',
      printedAt: false as const,
      orientation: pageOrientation,
    }),
    [
      settings?.companyName,
      settings?.address,
      settings?.phone,
      shopType,
      logoUrl,
      periodLabelCompact,
      pageOrientation,
    ]
  );

  const lineItemSection = useMemo(() => {
    if (!selectedId || !selectedItems.length || tab === 'restock') return undefined;
    const lineColumns = [
      { key: 'productName', label: 'Item' },
      ...(showBatchExpiry
        ? [
            { key: 'batchNo', label: 'Batch' },
            { key: 'expiryDate', label: 'Expiry' },
          ]
        : []),
      { key: 'quantity', label: 'Qty', align: 'right' as const },
      { key: 'price', label: 'Price', align: 'right' as const },
      { key: 'total', label: 'Total', align: 'right' as const },
    ];
    return [
      {
        title: `Line Items · ${
          tab === 'purchases'
            ? selectedPurchase?.purchaseNumber || ''
            : selectedReturn?.returnNumber || ''
        }`,
        columns: lineColumns,
        rows: selectedItems.map((item) => ({
          productName: item.productName || '—',
          ...(showBatchExpiry
            ? {
                batchNo: item.batchNo || '—',
                expiryDate: formatReportDate(item.expiryDate),
              }
            : {}),
          quantity: lineItemQty(item),
          price: formatAmount(lineItemPrice(item)),
          total: formatAmount(lineItemTotal(item)),
        })),
      },
    ];
  }, [
    selectedId,
    selectedItems,
    tab,
    showBatchExpiry,
    selectedPurchase,
    selectedReturn,
    formatAmount,
  ]);

  const bySupplierSection = useMemo(() => {
    const list =
      tab === 'purchases' ? data?.bySupplier : tab === 'returns' ? returnsData?.bySupplier : undefined;
    if (!list?.length) return undefined;
    const countSum = list.reduce((s, x) => s + (Number(x.count) || 0), 0);
    const totalSum = list.reduce((s, x) => s + (Number(x.total) || 0), 0);
    return [
      {
        title: 'By Supplier',
        columns: [
          { key: 'supplierName', label: 'Supplier' },
          {
            key: 'count',
            label: tab === 'purchases' ? 'Bills' : 'Returns',
            align: 'right' as const,
          },
          { key: 'total', label: 'Total', align: 'right' as const },
        ],
        rows: list.map((s) => ({
          supplierName: s.supplierName,
          count: s.count,
          total: formatAmount(s.total),
        })),
        totalsRow: {
          supplierName: 'Total',
          count: countSum,
          total: formatAmount(totalSum),
        },
      },
    ];
  }, [tab, data, returnsData, formatAmount]);

  const reportHtml = useMemo(() => {
    if (tab === 'restock') {
      if (!restockData) return '';
      const shown = restockData.purchaseSuggestions.length;
      if (!shown) return '';
      const total = restockData.purchaseSuggestionsTotal ?? shown;
      const capped = total > shown;
      const show = new Set(visibleRestockCols);
      const colMeta: { key: RestockColKey; label: string; align?: 'left' | 'right' }[] = [
        { key: 'name', label: 'Item' },
        { key: 'sku', label: 'SKU' },
        { key: 'stock', label: 'Stock', align: 'right' },
        { key: 'reorderLevel', label: 'Reorder', align: 'right' },
        { key: 'suggestQty', label: 'Suggest', align: 'right' },
        { key: 'reason', label: 'Reason' },
        ...(showBatchExpiry ? [{ key: 'expiryDate' as const, label: 'Expiry' }] : []),
      ];
      return buildSimpleA4TableHtml({
        ...reportBase,
        title: 'Purchase Restock Suggestions',
        subtitle: capped
          ? `Showing ${shown} of ${total} item(s) · low / out / expiring`
          : `${shown} item(s) · low / out / expiring`,
        tableTitle: 'Restock suggestions',
        kpis: [{ label: 'Items listed', value: String(shown) }],
        columns: colMeta.filter((c) => show.has(c.key)),
        rows: restockData.purchaseSuggestions.map((s) => ({
          name: s.name,
          sku: s.sku || '—',
          stock: suggestionStockLabel(s),
          reorderLevel: s.reorderLevel,
          suggestQty: suggestionQtyLabel(s),
          reason: purchaseSuggestionLabel(s),
          expiryDate: s.expiryDate ? formatReportDate(s.expiryDate) : '—',
        })),
      });
    }

    const sections = [...(bySupplierSection || []), ...(lineItemSection || [])];

    if (tab === 'purchases') {
      if (!data) return '';
      const rows = billSearch.trim() ? purchaseRows : data.rows;
      if (!rows.length && !sections.length) return '';
      const show = new Set(visiblePurchaseCols);
      const colMeta: { key: PurchaseColKey; label: string; align?: 'left' | 'right' }[] = [
        { key: 'purchaseNumber', label: 'Bill #' },
        { key: 'supplierName', label: 'Supplier' },
        { key: 'itemCount', label: 'Lines', align: 'right' },
        { key: 'subtotal', label: 'Subtotal', align: 'right' },
        { key: 'discount', label: 'Discount', align: 'right' },
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'createdAt', label: 'Date' },
        { key: 'time', label: 'Time' },
      ];
      const linesSum = rows.reduce((s, r) => s + (Number(r.itemCount) || 0), 0);
      const subtotalSum = rows.reduce((s, r) => s + (Number(r.subtotal) || 0), 0);
      const discountSum = rows.reduce((s, r) => s + (Number(r.discount) || 0), 0);
      const totalSum = rows.reduce((s, r) => s + (Number(r.total) || 0), 0);
      const subtitleParts = [
        billSearch.trim() ? `Search: ${billSearch.trim()}` : null,
        selectedPurchase ? `Detail: ${selectedPurchase.purchaseNumber}` : null,
      ].filter(Boolean);
      return buildSimpleA4TableHtml({
        ...reportBase,
        title: 'Purchase Report',
        subtitle: subtitleParts.length ? subtitleParts.join(' · ') : undefined,
        tableTitle: 'Purchase register',
        kpis: [
          { label: 'Bills listed', value: String(rows.length) },
          { label: 'Listed total', value: formatMoney(totalSum) },
          {
            label: 'Period total',
            value: formatMoney(data.totals.total),
            hint: `${data.totals.count} bill(s)`,
          },
        ],
        columns: colMeta.filter((c) => show.has(c.key)),
        rows: rows.map((r) => ({
          purchaseNumber: r.purchaseNumber,
          supplierName: r.supplierName,
          itemCount: r.itemCount,
          subtotal: formatAmount(r.subtotal ?? 0),
          discount: formatAmount(r.discount ?? 0),
          total: formatAmount(r.total),
          createdAt: formatReportDate(r.createdAt),
          time: formatReportTime(r.createdAt),
        })),
        totalsRow: {
          purchaseNumber: 'Total',
          supplierName: '',
          itemCount: linesSum,
          subtotal: formatAmount(subtotalSum),
          discount: formatAmount(discountSum),
          total: formatAmount(totalSum),
          createdAt: '',
          time: '',
        },
        sections: sections.length ? sections : undefined,
      });
    }

    if (!returnsData) return '';
    const rows = billSearch.trim() ? returnRows : returnsData.rows;
    if (!rows.length && !sections.length) return '';
    const show = new Set(visibleReturnCols);
    const colMeta: { key: ReturnColKey; label: string; align?: 'left' | 'right' }[] = [
      { key: 'returnNumber', label: 'Return #' },
      { key: 'purchaseNumber', label: 'Bill #' },
      { key: 'supplierName', label: 'Supplier' },
      { key: 'itemCount', label: 'Lines', align: 'right' },
      { key: 'total', label: 'Total', align: 'right' },
      { key: 'notes', label: 'Notes' },
      { key: 'createdAt', label: 'Date' },
      { key: 'time', label: 'Time' },
    ];
    const linesSum = rows.reduce((s, r) => s + (Number(r.itemCount) || 0), 0);
    const totalSum = rows.reduce((s, r) => s + (Number(r.total) || 0), 0);
    const returnSubtitleParts = [
      billSearch.trim() ? `Search: ${billSearch.trim()}` : null,
      selectedReturn ? `Detail: ${selectedReturn.returnNumber}` : null,
    ].filter(Boolean);
    return buildSimpleA4TableHtml({
      ...reportBase,
      title: 'Purchase Returns Report',
      subtitle: returnSubtitleParts.length ? returnSubtitleParts.join(' · ') : undefined,
      tableTitle: 'Returns register',
      kpis: [
        { label: 'Returns listed', value: String(rows.length) },
        { label: 'Listed total', value: formatMoney(totalSum) },
        {
          label: 'Period total',
          value: formatMoney(returnsData.totals.total),
          hint: `${returnsData.totals.count} return(s)`,
        },
      ],
      columns: colMeta.filter((c) => show.has(c.key)),
      rows: rows.map((r) => ({
        returnNumber: r.returnNumber,
        purchaseNumber: r.purchaseNumber || '—',
        supplierName: r.supplierName,
        itemCount: r.itemCount,
        total: formatAmount(r.total),
        notes: r.notes?.trim() || '—',
        createdAt: formatReportDate(r.createdAt),
        time: formatReportTime(r.createdAt),
      })),
      totalsRow: {
        returnNumber: 'Total',
        purchaseNumber: '',
        supplierName: '',
        itemCount: linesSum,
        total: formatAmount(totalSum),
        notes: '',
        createdAt: '',
        time: '',
      },
      sections: sections.length ? sections : undefined,
    });
  }, [
    tab,
    restockData,
    data,
    returnsData,
    from,
    to,
    formatMoney,
    formatAmount,
    reportBase,
    showBatchExpiry,
    bySupplierSection,
    lineItemSection,
    billSearch,
    purchaseRows,
    returnRows,
    selectedPurchase,
    selectedReturn,
    visiblePurchaseCols,
    visibleReturnCols,
    visibleRestockCols,
  ]);

  const printReport = useCallback(() => {
    if (!reportHtml) return;
    const fallback =
      tab === 'purchases'
        ? 'Purchase Report'
        : tab === 'returns'
          ? 'Purchase Returns Report'
          : 'Restock Suggestions';
    const ok = openPrintDocument(reportHtml, titleFromPrintHtml(reportHtml, fallback));
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [reportHtml, tab, toast]);

  const exportSummaryCsv = useCallback(() => {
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
      const total = restockData.purchaseSuggestionsTotal ?? n;
      toast({
        title: 'CSV exported',
        description:
          total > n ? `Showing ${n} of ${total} suggestion(s)` : `${n} suggestion(s)`,
      });
      return;
    }
    if (tab === 'purchases' && data) {
      const n = downloadCsv(
        `purchases-${from}_to_${to}.csv`,
        [
          { key: 'purchaseNumber', label: 'Purchase #' },
          { key: 'date', label: 'Date' },
          { key: 'supplier', label: 'Supplier' },
          { key: 'items', label: 'Lines' },
          { key: 'total', label: 'Total' },
        ],
        data.rows.map((r) => ({
          purchaseNumber: r.purchaseNumber,
          date: r.createdAt ? formatFullDate(r.createdAt) : '',
          supplier: r.supplierName || '',
          items: r.items?.length ?? 0,
          total: r.total,
        }))
      );
      toast({ title: 'CSV exported', description: `${n} purchase(s)` });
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
        returnsData.rows.map((r) => ({
          returnNumber: r.returnNumber,
          date: r.createdAt ? formatFullDate(r.createdAt) : '',
          supplier: r.supplierName || '',
          items: r.items?.length ?? 0,
          total: r.total,
        }))
      );
      toast({ title: 'CSV exported', description: `${n} return(s)` });
    }
  }, [tab, restockData, data, returnsData, from, to, showBatchExpiry, toast]);

  const exportLineDetailCsv = useCallback(() => {
    const rows = tab === 'purchases' ? data?.rows : returnsData?.rows;
    if (!rows?.length || tab === 'restock') return;
    const flat: Record<string, string | number>[] = [];
    for (const bill of rows) {
      const billNo =
        tab === 'purchases'
          ? (bill as PurchaseReportRow).purchaseNumber
          : (bill as PurchaseReturnRow).returnNumber;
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
      { key: 'billNo', label: tab === 'purchases' ? 'Purchase #' : 'Return #' },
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
  }, [tab, data, returnsData, showBatchExpiry, from, to, toast]);

  const listRows = tab === 'purchases' ? purchaseRows : tab === 'returns' ? returnRows : [];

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
    tab === 'restock'
      ? 'No restock suggestions — stock levels look OK'
      : tab === 'purchases'
        ? 'No purchases in range'
        : 'No purchase returns in range';

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Purchase Report"
        icon={ClipboardList}
        className="pb-1.5"
        actions={
          <div className="flex overflow-hidden rounded-md border">
            <Button
              type="button"
              size="sm"
              variant={tab === 'purchases' ? 'default' : 'ghost'}
              className="h-7 rounded-none px-2.5 text-xs"
              onClick={() => switchTab('purchases')}
            >
              Purchases
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tab === 'returns' ? 'default' : 'ghost'}
              className="h-7 rounded-none px-2.5 text-xs"
              onClick={() => switchTab('returns')}
            >
              Returns
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tab === 'restock' ? 'default' : 'ghost'}
              className="h-7 rounded-none px-2.5 text-xs"
              onClick={() => switchTab('restock')}
            >
              Restock
            </Button>
          </div>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[260px_1fr]">
          <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
            <div className="flex min-h-0 flex-1 flex-col">
              {tab !== 'restock' ? (
                <div className="space-y-2 border-b border-border/50 p-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label htmlFor="purchaseFrom" className="text-[11px] text-muted-foreground">
                        From
                      </Label>
                      <Input
                        id="purchaseFrom"
                        type="date"
                        value={from}
                        onChange={(e) => setFrom(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="purchaseTo" className="text-[11px] text-muted-foreground">
                        To
                      </Label>
                      <Input
                        id="purchaseTo"
                        type="date"
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Supplier</Label>
                    <AppSelect
                      value={supplierId || '__all__'}
                      onChange={(v) => setSupplierId(v === '__all__' ? '' : v)}
                      options={supplierOptions}
                      placeholder="Supplier"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="purchaseBillSearch" className="text-[11px] text-muted-foreground">
                      Search
                    </Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="purchaseBillSearch"
                        value={billSearch}
                        onChange={(e) => setBillSearch(e.target.value)}
                        placeholder={tab === 'purchases' ? 'Bill # or supplier…' : 'Return # or supplier…'}
                        className="h-8 pl-7 text-xs"
                      />
                    </div>
                  </div>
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
                </div>
              ) : (
                <div className="space-y-2 border-b border-border/50 p-2.5">
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    Low / out / expiring items with suggested purchase quantities (whole strips where
                    pack size applies).
                  </p>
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
                </div>
              )}

              {tab !== 'restock' && (
                <>
                  <div className="border-b border-border/50 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    {tab === 'purchases' ? 'Bills' : 'Returns'}
                    {selectedId ? (
                      <button
                        type="button"
                        className="ml-2 normal-case font-normal tracking-normal text-muted-foreground hover:text-foreground"
                        onClick={() => setSelectedId(null)}
                      >
                        Clear detail
                      </button>
                    ) : null}
                  </div>
                  <div className="app-h-scroll min-h-0 flex-1">
                    {loading ? (
                      <div className="flex h-20 items-center justify-center">
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                      </div>
                    ) : !listRows.length ? (
                      <p className="p-3 text-center text-[11px] text-muted-foreground">{emptyMessage}.</p>
                    ) : (
                      <ul>
                        {listRows.map((r) => {
                          const id = r.id;
                          const title =
                            tab === 'purchases'
                              ? (r as PurchaseReportRow).purchaseNumber
                              : (r as PurchaseReturnRow).returnNumber;
                          return (
                            <li key={id}>
                              <button
                                type="button"
                                className={cn(
                                  'w-full border-b border-border/40 px-2.5 py-1.5 text-left transition-colors',
                                  selectedId === id ? 'bg-primary/10' : 'hover:bg-muted/50'
                                )}
                                onClick={() =>
                                  setSelectedId((prev) => (prev === id ? null : id))
                                }
                              >
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="truncate font-mono text-[11px] font-medium">
                                    {title}
                                  </span>
                                  <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">
                                    {formatMoney(r.total)}
                                  </span>
                                </div>
                                <div className="truncate text-[10px] text-muted-foreground">
                                  {r.supplierName || '—'} · {formatReportDate(r.createdAt)} ·{' '}
                                  {r.itemCount} lines
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </>
              )}

              {tab === 'restock' && (
                <div className="app-h-scroll min-h-0 flex-1">
                  {loading ? (
                    <div className="flex h-20 items-center justify-center">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : !restockData?.purchaseSuggestions.length ? (
                    <p className="p-3 text-center text-[11px] text-muted-foreground">{emptyMessage}.</p>
                  ) : (
                    <ul>
                      {restockData.purchaseSuggestions.map((s) => (
                        <li
                          key={s.productId}
                          className="border-b border-border/40 px-2.5 py-1.5"
                        >
                          <div className="truncate text-[11px] font-medium">{s.name}</div>
                          <div className="truncate text-[10px] text-muted-foreground">
                            Suggest {suggestionQtyLabel(s)} · {purchaseSuggestionLabel(s)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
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
                  <PopoverContent align="end" className="w-48 p-1">
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                      disabled={
                        tab === 'restock'
                          ? !restockData?.purchaseSuggestions.length
                          : tab === 'purchases'
                            ? !data?.rows.length
                            : !returnsData?.rows.length
                      }
                      onClick={() => {
                        exportSummaryCsv();
                        setExportOpen(false);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {tab === 'restock' ? 'Suggestions CSV' : 'Summary CSV'}
                    </button>
                    {tab !== 'restock' && (
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                        disabled={
                          tab === 'purchases' ? !data?.rows.length : !returnsData?.rows.length
                        }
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
              {loading ? (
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
