import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Loader2, RefreshCw, Boxes, Download, Printer, ZoomIn, ZoomOut, Check, ChevronUp, ChevronDown, ChevronLeft, Search, X, SquarePen } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { htmlFromPreview, titleFromPrintHtml, type PrintPageOrientation } from '@/lib/print';
import { simpleA4ToJsreport, type JsreportTablePayload } from '@/lib/reportJsreport';
import { useJsreportHtml } from '@/hooks/useJsreportHtml';
import { openPrintDocument } from '@/lib/print/utils';
import { PrintPreviewFrame, type PrintPreviewHandle, type PrintPreviewPageInfo, type PrintPreviewFindResult } from '@/components/PrintPreviewFrame';
import { ReportOrientationToggle } from '@/components/ReportOrientationToggle';
import { ReportPreviewPageNav } from '@/components/ReportPreviewPageNav';
import { ReportStudioAsideHeader } from '@/components/ReportStudioAsideHeader';
import {
  ReportStudioAsideScroll,
  ReportStudioAsideSubheader,
  ReportStudioFilterSection,
  ReportFilterField,
  reportFilterInputClass,
  reportFilterSelectContentClass,
  reportFilterSearchInputClass,
  reportFilterLabelClass,
} from '@/components/ReportStudioAsideLayout';
import { ReportPeriodSelect } from '@/components/ReportPeriodSelect';
import { ReportMultiFilter } from '@/components/ReportMultiFilter';
import { useReportPeriodRange } from '@/hooks/useReportPeriodRange';
import {
  EXPIRY_LOSS_SOURCE_LABELS,
  expiryLossTypeLabel,
  formatExpiryLossQty,
  type ExpiryLossData,
} from '@/components/stock/ExpiryLossReportPanel';
import type { StockInsights } from '@/lib/stockInsights';
import { cn } from '@/lib/utils';
import { getReceiptPromoLine, getEditionShopFallback } from '@/lib/branding';
import { formatAmount } from '@/lib/shopLocale';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  parseReportFormula,
  stockRowToFormulaContext,
  STOCK_FORMULA_FIELD_DEFS,
  STOCK_FORMULA_FIELD_GROUPS,
  STOCK_FORMULA_PRESETS,
  type FormulaFieldDef,
} from '@/lib/reportFormula';
import {
  pickReportColumns,
  reportSnColDefEntry,
  REPORT_COLUMN_FILTER_LABEL,
  reportDateColMeta,
  reportDateTimeColMeta,
  reportTimestampCells,
  reportAppliedFiltersLine,
  reportSectionHeading,
  withReportSerial,
} from '@/lib/reportColumns';

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;
type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number];

/** Print / A4 report — compact DD-MM-YY (optional HH:mm). */
function formatStockReportDate(
  raw: string | Date | null | undefined,
  withTime = false
): string {
  if (raw == null || raw === '') return '—';
  if (typeof raw === 'string') {
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m && !withTime) return `${m[3]}-${m[2]}-${m[1].slice(2)}`;
  }
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  const pad = (n: number) => String(n).padStart(2, '0');
  const base = `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${String(d.getFullYear()).slice(2)}`;
  if (!withTime) return base;
  return `${base} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** UI / CSV — full DD-MM-YYYY. */
function formatStockFullDate(raw: string | Date | null | undefined): string {
  if (raw == null || raw === '') return '—';
  if (typeof raw === 'string') {
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  }
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

const FORMULA_OPERATORS = [
  { label: '>', insert: ' > ', hint: 'Greater than' },
  { label: '≥', insert: ' >= ', hint: 'Greater or equal' },
  { label: '<', insert: ' < ', hint: 'Less than' },
  { label: '≤', insert: ' <= ', hint: 'Less or equal' },
  { label: '=', insert: ' = ', hint: 'Equals' },
  { label: '≠', insert: ' != ', hint: 'Not equal' },
  { label: 'and', insert: ' and ', hint: 'Both conditions must match' },
  { label: 'or', insert: ' or ', hint: 'Either condition may match' },
  { label: 'contains', insert: ' contains ', hint: 'Text contains (case-insensitive)' },
  { label: '(', insert: '(', hint: 'Open group' },
  { label: ')', insert: ')', hint: 'Close group' },
  { label: '""', insert: '""', hint: 'Text value' },
] as const;

const FORMULA_FIELDS_BY_GROUP = STOCK_FORMULA_FIELD_GROUPS.map((group) => ({
  group,
  fields: STOCK_FORMULA_FIELD_DEFS.filter((f) => f.group === group),
}));

type InventoryColKey =
  | 'sn'
  | 'name'
  | 'sku'
  | 'category'
  | 'company'
  | 'supplier'
  | 'stock'
  | 'packSize'
  | 'unit'
  | 'location'
  | 'batchNo'
  | 'expiry'
  | 'costPrice'
  | 'stockValue'
  | 'sellingPrice'
  | 'retailValue'
  | 'barcode'
  | 'status'
  | 'reorderLevel'
  | 'stockRequired'
  | 'lastSale'
  | 'idleDays';

const INVENTORY_COL_DEFS: { key: InventoryColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'name', label: 'Item', locked: true },
  { key: 'sku', label: 'SKU' },
  { key: 'category', label: 'Category' },
  { key: 'company', label: 'Company' },
  { key: 'supplier', label: 'Supplier' },
  { key: 'stock', label: 'Qty', locked: true },
  { key: 'packSize', label: 'Pack' },
  { key: 'reorderLevel', label: 'Min (packs)' },
  { key: 'stockRequired', label: 'Required (packs)' },
  { key: 'unit', label: 'Unit' },
  { key: 'location', label: 'Loc' },
  { key: 'batchNo', label: 'Batch' },
  { key: 'expiry', label: 'Expiry' },
  { key: 'costPrice', label: 'Cost' },
  { key: 'stockValue', label: 'Stock val' },
  { key: 'sellingPrice', label: 'Retail' },
  { key: 'retailValue', label: 'Retail val' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'lastSale', label: 'Last sale' },
  { key: 'idleDays', label: 'Idle days' },
  { key: 'status', label: 'Status' },
];

const DEFAULT_VISIBLE_COLS: InventoryColKey[] = [
  'sn',
  'name',
  'sku',
  'stock',
  'packSize',
  'location',
  'costPrice',
  'stockValue',
  'sellingPrice',
  'retailValue',
  'status',
];

const VISIBLE_BY_FILTER: Record<string, InventoryColKey[]> = {
  all: [...DEFAULT_VISIBLE_COLS],
  in: ['sn', 'name', 'sku', 'location', 'stock', 'packSize', 'costPrice', 'stockValue', 'sellingPrice'],
  low: ['sn', 'name', 'location', 'stock', 'packSize', 'reorderLevel', 'stockRequired', 'sellingPrice'],
  out: ['sn', 'name', 'location', 'reorderLevel', 'sellingPrice'],
  dead: ['sn', 'name', 'location', 'lastSale', 'idleDays', 'stock', 'stockValue'],
  expired: ['sn', 'name', 'batchNo', 'expiry', 'stock', 'packSize', 'stockValue'],
  expiring: ['sn', 'name', 'batchNo', 'expiry', 'stock', 'packSize', 'stockValue'],
  missingExpiry: ['sn', 'name', 'location', 'stock', 'packSize'],
};

type InventoryGroupBy = 'none' | 'location' | 'company' | 'supplier';

const INVENTORY_REPORTS: { value: string; label: string; expiry?: boolean }[] = [
  { value: 'in', label: 'Available stock' },
  { value: 'all', label: 'All items' },
  { value: 'low', label: 'Short stock' },
  { value: 'out', label: 'Out of stock' },
  { value: 'dead', label: 'Dead stock' },
  { value: 'expired', label: 'Expired', expiry: true },
  { value: 'expiring', label: 'Expiring soon', expiry: true },
  { value: 'missingExpiry', label: 'Missing expiry', expiry: true },
];

const STOCK_DOCUMENT_TITLES: Record<string, string> = {
  all: 'Stock Report',
  in: 'Available Stock Report',
  low: 'Short Stock Report',
  out: 'Out of Stock Report',
  expired: 'Expired Stock Report',
  expiring: 'Expiring Stock Report',
  missingExpiry: 'Missing Expiry Report',
  dead: 'Dead Stock Report',
};

function inventoryDocumentTitle(filter: string, deadDays: number, expiryDays: number): string {
  if (filter === 'dead') return `Dead Stock Report — ${deadDays} Day(s)`;
  if (filter === 'expiring') return `Expiring Stock Report — ${expiryDays} Day(s)`;
  return STOCK_DOCUMENT_TITLES[filter] || 'Stock Report';
}

type LedgerColKey =
  | 'sn'
  | 'date'
  | 'dateTime'
  | 'type'
  | 'ref'
  | 'batch'
  | 'qtyIn'
  | 'qtyOut'
  | 'balance'
  | 'note';

const LEDGER_COL_DEFS: { key: LedgerColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'type', label: 'Type' },
  { key: 'ref', label: 'Ref' },
  { key: 'batch', label: 'Batch' },
  { key: 'qtyIn', label: 'In' },
  { key: 'qtyOut', label: 'Out' },
  { key: 'note', label: 'Note' },
  { ...reportDateColMeta(), locked: true },
  reportDateTimeColMeta(),
  { key: 'balance', label: 'Balance', locked: true },
];

const DEFAULT_VISIBLE_LEDGER_COLS: LedgerColKey[] = [
  'sn',
  'type',
  'ref',
  'batch',
  'qtyIn',
  'qtyOut',
  'note',
  'dateTime',
  'balance',
];

type ExpiryLossColKey =
  | 'sn'
  | 'date'
  | 'dateTime'
  | 'type'
  | 'ref'
  | 'item'
  | 'location'
  | 'batch'
  | 'expiry'
  | 'qty'
  | 'value'
  | 'supplier';

const EXPIRY_LOSS_COL_DEFS: { key: ExpiryLossColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'type', label: 'Type' },
  { key: 'ref', label: 'Ref' },
  { key: 'item', label: 'Item', locked: true },
  { key: 'location', label: 'Loc' },
  { key: 'batch', label: 'Batch' },
  { key: 'expiry', label: 'Expiry' },
  { key: 'qty', label: 'Qty' },
  { key: 'supplier', label: 'Supplier' },
  reportDateColMeta(),
  reportDateTimeColMeta(),
  { key: 'value', label: 'Value', locked: true },
];

const DEFAULT_VISIBLE_EXPIRY_COLS: ExpiryLossColKey[] = [
  'sn',
  'type',
  'ref',
  'item',
  'location',
  'batch',
  'expiry',
  'qty',
  'supplier',
  'date',
  'value',
];

/** Compact qty — Model B: always base units (integer). */
function formatStockReportQty(strips: number, loose: number, pack: number, _unit = 'Pcs'): string {
  const s = Math.max(0, Math.floor(strips));
  const lo = Math.max(0, Math.round(loose * 100) / 100);
  if (pack > 1) return String(s * pack + lo);
  return String(s);
}

type StockRow = {
  id: string;
  productId?: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  unit: string;
  location?: string;
  stock: number;
  looseQty?: number;
  unitsPerPack?: number;
  costPrice: number;
  sellingPrice: number;
  stockValue: number;
  retailValue: number;
  low: boolean;
  out: boolean;
  dead?: boolean;
  expiryDate?: string | null;
  expired?: boolean;
  expiring?: boolean;
  missingExpiry?: boolean;
  batchNo?: string;
  reorderLevel?: number;
  company?: string;
  supplierName?: string;
  supplierId?: string;
  lastSaleAt?: string | null;
  lastSaleDate?: string | null;
  idleDays?: number | null;
};

type StockReportData = {
  filter: string;
  deadDays?: number;
  expiryDays?: number;
  rows: StockRow[];
  totals: { qty: number; stockValue: number; retailValue: number };
  count: number;
};

type LedgerMovement = {
  at: string;
  type: string;
  ref: string;
  qtyIn: number;
  qtyOut: number;
  batch?: string;
  note: string;
  balance: number;
};

type LedgerData = {
  product: { id: string; name: string; sku: string; stock: number; looseQty?: number };
  from: string | null;
  to: string | null;
  rows: LedgerMovement[];
  closingBalance: number;
  openingBalance?: number;
};

const STOCK_FILTERS = ['all', 'in', 'low', 'out', 'expired', 'expiring', 'missingExpiry', 'dead'] as const;

type Mode = 'inventory' | 'ledger' | 'expiryLoss';

const TYPE_LABELS: Record<string, string> = {
  purchase: 'Purchase',
  purchase_return: 'Purchase return',
  sale: 'Sale',
  sale_return: 'Sale return',
  adjustment: 'Adjustment',
  opening: 'Opening',
};

function stockStatus(r: StockRow, filter: string): string {
  if (r.out) return 'Out';
  if (r.expired) return 'Expired';
  if (r.missingExpiry || filter === 'missingExpiry') return 'Missing expiry';
  if (r.expiring || filter === 'expiring') return 'Expiring';
  if (r.low) return 'Low';
  if (filter === 'dead' || r.dead) return 'Dead';
  return 'In stock';
}

function round3(n: number): number {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

function formatStockQty(r: StockRow): string {
  const strips = Number(r.stock) || 0;
  const loose = Number(r.looseQty) || 0;
  const pack = Number(r.unitsPerPack) || 0;
  return formatStockReportQty(strips, loose, pack, r.unit || 'Pcs');
}

/** Base units on hand (tablets/pcs). */
function baseStockQty(r: StockRow): number {
  const strips = Number(r.stock) || 0;
  const loose = Number(r.looseQty) || 0;
  const pack = Number(r.unitsPerPack) || 0;
  return pack > 1 ? strips * pack + loose : strips;
}

/** Pack-equivalent for reorder / required calc (Min is stored in packs). */
function effectiveStockQty(r: StockRow): number {
  const strips = Number(r.stock) || 0;
  const loose = Number(r.looseQty) || 0;
  const pack = Number(r.unitsPerPack) || 0;
  return pack > 1 ? strips + loose / pack : strips;
}

function stockRequiredQty(r: StockRow): number {
  const reorder = Number(r.reorderLevel) || 0;
  if (reorder <= 0) return 0;
  return Math.max(0, round3(reorder - effectiveStockQty(r)));
}

function uniqueSorted(values: Iterable<string>): string[] {
  return Array.from(new Set(values)).filter(Boolean).sort((a, b) => a.localeCompare(b));
}

function inventoryGroupLabel(r: StockRow, by: InventoryGroupBy): string {
  if (by === 'location') return (r.location || '').trim() || 'No location';
  if (by === 'company') return (r.company || '').trim() || 'No company';
  if (by === 'supplier') return (r.supplierName || '').trim() || 'No supplier';
  return '';
}

function inventoryPrintRow(r: StockRow, filter: string): Record<string, string | number> {
  return {
    name: r.name,
    sku: r.sku,
    category: (r.category || '').trim() || '—',
    company: (r.company || '').trim() || '—',
    supplier: (r.supplierName || '').trim() || '—',
    stock: formatStockQty(r),
    packSize: Number(r.unitsPerPack) > 1 ? String(r.unitsPerPack) : '—',
    reorderLevel: r.reorderLevel != null && r.reorderLevel > 0 ? String(r.reorderLevel) : '—',
    stockRequired: String(stockRequiredQty(r)),
    unit: (r.unit || '').trim() || '—',
    costPrice: formatAmount(r.costPrice),
    stockValue: formatAmount(r.stockValue),
    sellingPrice: formatAmount(r.sellingPrice),
    retailValue: formatAmount(r.retailValue),
    location: (r.location || '').trim() || '—',
    batchNo: r.batchNo || '—',
    expiry: r.expiryDate ? formatStockReportDate(r.expiryDate) : '—',
    barcode: (r.barcode || '').trim() || '—',
    lastSale: r.lastSaleDate ? formatStockReportDate(r.lastSaleDate) : 'Never',
    idleDays: r.idleDays == null ? 'Never' : String(r.idleDays),
    status: stockStatus(r, filter),
  };
}

function inventoryTotalsRow(
  rows: StockRow[],
  show: Set<string>,
  canViewCostPrice: boolean
): Record<string, string | number> {
  let qty = 0;
  let stockValue = 0;
  let retailValue = 0;
  let required = 0;
  for (const r of rows) {
    qty += baseStockQty(r);
    stockValue += Number(r.stockValue) || 0;
    retailValue += Number(r.retailValue) || 0;
    required += stockRequiredQty(r);
  }
  return {
    sn: '',
    name: 'Total',
    sku: '',
    category: '',
    company: '',
    supplier: '',
    stock: String(Math.round(qty * 1000) / 1000),
    packSize: '',
    reorderLevel: '',
    stockRequired: show.has('stockRequired') ? String(round3(required)) : '',
    unit: '',
    costPrice: '',
    stockValue: canViewCostPrice ? formatAmount(stockValue) : '',
    sellingPrice: '',
    retailValue: formatAmount(retailValue),
    location: '',
    batchNo: '',
    expiry: '',
    barcode: '',
    lastSale: '',
    idleDays: '',
    status: '',
  };
}

function parseDaysParam(raw: string | null, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(3650, Math.floor(n));
}

export default function StockReport() {
  const { canViewCostPrice } = usePermissions();
  const { formatMoney, showBatchExpiry, expiryWarnDays, timezone, shopType, enableSuppliers, enablePurchases } =
    useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [mode, setMode] = useState<Mode>(() =>
    searchParams.get('mode') === 'ledger' ? 'ledger' : 'inventory'
  );
  const [filter, setFilter] = useState(() => {
    const f = searchParams.get('filter') || 'all';
    return STOCK_FILTERS.includes(f as (typeof STOCK_FILTERS)[number]) ? f : 'all';
  });
  const [deadDays, setDeadDays] = useState(() => parseDaysParam(searchParams.get('deadDays'), 90));
  const [expiryDays, setExpiryDays] = useState(() =>
    searchParams.get('expiryDays')
      ? parseDaysParam(searchParams.get('expiryDays'), expiryWarnDays)
      : expiryWarnDays
  );
  const [inventorySearch, setInventorySearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [companyFilter, setCompanyFilter] = useState<string[]>([]);
  const [supplierFilter, setSupplierFilter] = useState<string[]>([]);
  const [locationFilter, setLocationFilter] = useState<string[]>([]);
  const [groupBy, setGroupBy] = useState<InventoryGroupBy>('none');
  /** Draft text in the Formula Workshop dialog. */
  const [formulaDraft, setFormulaDraft] = useState('');
  /** Last applied formula (filters table / print / CSV). */
  const [formulaApplied, setFormulaApplied] = useState('');
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [formulaCheckMsg, setFormulaCheckMsg] = useState<string | null>(null);
  const [formulaFocusField, setFormulaFocusField] = useState<FormulaFieldDef | null>(null);
  const [formulaOpHint, setFormulaOpHint] = useState<string | null>(null);
  const formulaTaRef = useRef<HTMLTextAreaElement>(null);
  const [data, setData] = useState<StockReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const [productCatalog, setProductCatalog] = useState<StockRow[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState(
    () => searchParams.get('productId') || ''
  );
  const ledgerPeriod = useReportPeriodRange();
  const { from: ledgerFrom, to: ledgerTo } = ledgerPeriod;
  const [ledger, setLedger] = useState<LedgerData | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const expiryLossPeriod = useReportPeriodRange();
  const { from: expiryLossFrom, to: expiryLossTo } = expiryLossPeriod;
  const [expiryLossSource, setExpiryLossSource] = useState<
    'all' | 'on_shelf' | 'disposal' | 'supplier_return'
  >('all');
  const [expiryLoss, setExpiryLoss] = useState<ExpiryLossData | null>(null);
  const [expiryLossLoading, setExpiryLossLoading] = useState(false);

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
  const [visibleCols, setVisibleCols] = useState<InventoryColKey[]>(() => [...DEFAULT_VISIBLE_COLS]);
  const [visibleLedgerCols, setVisibleLedgerCols] = useState<LedgerColKey[]>(() => [
    ...DEFAULT_VISIBLE_LEDGER_COLS,
  ]);
  const [visibleExpiryCols, setVisibleExpiryCols] = useState<ExpiryLossColKey[]>(() => [
    ...DEFAULT_VISIBLE_EXPIRY_COLS,
  ]);
  const [exportOpen, setExportOpen] = useState(false);
  const [pageOrientation, setPageOrientation] = useState<PrintPageOrientation>('portrait');
  const [stockInsights, setStockInsights] = useState<StockInsights | null>(null);

  /** Settings expiry window — prefer live insights (same source as alert counts). */
  const configuredExpiryDays = stockInsights?.expiryWarnDays ?? expiryWarnDays;

  const loadStockInsights = useCallback(async () => {
    try {
      const res = (await api.getStockInsights()) as StockInsights;
      setStockInsights(res);
    } catch {
      setStockInsights(null);
    }
  }, []);

  const applyInventoryFilter = useCallback(
    (f: string) => {
      const next = STOCK_FILTERS.includes(f as (typeof STOCK_FILTERS)[number]) ? f : 'all';
      setFilter(next);
      setMode('inventory');
      const preset = VISIBLE_BY_FILTER[next];
      if (preset) setVisibleCols([...preset]);
      if (next === 'all') {
        setSearchParams({}, { replace: true });
        return;
      }
      if (next === 'expiring') {
        setExpiryDays(configuredExpiryDays);
        setSearchParams({ filter: next, expiryDays: String(configuredExpiryDays) }, { replace: true });
        return;
      }
      if (next === 'dead') {
        setSearchParams({ filter: next, deadDays: String(deadDays) }, { replace: true });
        return;
      }
      setSearchParams({ filter: next }, { replace: true });
    },
    [setSearchParams, configuredExpiryDays, deadDays]
  );

  useEffect(() => {
    const f = searchParams.get('filter');
    if (f && STOCK_FILTERS.includes(f as (typeof STOCK_FILTERS)[number])) {
      setFilter(f);
      setMode('inventory');
    } else if (!f) {
      setFilter('all');
    }
    const deadFromUrl = searchParams.get('deadDays');
    if (deadFromUrl) setDeadDays(parseDaysParam(deadFromUrl, 90));
    const expiryFromUrl = searchParams.get('expiryDays');
    if (expiryFromUrl) {
      setExpiryDays(parseDaysParam(expiryFromUrl, configuredExpiryDays));
    } else {
      setExpiryDays(configuredExpiryDays);
    }
  }, [searchParams, configuredExpiryDays]);

  useEffect(() => {
    if (
      !showBatchExpiry &&
      (filter === 'expired' || filter === 'expiring' || filter === 'missingExpiry')
    ) {
      applyInventoryFilter('all');
    }
  }, [showBatchExpiry, filter, applyInventoryFilter]);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const res = (await api.getStockReport(
        filter,
        filter === 'dead' ? deadDays : undefined,
        filter === 'expiring' ? expiryDays : undefined
      )) as StockReportData;
      setData(res);
    } catch (error: unknown) {
      toast({
        title: 'Failed to load stock report',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [filter, deadDays, expiryDays, toast]);

  const loadProductCatalog = useCallback(async () => {
    try {
      const res = (await api.getStockReport('all')) as StockReportData;
      setProductCatalog(res.rows || []);
    } catch (error: unknown) {
      toast({
        title: 'Failed to load products',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
  }, [toast]);

  useEffect(() => {
    if (mode === 'inventory') {
      void loadInventory();
      void loadStockInsights();
    }
  }, [mode, loadInventory, loadStockInsights]);

  useEffect(() => {
    if (mode === 'ledger' && productCatalog.length === 0) void loadProductCatalog();
  }, [mode, productCatalog.length, loadProductCatalog]);

  const categories = useMemo(() => {
    return uniqueSorted((data?.rows || []).map((r) => (r.category || '').trim()));
  }, [data]);
  const companies = useMemo(() => {
    return uniqueSorted((data?.rows || []).map((r) => (r.company || '').trim()));
  }, [data]);
  const locations = useMemo(() => {
    return uniqueSorted((data?.rows || []).map((r) => (r.location || '').trim()));
  }, [data]);
  const suppliers = useMemo(() => {
    return uniqueSorted((data?.rows || []).map((r) => (r.supplierName || '').trim()));
  }, [data]);

  const showSupplierFilters = enableSuppliers || enablePurchases;

  useEffect(() => {
    if (showSupplierFilters) return;
    setSupplierFilter([]);
    setGroupBy((prev) => (prev === 'supplier' ? 'none' : prev));
  }, [showSupplierFilters]);

  const formulaParsed = useMemo(() => parseReportFormula(formulaApplied), [formulaApplied]);

  const filteredInventory = useMemo(() => {
    const rows = data?.rows || [];
    const q = inventorySearch.trim().toLowerCase();
    const categorySet = new Set(categoryFilter);
    const companySet = new Set(companyFilter);
    const supplierSet = new Set(supplierFilter);
    const locationSet = new Set(locationFilter);
    return rows.filter((r) => {
      if (categorySet.size && !categorySet.has((r.category || '').trim())) return false;
      if (companySet.size && !companySet.has((r.company || '').trim())) return false;
      if (supplierSet.size && !supplierSet.has((r.supplierName || '').trim())) return false;
      if (locationSet.size && !locationSet.has((r.location || '').trim())) return false;
      if (formulaParsed.ok && formulaApplied.trim()) {
        if (!formulaParsed.match(stockRowToFormulaContext(r))) return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.sku || '').toLowerCase().includes(q) ||
        (r.barcode || '').toLowerCase().includes(q) ||
        (r.category || '').toLowerCase().includes(q) ||
        (r.company || '').toLowerCase().includes(q) ||
        (r.supplierName || '').toLowerCase().includes(q) ||
        (r.location || '').toLowerCase().includes(q)
      );
    });
  }, [
    data,
    inventorySearch,
    categoryFilter,
    companyFilter,
    supplierFilter,
    locationFilter,
    formulaParsed,
    formulaApplied,
  ]);

  const applyFormula = useCallback((raw?: string) => {
    const next = (raw ?? formulaDraft).trim();
    const parsed = parseReportFormula(next);
    if (!parsed.ok) {
      toast({
        title: 'Invalid formula',
        description: parsed.error,
        variant: 'destructive',
      });
      return false;
    }
    setFormulaDraft(next);
    setFormulaApplied(next);
    setAdvancedOpen(true);
    return true;
  }, [formulaDraft, toast]);

  const clearFormula = useCallback(() => {
    setFormulaDraft('');
    setFormulaApplied('');
    setFormulaCheckMsg(null);
  }, []);

  const openFormulaWorkshop = useCallback(() => {
    setFormulaDraft(formulaApplied);
    setFormulaCheckMsg(null);
    setFormulaFocusField(STOCK_FORMULA_FIELD_DEFS[0] ?? null);
    setFormulaOpHint(null);
    setFormulaOpen(true);
    window.requestAnimationFrame(() => formulaTaRef.current?.focus());
  }, [formulaApplied]);

  const insertFormulaToken = useCallback((token: string) => {
    const el = formulaTaRef.current;
    setFormulaCheckMsg(null);
    if (!el) {
      setFormulaDraft((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? formulaDraft.length;
    const end = el.selectionEnd ?? start;
    const next = formulaDraft.slice(0, start) + token + formulaDraft.slice(end);
    setFormulaDraft(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const emptyQuotes = token.indexOf('""');
      if (emptyQuotes >= 0) {
        const caret = start + emptyQuotes + 1;
        el.setSelectionRange(caret, caret);
      } else {
        const caret = start + token.length;
        el.setSelectionRange(caret, caret);
      }
    });
  }, [formulaDraft]);

  const insertFormulaField = useCallback(
    (field: FormulaFieldDef) => {
      setFormulaFocusField(field);
      setFormulaOpHint(null);
      insertFormulaToken(field.id);
    },
    [insertFormulaToken]
  );

  const applyFormulaPreset = useCallback(
    (formula: string) => {
      setFormulaDraft(formula);
      setFormulaCheckMsg(null);
      setFormulaOpHint(null);
      window.requestAnimationFrame(() => {
        const el = formulaTaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(formula.length, formula.length);
      });
    },
    []
  );

  const checkFormula = useCallback(() => {
    const next = formulaDraft.trim();
    if (!next) {
      setFormulaCheckMsg('Formula is empty (all records).');
      return;
    }
    const parsed = parseReportFormula(next);
    if (!parsed.ok) {
      setFormulaCheckMsg(parsed.error);
      return;
    }
    setFormulaCheckMsg('No errors found.');
  }, [formulaDraft]);

  const acceptFormulaWorkshop = useCallback(() => {
    const next = formulaDraft.trim();
    if (!next) {
      clearFormula();
      setFormulaOpen(false);
      return;
    }
    if (applyFormula(next)) {
      setFormulaCheckMsg(null);
      setFormulaOpen(false);
    } else {
      const parsed = parseReportFormula(next);
      if (!parsed.ok) setFormulaCheckMsg(parsed.error);
    }
  }, [formulaDraft, applyFormula, clearFormula]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return productCatalog.slice(0, 50);
    return productCatalog
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q)
      )
      .slice(0, 50);
  }, [productCatalog, productSearch]);

  const loadLedger = useCallback(async () => {
    if (!selectedProductId) {
      setLedger(null);
      return;
    }
    setLedgerLoading(true);
    try {
      const res = (await api.getStockLedger({
        productId: selectedProductId,
        from: ledgerFrom || undefined,
        to: ledgerTo || undefined,
        tz: timezone,
      })) as LedgerData;
      setLedger(res);
    } catch (error: unknown) {
      toast({
        title: 'Failed to load stock ledger',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLedgerLoading(false);
    }
  }, [selectedProductId, ledgerFrom, ledgerTo, timezone, toast]);

  useEffect(() => {
    if (mode === 'ledger') void loadLedger();
  }, [mode, loadLedger]);

  const loadExpiryLoss = useCallback(async () => {
    setExpiryLossLoading(true);
    try {
      const res = (await api.getExpiryLossReport({
        from: expiryLossFrom || undefined,
        to: expiryLossTo || undefined,
        source: expiryLossSource,
        tz: timezone,
      })) as ExpiryLossData;
      setExpiryLoss(res);
    } catch (error: unknown) {
      toast({
        title: 'Failed to load expiry loss report',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
      setExpiryLoss(null);
    } finally {
      setExpiryLossLoading(false);
    }
  }, [expiryLossFrom, expiryLossTo, expiryLossSource, timezone, toast]);

  useEffect(() => {
    if (mode === 'expiryLoss') void loadExpiryLoss();
  }, [mode, loadExpiryLoss]);

  const filteredTotals = useMemo(() => {
    return filteredInventory.reduce(
      (acc, r) => {
        acc.qty += baseStockQty(r);
        acc.stockValue += Number(r.stockValue) || 0;
        acc.retailValue += Number(r.retailValue) || 0;
        return acc;
      },
      { qty: 0, stockValue: 0, retailValue: 0 }
    );
  }, [filteredInventory]);

  const inventoryIsFiltered = useMemo(
    () =>
      Boolean(
        inventorySearch.trim() ||
          categoryFilter.length ||
          companyFilter.length ||
          supplierFilter.length ||
          locationFilter.length ||
          formulaApplied.trim() ||
          (data && filteredInventory.length !== data.count)
      ),
    [
      inventorySearch,
      categoryFilter.length,
      companyFilter.length,
      supplierFilter.length,
      locationFilter.length,
      formulaApplied,
      data,
      filteredInventory.length,
    ]
  );

  const reportBase = useMemo(
    () => ({
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      shopAddress: settings?.address || null,
      shopPhone: settings?.phone || null,
      shopEmail: settings?.email || null,
      logoUrl,
      edition: shopType,
      printedAt: formatStockReportDate(new Date(), true),
      orientation: pageOrientation,
    }),
    [
      settings?.companyName,
      settings?.address,
      settings?.phone,
      settings?.email,
      shopType,
      logoUrl,
      pageOrientation,
    ]
  );

  const inventoryReportPayload = useMemo((): JsreportTablePayload | null => {
    if (!data) return null;
    const show = new Set(visibleCols);
    const colMeta: {
      key: InventoryColKey;
      label: string;
      align?: 'left' | 'right';
      hug?: boolean;
      emphasis?: 'danger';
    }[] = [
      { key: 'name', label: 'Item' },
      { key: 'sku', label: 'SKU', hug: true },
      { key: 'category', label: 'Category', hug: true },
      { key: 'company', label: 'Company', hug: true },
      { key: 'supplier', label: 'Supplier', hug: true },
      { key: 'stock', label: 'Qty', align: 'right', hug: true },
      { key: 'packSize', label: 'Pack', align: 'right', hug: true },
      { key: 'reorderLevel', label: 'Min (packs)', align: 'right', hug: true },
      { key: 'stockRequired', label: 'Required (packs)', align: 'right', hug: true, emphasis: 'danger' },
      { key: 'unit', label: 'Unit', hug: true },
      { key: 'location', label: 'Loc', hug: true },
      { key: 'batchNo', label: 'Batch', hug: true },
      { key: 'expiry', label: 'Expiry', hug: true },
      { key: 'costPrice', label: 'Cost', align: 'right', hug: true },
      { key: 'sellingPrice', label: 'Retail', align: 'right', hug: true },
      { key: 'stockValue', label: 'Stock val', align: 'right', hug: true },
      { key: 'retailValue', label: 'Retail val', align: 'right', hug: true },
      { key: 'barcode', label: 'Barcode', hug: true },
      { key: 'lastSale', label: 'Last sale', hug: true },
      { key: 'idleDays', label: 'Idle days', align: 'right', hug: true, emphasis: 'danger' },
      { key: 'status', label: 'Status', hug: true },
    ];
    const hideGroupKey: InventoryColKey | null =
      groupBy === 'none' ? null : groupBy === 'supplier' ? 'supplier' : groupBy;
    const cols = pickReportColumns(colMeta, show, (c) => {
        if (hideGroupKey && c.key === hideGroupKey) return false;
        if ((c.key === 'costPrice' || c.key === 'stockValue') && !canViewCostPrice) return false;
        if ((c.key === 'batchNo' || c.key === 'expiry') && !showBatchExpiry) return false;
        if (c.key === 'supplier' && !showSupplierFilters) return false;
        return true;
      });
    const hasPackItems = filteredInventory.some((r) => (Number(r.unitsPerPack) || 0) > 1);
    const filters = reportAppliedFiltersLine([
      {
        label: 'Report',
        on:
          filter !== 'all'
            ? INVENTORY_REPORTS.find((r) => r.value === filter)?.label || filter
            : '',
      },
      { label: 'No sales', on: filter === 'dead' ? `${deadDays} days` : '' },
      { label: 'Within', on: filter === 'expiring' ? `${expiryDays} days` : '' },
      {
        label: 'View',
        on:
          groupBy === 'location'
            ? 'Location'
            : groupBy === 'company'
              ? 'Company'
              : groupBy === 'supplier'
                ? 'Supplier'
                : '',
      },
      { label: 'Category', on: categoryFilter },
      { label: 'Company', on: companyFilter },
      { label: 'Supplier', on: supplierFilter },
      { label: 'Location', on: locationFilter },
      { label: 'Search', on: inventorySearch },
      { label: 'Formula', on: formulaApplied.trim() },
    ]);
    const grouped =
      groupBy === 'none'
        ? null
        : (() => {
            const map = new Map<string, StockRow[]>();
            for (const r of filteredInventory) {
              const key = inventoryGroupLabel(r, groupBy);
              const list = map.get(key);
              if (list) list.push(r);
              else map.set(key, [r]);
            }
            return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
          })();
    return {
      title: inventoryDocumentTitle(filter, deadDays, expiryDays),
      filters,
      shopName: reportBase.shopName,
      shopAddress: reportBase.shopAddress,
      shopPhone: reportBase.shopPhone,
      shopEmail: reportBase.shopEmail,
      logoUrl: reportBase.logoUrl,
      promo: getReceiptPromoLine(reportBase.edition, 'report'),
      printedAt: reportBase.printedAt,
      timezone,
      kpis: [
        { label: 'Items', value: String(filteredInventory.length) },
        {
          label: 'Retail',
          value: formatMoney(filteredTotals.retailValue),
        },
        ...(canViewCostPrice
          ? [
              {
                label: 'Stock value',
                value: formatMoney(filteredTotals.stockValue),
              },
            ]
          : []),
        ...(inventoryIsFiltered && data
          ? [
              {
                label: 'Catalog',
                value: String(data.count),
                hint: `${formatMoney(data.totals.retailValue)} retail`,
              },
            ]
          : []),
      ],
      columns: grouped ? [] : cols,
      rows: grouped
        ? []
        : withReportSerial(filteredInventory.map((r) => inventoryPrintRow(r, filter))),
      totalsRow: grouped ? undefined : inventoryTotalsRow(filteredInventory, show, canViewCostPrice),
      sections: grouped
        ? grouped.map(([title, rows]) => ({
            ...reportSectionHeading(title),
            columns: cols,
            rows: withReportSerial(rows.map((r) => inventoryPrintRow(r, filter))),
            totalsRow: inventoryTotalsRow(rows, show, canViewCostPrice),
          }))
        : undefined,
      footerNote: hasPackItems
        ? 'Qty = pieces on hand. Pack = pieces per pack. Min / Required = packs to order (for pack items).'
        : undefined,
    };
  }, [
    data,
    filteredInventory,
    filteredTotals,
    filter,
    deadDays,
    expiryDays,
    formulaApplied,
    categoryFilter,
    companyFilter,
    supplierFilter,
    locationFilter,
    groupBy,
    inventorySearch,
    inventoryIsFiltered,
    canViewCostPrice,
    showBatchExpiry,
    showSupplierFilters,
    reportBase,
    formatMoney,
    visibleCols,
    timezone,
  ]);

  const { html: inventoryReportHtml, loading: inventoryReportLoading } = useJsreportHtml(
    mode === 'inventory' ? inventoryReportPayload : null,
    pageOrientation
  );

  const toggleInventoryCol = (key: InventoryColKey) => {
    const def = INVENTORY_COL_DEFS.find((c) => c.key === key);
    if (def?.locked) return;
    setVisibleCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleLedgerCol = (key: LedgerColKey) => {
    const def = LEDGER_COL_DEFS.find((c) => c.key === key);
    if (def?.locked) return;
    setVisibleLedgerCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleExpiryCol = (key: ExpiryLossColKey) => {
    const def = EXPIRY_LOSS_COL_DEFS.find((c) => c.key === key);
    if (def?.locked) return;
    setVisibleExpiryCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const printInventoryReport = useCallback(() => {
    if (!inventoryReportHtml) return;
    const ok = openPrintDocument(
      htmlFromPreview(previewRef.current, inventoryReportHtml),
      titleFromPrintHtml(inventoryReportHtml, 'Stock Report')
    );
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [inventoryReportHtml, toast]);

  const ledgerReportPayload = useMemo((): JsreportTablePayload | null => {
    if (!ledger) return null;
    const show = new Set(visibleLedgerCols);
    const colMeta: {
      key: LedgerColKey;
      label: string;
      align?: 'left' | 'right';
      hug?: boolean;
    }[] = [
      { key: 'type', label: 'Type', hug: true },
      { key: 'ref', label: 'Ref', hug: true },
      { key: 'batch', label: 'Batch', hug: true },
      { key: 'qtyIn', label: 'In', align: 'right', hug: true },
      { key: 'qtyOut', label: 'Out', align: 'right', hug: true },
      { key: 'note', label: 'Note' },
      { ...reportDateColMeta(), hug: true },
      { ...reportDateTimeColMeta(), hug: true },
      { key: 'balance', label: 'Balance', align: 'right', hug: true },
    ];
    const cols = pickReportColumns(colMeta, show, (c) => {
      if (c.key === 'batch' && !showBatchExpiry) return false;
      return true;
    });
    const onHand = formatStockQty({
      ...ledger.product,
      unitsPerPack: (ledger.product as { unitsPerPack?: number }).unitsPerPack,
    } as StockRow);
    const rangeLabel = `${formatStockReportDate(ledgerFrom || null)} → ${formatStockReportDate(ledgerTo || null)}`;
    const qtyInSum = ledger.rows.reduce((s, r) => s + (Number(r.qtyIn) || 0), 0);
    const qtyOutSum = ledger.rows.reduce((s, r) => s + (Number(r.qtyOut) || 0), 0);
    return simpleA4ToJsreport({
      ...reportBase,
      title: 'Stock Ledger',
      period: rangeLabel,
      filters: reportAppliedFiltersLine([
        { label: 'Item', on: ledger.product.name },
        { label: 'SKU', on: ledger.product.sku || '' },
      ]),
      subtitle: `${ledger.product.name} · SKU ${ledger.product.sku || '—'}`,
      tableTitle: 'Movement register',
      kpis: [
        { label: 'Movements', value: String(ledger.rows.length) },
        { label: 'Closing balance', value: String(round3(ledger.closingBalance)) },
        { label: 'On hand now', value: onHand },
      ],
      columns: cols,
      rows: withReportSerial(
        ledger.rows.map((r) => ({
          ...reportTimestampCells(r.at),
          type: TYPE_LABELS[r.type] || r.type,
          ref: r.ref,
          batch: r.batch || '',
          qtyIn: r.qtyIn ? round3(r.qtyIn) : '',
          qtyOut: r.qtyOut ? round3(r.qtyOut) : '',
          balance: round3(r.balance),
          note: r.note || '',
        }))
      ),
      totalsRow: {
        sn: '',
        date: 'Total',
        dateTime: '',
        type: '',
        ref: '',
        batch: '',
        qtyIn: qtyInSum ? round3(qtyInSum) : '',
        qtyOut: qtyOutSum ? round3(qtyOutSum) : '',
        balance: round3(ledger.closingBalance),
        note: '',
      },
    });
  }, [ledger, ledgerFrom, ledgerTo, reportBase, visibleLedgerCols, showBatchExpiry]);

  const { html: ledgerReportHtml, loading: ledgerReportLoading } = useJsreportHtml(
    mode === 'ledger' ? ledgerReportPayload : null,
    pageOrientation
  );

  const printLedgerReport = useCallback(() => {
    if (!ledgerReportHtml) return;
    const ok = openPrintDocument(
      htmlFromPreview(previewRef.current, ledgerReportHtml),
      titleFromPrintHtml(ledgerReportHtml, 'Stock Ledger')
    );
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [ledgerReportHtml, toast]);

  const exportLedgerCsv = useCallback(() => {
    if (!ledger?.rows?.length) return;
    const n = downloadCsv(
      `stock-ledger-${ledger.product.sku || 'item'}-${todayCsvStamp()}.csv`,
      [
        { key: 'date', label: 'Date' },
        { key: 'type', label: 'Type' },
        { key: 'ref', label: 'Ref' },
        { key: 'batch', label: 'Batch' },
        { key: 'qtyIn', label: 'In' },
        { key: 'qtyOut', label: 'Out' },
        { key: 'balance', label: 'Balance' },
        { key: 'note', label: 'Note' },
      ],
      ledger.rows.map((r) => ({
        date: formatStockFullDate(r.at),
        type: TYPE_LABELS[r.type] || r.type,
        ref: r.ref,
        batch: r.batch || '',
        qtyIn: r.qtyIn ? round3(r.qtyIn) : 0,
        qtyOut: r.qtyOut ? round3(r.qtyOut) : 0,
        balance: round3(r.balance),
        note: r.note || '',
      }))
    );
    toast({ title: 'CSV exported', description: `${n} row(s)` });
  }, [ledger, toast]);

  const expiryLossReportPayload = useMemo((): JsreportTablePayload | null => {
    if (!expiryLoss?.rows?.length) return null;
    const show = new Set(visibleExpiryCols);
    const rangeLabel = `${formatStockReportDate(expiryLossFrom || null)} → ${formatStockReportDate(expiryLossTo || null)}`;
    const sourceLabel = EXPIRY_LOSS_SOURCE_LABELS[expiryLossSource] || 'All events';
    const colMeta: {
      key: ExpiryLossColKey;
      label: string;
      align?: 'left' | 'right';
      hug?: boolean;
    }[] = [
      { key: 'type', label: 'Type', hug: true },
      { key: 'ref', label: 'Ref', hug: true },
      { key: 'item', label: 'Item' },
      { key: 'location', label: 'Loc', hug: true },
      { key: 'batch', label: 'Batch', hug: true },
      { key: 'expiry', label: 'Expiry', hug: true },
      { key: 'qty', label: 'Qty', align: 'right', hug: true },
      { key: 'supplier', label: 'Supplier', hug: true },
      { ...reportDateColMeta(), hug: true },
      { ...reportDateTimeColMeta(), hug: true },
      { key: 'value', label: 'Value', align: 'right', hug: true },
    ];
    const cols = pickReportColumns(colMeta, show, (c) => {
      if (c.key === 'value' && !canViewCostPrice) return false;
      return true;
    });

    const totalsRow: Record<string, string | number> = {
      sn: '',
      date: 'Total',
      dateTime: '',
      type: '',
      ref: '',
      item: `${expiryLoss.totals.rowCount} events`,
      location: '',
      batch: '',
      expiry: '',
      qty: '',
      supplier: '',
    };
    if (canViewCostPrice) {
      totalsRow.value = formatAmount(
        (Number(expiryLoss.totals.disposalLoss) || 0) +
          (Number(expiryLoss.totals.returnValue) || 0) +
          (Number(expiryLoss.totals.onShelfValue) || 0)
      );
    }

    const onShelfQty = Math.round((Number(expiryLoss.totals.onShelfQty) || 0) * 100) / 100;
    const onShelfValue = Number(expiryLoss.totals.onShelfValue) || 0;

    return simpleA4ToJsreport({
      ...reportBase,
      title: 'Expiry Loss Report',
      period: rangeLabel,
      filters: reportAppliedFiltersLine([
        { label: 'Source', on: expiryLossSource !== 'all' ? sourceLabel : '' },
      ]),
      subtitle: sourceLabel !== 'All events' ? sourceLabel : undefined,
      tableTitle: sourceLabel,
      kpis: [
        { label: 'Events', value: String(expiryLoss.totals.rowCount) },
        {
          label: 'On shelf',
          value: canViewCostPrice ? formatMoney(onShelfValue) : String(onShelfQty),
          hint: canViewCostPrice ? `${onShelfQty} pcs` : undefined,
        },
        {
          label: 'Disposed',
          value: canViewCostPrice ? formatMoney(expiryLoss.totals.disposalLoss) : String(
              Math.round(expiryLoss.totals.disposalQty * 100) / 100
            ),
          hint: canViewCostPrice
            ? `${Math.round(expiryLoss.totals.disposalQty * 100) / 100} pcs`
            : undefined,
        },
        {
          label: 'Returned',
          value: canViewCostPrice ? formatMoney(expiryLoss.totals.returnValue) : String(
              Math.round(expiryLoss.totals.returnQty * 100) / 100
            ),
          hint: canViewCostPrice
            ? `${Math.round(expiryLoss.totals.returnQty * 100) / 100} pcs`
            : undefined,
        },
      ],
      columns: cols,
      rows: withReportSerial(
        expiryLoss.rows.map((r) => ({
          ...reportTimestampCells(r.date),
          type: expiryLossTypeLabel(r.source),
          ref: r.ref,
          item: r.productName,
          location: r.location || '—',
          batch: r.batchNo || '—',
          expiry: r.expiryDate ? formatStockReportDate(r.expiryDate) : '—',
          qty: formatExpiryLossQty(r),
          value: canViewCostPrice ? formatAmount(r.value) : '',
          supplier: r.supplierName || '—',
        }))
      ),
      totalsRow,
      footerNote:
        'On-shelf is current expired stock (not limited by the date range). Dispose to write off.',
    });
  }, [
    expiryLoss,
    expiryLossFrom,
    expiryLossTo,
    expiryLossSource,
    canViewCostPrice,
    reportBase,
    formatMoney,
    visibleExpiryCols,
  ]);

  const { html: expiryLossReportHtml, loading: expiryLossReportRenderLoading } =
    useJsreportHtml(mode === 'expiryLoss' ? expiryLossReportPayload : null, pageOrientation);

  const printExpiryLossReport = useCallback(() => {
    if (!expiryLossReportHtml) return;
    const ok = openPrintDocument(
      htmlFromPreview(previewRef.current, expiryLossReportHtml),
      titleFromPrintHtml(expiryLossReportHtml, 'Expiry Loss Report')
    );
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [expiryLossReportHtml, toast]);

  const exportExpiryLossCsv = useCallback(() => {
    const rows = expiryLoss?.rows || [];
    if (!rows.length) return;
    const n = downloadCsv(
      `expiry-loss-${todayCsvStamp()}.csv`,
      [
        { key: 'date', label: 'Date' },
        { key: 'source', label: 'Type' },
        { key: 'ref', label: 'Ref' },
        { key: 'productName', label: 'Item' },
        { key: 'location', label: 'Loc' },
        { key: 'batchNo', label: 'Batch' },
        { key: 'expiryDate', label: 'Expiry' },
        { key: 'qty', label: 'Qty' },
        ...(canViewCostPrice
          ? [
              { key: 'unitCost', label: 'Unit cost' },
              { key: 'value', label: 'Value' },
            ]
          : []),
        { key: 'supplierName', label: 'Supplier' },
        { key: 'notes', label: 'Notes' },
      ],
      rows.map((r) => ({
        date: formatStockFullDate(r.date),
        source: expiryLossTypeLabel(r.source),
        ref: r.ref,
        productName: r.productName,
        location: r.location || '',
        batchNo: r.batchNo || '',
        expiryDate: r.expiryDate ? formatStockFullDate(r.expiryDate) : '',
        qty: formatExpiryLossQty(r),
        unitCost: canViewCostPrice ? r.unitCost : '',
        value: canViewCostPrice ? r.value : '',
        supplierName: r.supplierName || '',
        notes: r.notes || '',
      }))
    );
    toast({ title: 'CSV exported', description: `${n} row(s)` });
  }, [expiryLoss, canViewCostPrice, toast]);

  const activeReportHtml =
    mode === 'ledger'
      ? ledgerReportHtml
      : mode === 'expiryLoss'
        ? expiryLossReportHtml
        : inventoryReportHtml;

  const exportInventoryCsv = useCallback(() => {
    const n = downloadCsv(
      `stock-inventory-${todayCsvStamp()}.csv`,
      [
        { key: 'sku', label: 'SKU' },
        { key: 'name', label: 'Name' },
        { key: 'category', label: 'Category' },
        { key: 'company', label: 'Company' },
        ...(showSupplierFilters ? [{ key: 'supplier', label: 'Supplier' }] : []),
        { key: 'stock', label: 'Qty' },
        { key: 'packSize', label: 'Pack' },
        { key: 'reorderLevel', label: 'Min (packs)' },
        { key: 'stockRequired', label: 'Required (packs)' },
        { key: 'location', label: 'Loc' },
        { key: 'lastSale', label: 'Last sale' },
        { key: 'idleDays', label: 'Idle days' },
        { key: 'sellingPrice', label: 'Retail' },
        { key: 'retailValue', label: 'Retail val' },
        ...(showBatchExpiry ? [{ key: 'batchNo', label: 'Batch' }] : []),
        ...(showBatchExpiry ? [{ key: 'expiry', label: 'Expiry' }] : []),
        { key: 'status', label: 'Status' },
        ...(canViewCostPrice
          ? [
              { key: 'costPrice', label: 'Cost' },
              { key: 'stockValue', label: 'Stock val' },
            ]
          : []),
      ],
      filteredInventory.map((r) => ({
        sku: r.sku || '',
        name: r.name,
        category: r.category || '',
        company: r.company || '',
        supplier: r.supplierName || '',
        stock: formatStockQty(r),
        packSize: Number(r.unitsPerPack) > 1 ? r.unitsPerPack : '',
        reorderLevel: r.reorderLevel ?? '',
        stockRequired: stockRequiredQty(r),
        location: r.location || '',
        lastSale: r.lastSaleDate ? formatStockFullDate(r.lastSaleDate) : '',
        idleDays: r.idleDays ?? '',
        sellingPrice: r.sellingPrice ?? '',
        retailValue: r.retailValue ?? '',
        batchNo: r.batchNo || '',
        expiry: r.expiryDate ? formatStockFullDate(r.expiryDate) : '',
        status: stockStatus(r, filter),
        costPrice: r.costPrice ?? '',
        stockValue: r.stockValue ?? (r.stock || 0) * (r.costPrice || 0),
      }))
    );
    toast({ title: 'CSV exported', description: `${n} item(s)` });
  }, [filteredInventory, filter, showBatchExpiry, canViewCostPrice, showSupplierFilters, toast]);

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

  const closePreviewFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery('');
    previewRef.current?.clearFind();
    setFindInfo({ matchCount: 0, activeIndex: 0 });
  }, []);

  const openPreviewFind = useCallback(() => {
    setFindOpen(true);
    window.requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, []);

  const switchMode = useCallback(
    (next: Mode) => {
      if (next === mode) return;
      closePreviewFind();
      setPreviewZoom(1);
      setPreviewPages({ currentPage: 1, totalPages: 1 });
      setMode(next);
    },
    [mode, closePreviewFind]
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!findOpen) return;
      runPreviewFind(findQuery);
    }, 120);
    return () => window.clearTimeout(t);
  }, [findQuery, activeReportHtml, findOpen, runPreviewFind]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mode !== 'inventory' && mode !== 'ledger' && mode !== 'expiryLoss') return;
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
  }, [mode, findOpen, openPreviewFind, closePreviewFind]);

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Stock Report"
        icon={Boxes}
        className="pb-1.5"
        actions={
          <>
            <div className="flex overflow-hidden rounded-md border">
              <Button
                type="button"
                size="sm"
                variant={mode === 'inventory' ? 'default' : 'ghost'}
                className="h-7 rounded-none px-2.5 text-xs"
                onClick={() => switchMode('inventory')}
              >
                Inventory
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === 'ledger' ? 'default' : 'ghost'}
                className="h-7 rounded-none px-2.5 text-xs"
                onClick={() => switchMode('ledger')}
              >
                Ledger
              </Button>
              {showBatchExpiry && (
                <Button
                  type="button"
                  size="sm"
                  variant={mode === 'expiryLoss' ? 'default' : 'ghost'}
                  className="h-7 rounded-none px-2.5 text-xs"
                  onClick={() => switchMode('expiryLoss')}
                >
                  Expiry loss
                </Button>
              )}
            </div>
          </>
        }
      />

      {mode === 'inventory' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
          <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[300px_1fr]">
            <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
              <ReportStudioAsideHeader />
              <ReportStudioAsideScroll>
              <ReportStudioFilterSection>
                <ReportFilterField label="Report">
                  <Select value={filter} onValueChange={applyInventoryFilter}>
                    <SelectTrigger className={reportFilterInputClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={reportFilterSelectContentClass}>
                      {INVENTORY_REPORTS.filter((r) => !r.expiry || showBatchExpiry).map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </ReportFilterField>
                {(filter === 'dead' || filter === 'expiring') && (
                  <ReportFilterField
                    label={filter === 'dead' ? 'No sales (days)' : 'Within (days)'}
                  >
                    <Input
                      type="number"
                      min={1}
                      max={3650}
                      value={filter === 'dead' ? deadDays : expiryDays}
                      onChange={(e) => {
                        const fallback = filter === 'dead' ? 90 : configuredExpiryDays;
                        const n = parseDaysParam(e.target.value, fallback);
                        if (filter === 'dead') {
                          setDeadDays(n);
                          setSearchParams({ filter: 'dead', deadDays: String(n) }, { replace: true });
                        } else {
                          setExpiryDays(n);
                          setSearchParams(
                            { filter: 'expiring', expiryDays: String(n) },
                            { replace: true }
                          );
                        }
                      }}
                      className={reportFilterInputClass}
                    />
                  </ReportFilterField>
                )}
                <ReportFilterField label="View">
                  <Select
                    value={groupBy}
                    onValueChange={(v) => setGroupBy(v as InventoryGroupBy)}
                  >
                    <SelectTrigger className={reportFilterInputClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={reportFilterSelectContentClass}>
                      <SelectItem value="none">All</SelectItem>
                      <SelectItem value="location">Location</SelectItem>
                      <SelectItem value="company">Company</SelectItem>
                      {showSupplierFilters ? (
                        <SelectItem value="supplier">Supplier</SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                </ReportFilterField>
                <ReportMultiFilter
                  label="Company"
                  options={companies}
                  selected={companyFilter}
                  onChange={setCompanyFilter}
                />
                {showSupplierFilters ? (
                  <ReportMultiFilter
                    label="Supplier"
                    options={suppliers}
                    selected={supplierFilter}
                    onChange={setSupplierFilter}
                  />
                ) : null}
                <ReportMultiFilter
                  label="Location"
                  options={locations}
                  selected={locationFilter}
                  onChange={setLocationFilter}
                />
                <ReportMultiFilter
                  label="Category"
                  options={categories}
                  selected={categoryFilter}
                  onChange={setCategoryFilter}
                />

                <ReportFilterField label="Search" htmlFor="inventorySearch">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="inventorySearch"
                      value={inventorySearch}
                      onChange={(e) => setInventorySearch(e.target.value)}
                      placeholder="Name, SKU, barcode…"
                      className={reportFilterSearchInputClass}
                    />
                  </div>
                </ReportFilterField>

                <p className="border-t border-border/50 pt-2.5 text-xs leading-snug text-muted-foreground">
                  Click a preview row to open that item's stock ledger.
                </p>

                <Collapsible open={columnsOpen} onOpenChange={setColumnsOpen}>
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between border-t border-border/50 pt-2.5 text-left text-xs text-muted-foreground hover:text-foreground"
                    >
                      <span>
                        Columns
                        <span className="tabular-nums">
                          {` · ${visibleCols.length}`}
                        </span>
                      </span>
                      <ChevronDown
                        className={cn('h-3.5 w-3.5 shrink-0 transition-transform', columnsOpen && 'rotate-180')}
                      />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-2">
                      {INVENTORY_COL_DEFS.filter((c) => {
                        if ((c.key === 'costPrice' || c.key === 'stockValue') && !canViewCostPrice) {
                          return false;
                        }
                        if ((c.key === 'batchNo' || c.key === 'expiry') && !showBatchExpiry) {
                          return false;
                        }
                        if (c.key === 'supplier' && !showSupplierFilters) return false;
                        return true;
                      }).map((c) => (
                        <label
                          key={c.key}
                          className={cn(
                            'flex items-center gap-1.5 text-xs',
                            c.locked ? 'opacity-70' : 'cursor-pointer'
                          )}
                        >
                          <Checkbox
                            checked={visibleCols.includes(c.key)}
                            disabled={c.locked}
                            onCheckedChange={() => toggleInventoryCol(c.key)}
                            className="h-3.5 w-3.5"
                          />
                          {c.label}
                        </label>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>

                <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between border-t border-border/50 pt-2.5 text-left text-xs text-muted-foreground hover:text-foreground"
                    >
                      <span>
                        Advanced
                        {formulaApplied.trim() ? ' · formula on' : ''}
                      </span>
                      <ChevronDown
                        className={cn('h-3.5 w-3.5 shrink-0 transition-transform', advancedOpen && 'rotate-180')}
                      />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="pt-2">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className={reportFilterLabelClass}>Formula</span>
                        {formulaApplied.trim() ? (
                          <button
                            type="button"
                            className="text-xs font-normal text-muted-foreground hover:text-foreground"
                            onClick={clearFormula}
                          >
                            Clear
                          </button>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={openFormulaWorkshop}
                        className={cn(
                          'flex w-full items-start gap-2 rounded-md border border-input bg-background px-2 py-1.5 text-left transition-colors',
                          'hover:border-primary/40 hover:bg-primary/[0.03]'
                        )}
                        title="Open Formula Workshop"
                      >
                        <span
                          className={cn(
                            'min-w-0 flex-1 font-mono text-xs leading-snug',
                            formulaApplied.trim() ? 'text-foreground' : 'text-muted-foreground'
                          )}
                        >
                          {formulaApplied.trim() || 'No formula (all records)'}
                        </span>
                        <SquarePen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      </button>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </ReportStudioFilterSection>
              </ReportStudioAsideScroll>
            </aside>

            <section className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-neutral-200/70 dark:bg-neutral-950/50">
              <div className="grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 bg-card px-2">
                {/* Left spacer — keeps page controls centered */}
                <div className="min-w-0" />

                {/* Center — page */}
                <ReportPreviewPageNav
                  currentPage={previewPages.currentPage}
                  totalPages={previewPages.totalPages}
                  disabled={!data}
                  onPrev={() => scrollPreviewPage(previewPages.currentPage - 1)}
                  onNext={() => scrollPreviewPage(previewPages.currentPage + 1)}
                  onGoToPage={scrollPreviewPage}
                />

                {/* Right — actions */}
                <div className="flex min-w-0 items-center justify-end gap-0.5">
                  <ReportOrientationToggle
                    value={pageOrientation}
                    onChange={setPageOrientation}
                    disabled={!inventoryReportHtml}
                  />
                  <div className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn('h-7 w-7 px-0', findOpen && 'bg-muted')}
                    disabled={!inventoryReportHtml}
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
                    disabled={!inventoryReportHtml}
                    onClick={printInventoryReport}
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
                        disabled={!filteredInventory.length}
                        onClick={() => {
                          exportInventoryCsv();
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
                    onClick={() => {
                      void loadInventory();
                      void loadStockInsights();
                    }}
                    title="Refresh"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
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
                {loading || inventoryReportLoading ? (
                  <div className="flex h-full items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : inventoryReportHtml ? (
                  <PrintPreviewFrame
                    ref={previewRef}
                    html={inventoryReportHtml}
                    variant="a4"
                    orientation={pageOrientation}
                    scale={previewZoom}
                    onPageInfo={setPreviewPages}
                    onTableRowClick={(cells) => {
                      const hit = filteredInventory.find(
                        (r) =>
                          (r.sku && cells.includes(r.sku)) ||
                          (r.name && cells.includes(r.name))
                      );
                      if (!hit) return;
                      setSelectedProductId(hit.id);
                      switchMode('ledger');
                    }}
                    className="h-full min-h-0 rounded-sm bg-transparent"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    No rows match filter
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {mode === 'ledger' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
          <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[300px_1fr]">
            <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
              <ReportStudioAsideHeader />
              <ReportStudioAsideScroll>
                <ReportStudioFilterSection>
                  <ReportPeriodSelect
                    idPrefix="ledger"
                    preset={ledgerPeriod.preset}
                    onPresetChange={ledgerPeriod.setPreset}
                    customStart={ledgerPeriod.customStart}
                    customEnd={ledgerPeriod.customEnd}
                    onCustomStartChange={ledgerPeriod.setCustomStart}
                    onCustomEndChange={ledgerPeriod.setCustomEnd}
                  />
                  <ReportFilterField label="Product" htmlFor="ledgerProductSearch">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="ledgerProductSearch"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Name, SKU, barcode…"
                        className={reportFilterSearchInputClass}
                      />
                    </div>
                  </ReportFilterField>
                  <ReportFilterField label={REPORT_COLUMN_FILTER_LABEL} divided>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                      {LEDGER_COL_DEFS.filter((c) => c.key !== 'batch' || showBatchExpiry).map((c) => (
                        <label
                          key={c.key}
                          className={cn(
                            'flex items-center gap-1.5 text-xs',
                            c.locked ? 'opacity-70' : 'cursor-pointer'
                          )}
                        >
                          <Checkbox
                            checked={visibleLedgerCols.includes(c.key)}
                            disabled={c.locked}
                            onCheckedChange={() => toggleLedgerCol(c.key)}
                            className="h-3.5 w-3.5"
                          />
                          {c.label}
                        </label>
                      ))}
                    </div>
                  </ReportFilterField>
                </ReportStudioFilterSection>

                <ReportStudioAsideSubheader title="Products" />
                <div className="min-h-0">
                  {!filteredProducts.length ? (
                    <p className="p-3 text-center text-xs text-muted-foreground">No products match.</p>
                  ) : (
                    <ul>
                      {filteredProducts.map((p) => (
                        <li key={p.id}>
                          <button
                            type="button"
                            className={cn(
                              'w-full border-b border-border/40 px-2.5 py-1.5 text-left transition-colors',
                              selectedProductId === p.id
                                ? 'bg-primary/10'
                                : 'hover:bg-muted/50'
                            )}
                            onClick={() => setSelectedProductId(p.id)}
                          >
                            <div className="truncate text-xs font-medium leading-snug">{p.name}</div>
                            <div className="truncate font-mono text-xs text-muted-foreground">
                              {p.sku || '—'} · Qty {formatStockQty(p)}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </ReportStudioAsideScroll>
            </aside>

            <section className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-neutral-200/70 dark:bg-neutral-950/50">
              <div className="grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 bg-card px-2">
                <div className="flex min-w-0 items-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 shrink-0 gap-0.5 px-1.5 text-xs"
                    onClick={() => switchMode('inventory')}
                    title="Back to inventory"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Back
                  </Button>
                </div>
                <ReportPreviewPageNav
                  currentPage={previewPages.currentPage}
                  totalPages={previewPages.totalPages}
                  disabled={!ledger}
                  onPrev={() => scrollPreviewPage(previewPages.currentPage - 1)}
                  onNext={() => scrollPreviewPage(previewPages.currentPage + 1)}
                  onGoToPage={scrollPreviewPage}
                />

                <div className="flex min-w-0 items-center justify-end gap-0.5">
                  <ReportOrientationToggle
                    value={pageOrientation}
                    onChange={setPageOrientation}
                    disabled={!ledgerReportHtml}
                  />
                  <div className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn('h-7 w-7 px-0', findOpen && 'bg-muted')}
                    disabled={!ledgerReportHtml}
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
                    disabled={!ledgerReportHtml}
                    onClick={printLedgerReport}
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
                        disabled={!ledger?.rows?.length}
                        onClick={() => {
                          exportLedgerCsv();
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
                    disabled={!selectedProductId || ledgerLoading}
                    onClick={() => void loadLedger()}
                    title="Refresh"
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', ledgerLoading && 'animate-spin')} />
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
                {ledgerLoading || ledgerReportLoading ? (
                  <div className="flex h-full items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : !selectedProductId ? (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    Select a product to view the ledger
                  </div>
                ) : ledgerReportHtml ? (
                  <PrintPreviewFrame
                    ref={previewRef}
                    html={ledgerReportHtml}
                    variant="a4"
                    orientation={pageOrientation}
                    scale={previewZoom}
                    onPageInfo={setPreviewPages}
                    className="h-full min-h-0 rounded-sm bg-transparent"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    No movements in range
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {mode === 'expiryLoss' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
          <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[300px_1fr]">
            <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
              <ReportStudioAsideHeader />
              <ReportStudioAsideScroll>
              <ReportStudioFilterSection>
                <ReportPeriodSelect
                  idPrefix="expiryLoss"
                  preset={expiryLossPeriod.preset}
                  onPresetChange={expiryLossPeriod.setPreset}
                  customStart={expiryLossPeriod.customStart}
                  customEnd={expiryLossPeriod.customEnd}
                  onCustomStartChange={expiryLossPeriod.setCustomStart}
                  onCustomEndChange={expiryLossPeriod.setCustomEnd}
                />
                <ReportFilterField label="Event type">
                  <Select
                    value={expiryLossSource}
                    onValueChange={(v) =>
                      setExpiryLossSource(
                        v as 'all' | 'on_shelf' | 'disposal' | 'supplier_return'
                      )
                    }
                  >
                    <SelectTrigger className={reportFilterInputClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={reportFilterSelectContentClass}>
                      <SelectItem value="all">{EXPIRY_LOSS_SOURCE_LABELS.all}</SelectItem>
                      <SelectItem value="on_shelf">{EXPIRY_LOSS_SOURCE_LABELS.on_shelf}</SelectItem>
                      <SelectItem value="disposal">{EXPIRY_LOSS_SOURCE_LABELS.disposal}</SelectItem>
                      <SelectItem value="supplier_return">
                        {EXPIRY_LOSS_SOURCE_LABELS.supplier_return}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </ReportFilterField>
                <ReportFilterField label={REPORT_COLUMN_FILTER_LABEL} divided>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                    {EXPIRY_LOSS_COL_DEFS.filter((c) => {
                      if (c.key === 'value' && !canViewCostPrice) return false;
                      return true;
                    }).map((c) => (
                      <label
                        key={c.key}
                        className={cn(
                          'flex items-center gap-1.5 text-xs',
                          c.locked ? 'opacity-70' : 'cursor-pointer'
                        )}
                      >
                        <Checkbox
                          checked={visibleExpiryCols.includes(c.key)}
                          disabled={c.locked}
                          onCheckedChange={() => toggleExpiryCol(c.key)}
                          className="h-3.5 w-3.5"
                        />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </ReportFilterField>
                <p className="border-t border-border/50 pt-2.5 text-xs font-normal leading-snug text-muted-foreground">
                  Expired stock still on the shelf, write-offs after Dispose, and supplier
                  returns. On-shelf rows ignore the date range.
                </p>
              </ReportStudioFilterSection>
              </ReportStudioAsideScroll>
            </aside>

            <section className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-neutral-200/70 dark:bg-neutral-950/50">
              <div className="grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 bg-card px-2">
                <div className="min-w-0" />
                <ReportPreviewPageNav
                  currentPage={previewPages.currentPage}
                  totalPages={previewPages.totalPages}
                  disabled={!expiryLoss}
                  onPrev={() => scrollPreviewPage(previewPages.currentPage - 1)}
                  onNext={() => scrollPreviewPage(previewPages.currentPage + 1)}
                  onGoToPage={scrollPreviewPage}
                />

                <div className="flex min-w-0 items-center justify-end gap-0.5">
                  <ReportOrientationToggle
                    value={pageOrientation}
                    onChange={setPageOrientation}
                    disabled={!expiryLossReportHtml}
                  />
                  <div className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn('h-7 w-7 px-0', findOpen && 'bg-muted')}
                    disabled={!expiryLossReportHtml}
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
                    disabled={!expiryLossReportHtml}
                    onClick={printExpiryLossReport}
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
                        disabled={!expiryLoss?.rows?.length}
                        onClick={() => {
                          exportExpiryLossCsv();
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
                    disabled={expiryLossLoading}
                    onClick={() => void loadExpiryLoss()}
                    title="Refresh"
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', expiryLossLoading && 'animate-spin')} />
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
                {expiryLossLoading || expiryLossReportRenderLoading ? (
                  <div className="flex h-full items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : expiryLossReportHtml ? (
                  <PrintPreviewFrame
                    ref={previewRef}
                    html={expiryLossReportHtml}
                    variant="a4"
                    orientation={pageOrientation}
                    scale={previewZoom}
                    onPageInfo={setPreviewPages}
                    className="h-full min-h-0 rounded-sm bg-transparent"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    {expiryLossSource === 'on_shelf'
                      ? 'No expired stock on the shelf'
                      : expiryLossSource === 'disposal'
                        ? 'No expired disposals in this period'
                        : expiryLossSource === 'supplier_return'
                          ? 'No supplier returns in this period'
                          : 'No expired stock, disposals, or supplier returns'}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      <Dialog
        open={formulaOpen}
        onOpenChange={(open) => {
          if (open) {
            openFormulaWorkshop();
            return;
          }
          setFormulaOpen(false);
          setFormulaDraft(formulaApplied);
          setFormulaCheckMsg(null);
          setFormulaOpHint(null);
        }}
      >
        <DialogContent className="max-w-[720px] gap-0 overflow-hidden p-0 sm:rounded-sm">
          <DialogHeader className="space-y-1 border-b border-border/80 px-4 py-3">
            <DialogTitle className="text-[13px] font-semibold tracking-tight text-foreground">
              Formula Workshop
            </DialogTitle>
            <DialogDescription className="text-[11px] leading-relaxed text-muted-foreground">
              Build a record-selection formula. Select a field for details; double-click to insert at the
              cursor.
            </DialogDescription>
          </DialogHeader>

          <div className="grid min-h-[360px] border-b border-border/80 md:grid-cols-[220px_minmax(0,1fr)]">
            <aside className="flex min-h-0 flex-col border-b border-border/80 bg-muted/15 md:border-b-0 md:border-r">
              <div className="border-b border-border/70 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Report fields
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                {FORMULA_FIELDS_BY_GROUP.map(({ group, fields }) => (
                  <div key={group} className="border-b border-border/50 last:border-b-0">
                    <div className="sticky top-0 z-[1] bg-muted/40 px-3 py-1 text-[10px] font-medium text-muted-foreground">
                      {group}
                    </div>
                    {fields.map((field) => {
                      const active = formulaFocusField?.id === field.id;
                      return (
                        <button
                          key={field.id}
                          type="button"
                          className={cn(
                            'flex w-full items-baseline justify-between gap-2 px-3 py-1 text-left text-[11px] transition-colors',
                            active
                              ? 'bg-primary/10 text-foreground'
                              : 'hover:bg-muted/60 text-foreground/90'
                          )}
                          onClick={() => {
                            setFormulaFocusField(field);
                            setFormulaOpHint(null);
                          }}
                          onDoubleClick={() => insertFormulaField(field)}
                          title={`${field.label} — double-click to insert`}
                        >
                          <span className="truncate">{field.label}</span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {field.id}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </aside>

            <div className="flex min-h-0 flex-col">
              <div className="flex flex-wrap items-center gap-0.5 border-b border-border/70 bg-muted/10 px-2 py-1.5">
                {FORMULA_OPERATORS.map((op) => (
                  <button
                    key={op.label}
                    type="button"
                    className="h-6 min-w-[1.6rem] border border-transparent px-1.5 font-mono text-[11px] text-foreground/90 hover:border-border hover:bg-background"
                    onClick={() => {
                      setFormulaOpHint(op.hint);
                      insertFormulaToken(op.insert);
                    }}
                    title={op.hint}
                  >
                    {op.label}
                  </button>
                ))}
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
                <Label htmlFor="formulaWorkshopEditor" className="text-[10px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                  Formula
                </Label>
                <Textarea
                  id="formulaWorkshopEditor"
                  ref={formulaTaRef}
                  value={formulaDraft}
                  onChange={(e) => {
                    setFormulaDraft(e.target.value);
                    setFormulaCheckMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      acceptFormulaWorkshop();
                    }
                  }}
                  placeholder={'qty > 0 and category = "Syrup"'}
                  className="min-h-[168px] flex-1 resize-none rounded-sm border-border/80 font-mono text-[12px] leading-relaxed shadow-none focus-visible:ring-1"
                  spellCheck={false}
                />

                <div className="space-y-1">
                  <div className="text-[10px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                    Presets
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {STOCK_FORMULA_PRESETS.map((preset) => (
                      <button
                        key={preset.formula}
                        type="button"
                        className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                        onClick={() => applyFormulaPreset(preset.formula)}
                        title={preset.formula}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={cn(
                    'min-h-[1.1rem] text-[11px]',
                    formulaCheckMsg?.toLowerCase().includes('no errors')
                      ? 'text-foreground/80'
                      : formulaCheckMsg
                        ? 'text-destructive'
                        : 'text-muted-foreground'
                  )}
                >
                  {formulaCheckMsg || ' '}
                </div>
              </div>
            </div>
          </div>

          <div className="border-b border-border/80 bg-muted/20 px-4 py-2">
            {formulaOpHint && !formulaFocusField ? (
              <p className="text-xs text-muted-foreground">{formulaOpHint}</p>
            ) : formulaFocusField ? (
              <div className="space-y-0.5">
                <p className="text-[11px] text-foreground">
                  <span className="font-medium">{formulaFocusField.label}</span>
                  <span className="text-muted-foreground"> · </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {formulaFocusField.id}
                  </span>
                  <span className="text-muted-foreground"> · </span>
                  <span className="text-muted-foreground">{formulaFocusField.type}</span>
                </p>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {formulaFocusField.description}
                </p>
                <p className="font-mono text-[10px] text-muted-foreground">
                  e.g. {formulaFocusField.example}
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Select a field on the left to see what it evaluates.
              </p>
            )}
            {formulaOpHint && formulaFocusField ? (
              <p className="mt-1 text-[10px] text-muted-foreground">Operator: {formulaOpHint}</p>
            ) : null}
          </div>

          <DialogFooter className="gap-2 border-0 px-4 py-2.5 sm:justify-between">
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1 rounded-sm" onClick={checkFormula}>
              <Check className="h-3.5 w-3.5" />
              Check
            </Button>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 rounded-sm"
                onClick={() => {
                  setFormulaOpen(false);
                  setFormulaDraft(formulaApplied);
                  setFormulaCheckMsg(null);
                  setFormulaOpHint(null);
                }}
              >
                Cancel
              </Button>
              <Button type="button" size="sm" className="h-8 rounded-sm" onClick={acceptFormulaWorkshop}>
                OK
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
