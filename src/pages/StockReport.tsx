import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
import { Loader2, RefreshCw, Boxes, Download, Printer, ZoomIn, ZoomOut, Check, Maximize2, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Search, X, SquarePen } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { buildSimpleA4TableHtml, titleFromPrintHtml, type PrintPageOrientation } from '@/lib/print';
import { openPrintDocument } from '@/lib/print/utils';
import { PrintPreviewFrame, type PrintPreviewHandle, type PrintPreviewPageInfo, type PrintPreviewFindResult } from '@/components/PrintPreviewFrame';
import { ReportOrientationToggle } from '@/components/ReportOrientationToggle';
import { ReportPreviewPageNav } from '@/components/ReportPreviewPageNav';
import {
  EXPIRY_LOSS_SOURCE_LABELS,
  formatExpiryLossQty,
  type ExpiryLossData,
} from '@/components/stock/ExpiryLossReportPanel';
import type { StockInsights } from '@/lib/stockInsights';
import { cn } from '@/lib/utils';
import { getEditionShopFallback } from '@/lib/branding';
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

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;
type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number] | 'fit';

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
  | 'name'
  | 'sku'
  | 'stock'
  | 'costPrice'
  | 'stockValue'
  | 'sellingPrice'
  | 'retailValue'
  | 'location'
  | 'batchNo'
  | 'expiry'
  | 'status';

const INVENTORY_COL_DEFS: { key: InventoryColKey; label: string; locked?: boolean }[] = [
  { key: 'name', label: 'Item', locked: true },
  { key: 'sku', label: 'SKU' },
  { key: 'stock', label: 'Qty', locked: true },
  { key: 'costPrice', label: 'Cost' },
  { key: 'stockValue', label: 'Stock val' },
  { key: 'sellingPrice', label: 'Retail' },
  { key: 'retailValue', label: 'Retail val' },
  { key: 'location', label: 'Loc' },
  { key: 'batchNo', label: 'Batch' },
  { key: 'expiry', label: 'Expiry' },
  { key: 'status', label: 'Status' },
];

const DEFAULT_VISIBLE_COLS: InventoryColKey[] = [
  'name',
  'sku',
  'stock',
  'costPrice',
  'stockValue',
  'sellingPrice',
  'retailValue',
  'batchNo',
  'expiry',
  'status',
];

const FILTER_LABELS: Record<string, string> = {
  all: 'All items',
  low: 'Low stock',
  out: 'Out of stock',
  expired: 'Expired',
  expiring: 'Expiring soon',
  missingExpiry: 'Missing expiry',
  dead: 'Dead stock',
};

type LedgerColKey = 'at' | 'type' | 'ref' | 'qtyIn' | 'qtyOut' | 'balance' | 'note';

const LEDGER_COL_DEFS: { key: LedgerColKey; label: string; locked?: boolean }[] = [
  { key: 'at', label: 'Date', locked: true },
  { key: 'type', label: 'Type' },
  { key: 'ref', label: 'Ref' },
  { key: 'qtyIn', label: 'In' },
  { key: 'qtyOut', label: 'Out' },
  { key: 'balance', label: 'Balance', locked: true },
  { key: 'note', label: 'Note' },
];

const DEFAULT_VISIBLE_LEDGER_COLS: LedgerColKey[] = LEDGER_COL_DEFS.map((c) => c.key);

type ExpiryLossColKey =
  | 'date'
  | 'type'
  | 'ref'
  | 'item'
  | 'batch'
  | 'expiry'
  | 'qty'
  | 'value'
  | 'supplier';

const EXPIRY_LOSS_COL_DEFS: { key: ExpiryLossColKey; label: string; locked?: boolean }[] = [
  { key: 'date', label: 'Date' },
  { key: 'type', label: 'Type' },
  { key: 'ref', label: 'Ref' },
  { key: 'item', label: 'Item', locked: true },
  { key: 'batch', label: 'Batch' },
  { key: 'expiry', label: 'Expiry' },
  { key: 'qty', label: 'Qty' },
  { key: 'value', label: 'Value' },
  { key: 'supplier', label: 'Supplier' },
];

const DEFAULT_VISIBLE_EXPIRY_COLS: ExpiryLossColKey[] = EXPIRY_LOSS_COL_DEFS.map((c) => c.key);

/** Compact pack/loose qty — e.g. `10P+3L`. */
function formatStockReportQty(strips: number, loose: number, pack: number, unit = 'Pcs'): string {
  const s = Math.max(0, Math.floor(strips));
  const lo = Math.max(0, Math.round(loose * 100) / 100);
  if (pack <= 1) return `${s} ${unit}`.trim();
  if (s > 0 && lo > 0) return `${s}P+${lo}L`;
  if (s > 0) return `${s}P`;
  if (lo > 0) return `${lo}L`;
  return '0';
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

const STOCK_FILTERS = ['all', 'low', 'out', 'expired', 'expiring', 'missingExpiry', 'dead'] as const;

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
  return 'OK';
}

function round3(n: number): number {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

function formatStockQty(r: StockRow): string {
  const strips = Number(r.stock) || 0;
  const loose = Number(r.looseQty) || 0;
  const pack = Number(r.unitsPerPack) || 0;
  if (pack > 1) {
    return formatStockReportQty(strips, loose, pack, r.unit || 'Pcs');
  }
  if (loose > 0) {
    if (strips > 0) return `${strips}P+${loose}L`;
    return `${loose}L`;
  }
  return String(strips);
}

function parseDaysParam(raw: string | null, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(3650, Math.floor(n));
}

export default function StockReport() {
  const { canViewCostPrice } = usePermissions();
  const { formatMoney, showBatchExpiry, expiryWarnDays, todayKey, monthStartKey, timezone, shopType } =
    useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [mode, setMode] = useState<Mode>('inventory');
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
  const [categoryFilter, setCategoryFilter] = useState('');
  /** Draft text in the Formula Workshop dialog. */
  const [formulaDraft, setFormulaDraft] = useState('');
  /** Last applied formula (filters table / print / CSV). */
  const [formulaApplied, setFormulaApplied] = useState('');
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [formulaCheckMsg, setFormulaCheckMsg] = useState<string | null>(null);
  const [formulaFocusField, setFormulaFocusField] = useState<FormulaFieldDef | null>(null);
  const [formulaOpHint, setFormulaOpHint] = useState<string | null>(null);
  const formulaTaRef = useRef<HTMLTextAreaElement>(null);
  const [data, setData] = useState<StockReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const [productCatalog, setProductCatalog] = useState<StockRow[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [ledgerFrom, setLedgerFrom] = useState(() => monthStartKey());
  const [ledgerTo, setLedgerTo] = useState(() => todayKey());
  const [ledger, setLedger] = useState<LedgerData | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const [expiryLossFrom, setExpiryLossFrom] = useState(() => monthStartKey());
  const [expiryLossTo, setExpiryLossTo] = useState(() => todayKey());
  const [expiryLossSource, setExpiryLossSource] = useState<'all' | 'disposal' | 'supplier_return'>(
    'all'
  );
  const [expiryLoss, setExpiryLoss] = useState<ExpiryLossData | null>(null);
  const [expiryLossLoading, setExpiryLossLoading] = useState(false);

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
    const set = new Set<string>();
    for (const r of data?.rows || []) {
      const c = (r.category || '').trim();
      if (c) set.add(c);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const formulaParsed = useMemo(() => parseReportFormula(formulaApplied), [formulaApplied]);

  const filteredInventory = useMemo(() => {
    const rows = data?.rows || [];
    const q = inventorySearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (categoryFilter && (r.category || '') !== categoryFilter) return false;
      if (formulaParsed.ok && formulaApplied.trim()) {
        if (!formulaParsed.match(stockRowToFormulaContext(r))) return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.sku || '').toLowerCase().includes(q) ||
        (r.barcode || '').toLowerCase().includes(q) ||
        (r.category || '').toLowerCase().includes(q)
      );
    });
  }, [data, inventorySearch, categoryFilter, formulaParsed, formulaApplied]);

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
        source: expiryLossSource === 'all' ? undefined : expiryLossSource,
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
        acc.qty += Number(r.stock) || 0;
        if (Number(r.unitsPerPack) > 1 && Number(r.looseQty) > 0) {
          acc.qty += Number(r.looseQty) / Number(r.unitsPerPack);
        }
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
          categoryFilter ||
          formulaApplied.trim() ||
          (data && filteredInventory.length !== data.count)
      ),
    [inventorySearch, categoryFilter, formulaApplied, data, filteredInventory.length]
  );

  const reportBase = useMemo(
    () => ({
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      shopAddress: settings?.address || null,
      shopPhone: settings?.phone || null,
      logoUrl,
      edition: shopType,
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
      pageOrientation,
    ]
  );

  const inventoryReportHtml = useMemo(() => {
    if (!data) return '';
    const show = new Set(visibleCols);
    const colMeta: {
      key: InventoryColKey;
      label: string;
      align?: 'left' | 'right';
    }[] = [
      { key: 'name', label: 'Item' },
      { key: 'sku', label: 'SKU' },
      { key: 'stock', label: 'Qty', align: 'right' },
      { key: 'costPrice', label: 'Cost', align: 'right' },
      { key: 'stockValue', label: 'Stock val', align: 'right' },
      { key: 'sellingPrice', label: 'Retail', align: 'right' },
      { key: 'retailValue', label: 'Retail val', align: 'right' },
      { key: 'location', label: 'Loc' },
      { key: 'batchNo', label: 'Batch' },
      { key: 'expiry', label: 'Expiry' },
      { key: 'status', label: 'Status' },
    ];
    const cols = colMeta.filter((c) => {
      if (!show.has(c.key)) return false;
      if ((c.key === 'costPrice' || c.key === 'stockValue') && !canViewCostPrice) return false;
      if ((c.key === 'batchNo' || c.key === 'expiry') && !showBatchExpiry) return false;
      return true;
    });
    const hasLoose = filteredInventory.some(
      (r) => (Number(r.unitsPerPack) || 0) > 1 || (Number(r.looseQty) || 0) > 0
    );
    const asOf = formatStockReportDate(new Date(), true);
    const filterLabel = FILTER_LABELS[filter] || filter;
    const filterBits = [
      filter !== 'all'
        ? `${filterLabel}${
            filter === 'dead' ? ` (${deadDays}d)` : filter === 'expiring' ? ` (${expiryDays}d)` : ''
          }`
        : null,
      categoryFilter ? `Category: ${categoryFilter}` : null,
      formulaApplied.trim() ? `Formula applied` : null,
      inventorySearch.trim() ? `Search: ${inventorySearch.trim()}` : null,
    ].filter(Boolean);
    const qtyListed = Math.round(filteredTotals.qty * 1000) / 1000;
    const totalsRow: Record<string, string | number> = {
      name: 'Total',
      sku: '',
      stock: hasLoose ? `${qtyListed} (tab eq.)` : String(qtyListed),
      costPrice: '',
      stockValue: canViewCostPrice ? formatAmount(filteredTotals.stockValue) : '',
      sellingPrice: '',
      retailValue: formatAmount(filteredTotals.retailValue),
      location: '',
      batchNo: '',
      expiry: '',
      status: `${filteredInventory.length} items`,
    };
    return buildSimpleA4TableHtml({
      ...reportBase,
      title: 'Stock Report',
      period: `As of ${asOf}`,
      subtitle: filterBits.length ? filterBits.join(' · ') : undefined,
      tableTitle: 'Inventory listing',
      kpis: [
        { label: 'Items listed', value: String(filteredInventory.length) },
        {
          label: 'Retail value',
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
                label: 'Catalog total',
                value: String(data.count),
                hint: `${formatMoney(data.totals.retailValue)} retail`,
              },
            ]
          : []),
      ],
      columns: cols,
      rows: filteredInventory.map((r) => ({
        name: r.name,
        sku: r.sku,
        stock: formatStockQty(r),
        costPrice: formatAmount(r.costPrice),
        stockValue: formatAmount(r.stockValue),
        sellingPrice: formatAmount(r.sellingPrice),
        retailValue: formatAmount(r.retailValue),
        location: (r.location || '').trim() || '—',
        batchNo: r.batchNo || '—',
        expiry: r.expiryDate ? formatStockReportDate(r.expiryDate) : '—',
        status: stockStatus(r, filter),
      })),
      totalsRow,
      footerNote: hasLoose ? 'Qty: packs (P) + loose (L); total row uses tablet equivalent where mixed.' : undefined,
    });
  }, [
    data,
    filteredInventory,
    filteredTotals,
    filter,
    deadDays,
    expiryDays,
    formulaApplied,
    categoryFilter,
    inventorySearch,
    inventoryIsFiltered,
    canViewCostPrice,
    showBatchExpiry,
    reportBase,
    formatMoney,
    visibleCols,
  ]);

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
      inventoryReportHtml,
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

  const ledgerReportHtml = useMemo(() => {
    if (!ledger) return '';
    const show = new Set(visibleLedgerCols);
    const colMeta: {
      key: LedgerColKey;
      label: string;
      align?: 'left' | 'right';
    }[] = [
      { key: 'at', label: 'Date' },
      { key: 'type', label: 'Type' },
      { key: 'ref', label: 'Ref' },
      { key: 'qtyIn', label: 'In', align: 'right' },
      { key: 'qtyOut', label: 'Out', align: 'right' },
      { key: 'balance', label: 'Balance', align: 'right' },
      { key: 'note', label: 'Note' },
    ];
    const cols = colMeta.filter((c) => show.has(c.key));
    const onHand =
      Number(ledger.product.looseQty) > 0
        ? `${ledger.product.stock}P+${ledger.product.looseQty}L`
        : String(ledger.product.stock);
    const rangeLabel = `${formatStockReportDate(ledgerFrom || null)} → ${formatStockReportDate(ledgerTo || null)}`;
    const qtyInSum = ledger.rows.reduce((s, r) => s + (Number(r.qtyIn) || 0), 0);
    const qtyOutSum = ledger.rows.reduce((s, r) => s + (Number(r.qtyOut) || 0), 0);
    return buildSimpleA4TableHtml({
      ...reportBase,
      title: 'Stock Ledger',
      period: rangeLabel,
      subtitle: `${ledger.product.name} · SKU ${ledger.product.sku || '—'}`,
      tableTitle: 'Movement register',
      kpis: [
        { label: 'Movements', value: String(ledger.rows.length) },
        { label: 'Closing balance', value: String(round3(ledger.closingBalance)) },
        { label: 'On hand now', value: onHand },
      ],
      columns: cols,
      rows: ledger.rows.map((r) => ({
        at: formatStockReportDate(r.at),
        type: TYPE_LABELS[r.type] || r.type,
        ref: r.ref,
        qtyIn: r.qtyIn ? round3(r.qtyIn) : '',
        qtyOut: r.qtyOut ? round3(r.qtyOut) : '',
        balance: round3(r.balance),
        note: r.note || '',
      })),
      totalsRow: {
        at: 'Total',
        type: '',
        ref: '',
        qtyIn: qtyInSum ? round3(qtyInSum) : '',
        qtyOut: qtyOutSum ? round3(qtyOutSum) : '',
        balance: round3(ledger.closingBalance),
        note: '',
      },
    });
  }, [ledger, ledgerFrom, ledgerTo, reportBase, visibleLedgerCols]);

  const printLedgerReport = useCallback(() => {
    if (!ledgerReportHtml) return;
    const ok = openPrintDocument(
      ledgerReportHtml,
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
        { key: 'qtyIn', label: 'In' },
        { key: 'qtyOut', label: 'Out' },
        { key: 'balance', label: 'Balance' },
        { key: 'note', label: 'Note' },
      ],
      ledger.rows.map((r) => ({
        date: formatStockFullDate(r.at),
        type: TYPE_LABELS[r.type] || r.type,
        ref: r.ref,
        qtyIn: r.qtyIn ? round3(r.qtyIn) : 0,
        qtyOut: r.qtyOut ? round3(r.qtyOut) : 0,
        balance: round3(r.balance),
        note: r.note || '',
      }))
    );
    toast({ title: 'CSV exported', description: `${n} row(s)` });
  }, [ledger, toast]);

  const expiryLossReportHtml = useMemo(() => {
    if (!expiryLoss) return '';
    const show = new Set(visibleExpiryCols);
    const rangeLabel = `${formatStockReportDate(expiryLossFrom || null)} → ${formatStockReportDate(expiryLossTo || null)}`;
    const sourceLabel = EXPIRY_LOSS_SOURCE_LABELS[expiryLossSource] || 'All events';
    const colMeta: {
      key: ExpiryLossColKey;
      label: string;
      align?: 'left' | 'right';
    }[] = [
      { key: 'date', label: 'Date' },
      { key: 'type', label: 'Type' },
      { key: 'ref', label: 'Ref' },
      { key: 'item', label: 'Item' },
      { key: 'batch', label: 'Batch' },
      { key: 'expiry', label: 'Expiry' },
      { key: 'qty', label: 'Qty', align: 'right' },
      { key: 'value', label: 'Value', align: 'right' },
      { key: 'supplier', label: 'Supplier' },
    ];
    const cols = colMeta.filter((c) => {
      if (!show.has(c.key)) return false;
      if (c.key === 'value' && !canViewCostPrice) return false;
      return true;
    });

    const totalsRow: Record<string, string | number> = {
      date: 'Total',
      type: '',
      ref: '',
      item: `${expiryLoss.totals.rowCount} events`,
      batch: '',
      expiry: '',
      qty: '',
      supplier: '',
    };
    if (canViewCostPrice) {
      totalsRow.value = formatAmount(
        expiryLoss.totals.disposalLoss + expiryLoss.totals.returnValue
      );
    }

    return buildSimpleA4TableHtml({
      ...reportBase,
      title: 'Expiry Loss Report',
      period: rangeLabel,
      subtitle: sourceLabel !== 'All events' ? sourceLabel : undefined,
      tableTitle: 'Loss events',
      kpis: [
        { label: 'Events', value: String(expiryLoss.totals.rowCount) },
        {
          label: 'Disposed',
          value: canViewCostPrice ? formatMoney(expiryLoss.totals.disposalLoss) : String(
              Math.round(expiryLoss.totals.disposalQty * 100) / 100
            ),
          hint: canViewCostPrice
            ? `${Math.round(expiryLoss.totals.disposalQty * 100) / 100} tab-equiv.`
            : undefined,
        },
        {
          label: 'Returned',
          value: canViewCostPrice ? formatMoney(expiryLoss.totals.returnValue) : String(
              Math.round(expiryLoss.totals.returnQty * 100) / 100
            ),
          hint: canViewCostPrice
            ? `${Math.round(expiryLoss.totals.returnQty * 100) / 100} strip-equiv.`
            : undefined,
        },
      ],
      columns: cols,
      rows: expiryLoss.rows.map((r) => ({
        date: formatStockReportDate(r.date),
        type: r.source === 'disposal' ? 'Disposal' : 'Return',
        ref: r.ref,
        item: r.productName,
        batch: r.batchNo || '—',
        expiry: r.expiryDate ? formatStockReportDate(r.expiryDate) : '—',
        qty: formatExpiryLossQty(r),
        value: canViewCostPrice ? formatAmount(r.value) : '',
        supplier: r.supplierName || '—',
      })),
      totalsRow,
      footerNote:
        'Expired write-offs and supplier batch returns. Overrides: see Audit Report.',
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

  const printExpiryLossReport = useCallback(() => {
    if (!expiryLossReportHtml) return;
    const ok = openPrintDocument(
      expiryLossReportHtml,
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
        source: r.source === 'disposal' ? 'Disposal' : 'Supplier return',
        ref: r.ref,
        productName: r.productName,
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
        { key: 'stock', label: 'Qty' },
        { key: 'location', label: 'Loc' },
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
        stock: formatStockQty(r),
        location: r.location || '',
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
  }, [filteredInventory, filter, showBatchExpiry, canViewCostPrice, toast]);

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
      setPreviewZoom('fit');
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
          <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[260px_1fr]">
            <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
              <div className="app-h-scroll min-h-0 flex-1 space-y-2 p-2.5">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Status</Label>
                  <Select value={filter} onValueChange={applyInventoryFilter}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All items</SelectItem>
                      <SelectItem value="low">Low stock</SelectItem>
                      <SelectItem value="out">Out of stock</SelectItem>
                      {showBatchExpiry && (
                        <>
                          <SelectItem value="expired">Expired</SelectItem>
                          <SelectItem value="expiring">Expiring soon</SelectItem>
                          <SelectItem value="missingExpiry">Missing expiry</SelectItem>
                        </>
                      )}
                      <SelectItem value="dead">Dead stock</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {(filter === 'dead' || filter === 'expiring') && (
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">
                      {filter === 'dead' ? 'No sales (days)' : 'Within (days)'}
                    </Label>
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
                      className="h-8 text-xs"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Category</Label>
                  <Select
                    value={categoryFilter || '__all__'}
                    onValueChange={(v) => setCategoryFilter(v === '__all__' ? '' : v)}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">All</SelectItem>
                      {categories.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="inventorySearch" className="text-[11px] text-muted-foreground">
                    Search
                  </Label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="inventorySearch"
                      value={inventorySearch}
                      onChange={(e) => setInventorySearch(e.target.value)}
                      placeholder="Name, SKU, barcode…"
                      className="h-8 pl-7 text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1 border-t border-border/50 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-[11px] text-muted-foreground">Selection formula</Label>
                    {formulaApplied.trim() ? (
                      <button
                        type="button"
                        className="text-[11px] text-muted-foreground hover:text-foreground"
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
                        'min-w-0 flex-1 font-mono text-[11px] leading-snug',
                        formulaApplied.trim()
                          ? 'text-foreground'
                          : 'text-muted-foreground'
                      )}
                    >
                      {formulaApplied.trim() || 'No formula (all records)'}
                    </span>
                    <SquarePen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </button>
                </div>

                <div className="space-y-1 border-t border-border/50 pt-2">
                  <Label className="text-[11px] text-muted-foreground">Columns</Label>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                    {INVENTORY_COL_DEFS.filter((c) => {
                      if ((c.key === 'costPrice' || c.key === 'stockValue') && !canViewCostPrice) {
                        return false;
                      }
                      if ((c.key === 'batchNo' || c.key === 'expiry') && !showBatchExpiry) {
                        return false;
                      }
                      return true;
                    }).map((c) => (
                      <label
                        key={c.key}
                        className={cn(
                          'flex items-center gap-1.5 text-[11px]',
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
                </div>
              </div>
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
                {loading ? (
                  <div className="flex h-full items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : inventoryReportHtml ? (
                  <PrintPreviewFrame
                    ref={previewRef}
                    html={inventoryReportHtml}
                    variant="a4"
                    orientation={pageOrientation}
                    scale={previewZoom === 'fit' ? undefined : previewZoom}
                    onPageInfo={setPreviewPages}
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
          <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[260px_1fr]">
            <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="space-y-2 border-b border-border/50 p-2.5">
                  <div className="space-y-1">
                    <Label htmlFor="ledgerProductSearch" className="text-[11px] text-muted-foreground">
                      Product
                    </Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="ledgerProductSearch"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Name, SKU, barcode…"
                        className="h-8 pl-7 text-xs"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label htmlFor="ledgerFrom" className="text-[11px] text-muted-foreground">
                        From
                      </Label>
                      <Input
                        id="ledgerFrom"
                        type="date"
                        value={ledgerFrom}
                        onChange={(e) => setLedgerFrom(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ledgerTo" className="text-[11px] text-muted-foreground">
                        To
                      </Label>
                      <Input
                        id="ledgerTo"
                        type="date"
                        value={ledgerTo}
                        onChange={(e) => setLedgerTo(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="space-y-1 border-t border-border/50 pt-2">
                    <Label className="text-[11px] text-muted-foreground">Columns</Label>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                      {LEDGER_COL_DEFS.map((c) => (
                        <label
                          key={c.key}
                          className={cn(
                            'flex items-center gap-1.5 text-[11px]',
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
                  </div>
                </div>

                <div className="border-b border-border/50 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Products
                </div>
                <div className="app-h-scroll min-h-0 flex-1">
                  {!filteredProducts.length ? (
                    <p className="p-3 text-center text-[11px] text-muted-foreground">No products match.</p>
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
                            <div className="truncate text-[11px] font-medium leading-snug">{p.name}</div>
                            <div className="truncate font-mono text-[10px] text-muted-foreground">
                              {p.sku || '—'} · Qty {formatStockQty(p)}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </aside>

            <section className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-neutral-200/70 dark:bg-neutral-950/50">
              <div className="grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 bg-card px-2">
                <div className="min-w-0" />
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
                {ledgerLoading ? (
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
                    scale={previewZoom === 'fit' ? undefined : previewZoom}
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
          <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[260px_1fr]">
            <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
              <div className="app-h-scroll min-h-0 flex-1 space-y-2 p-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="expiryLossFrom" className="text-[11px] text-muted-foreground">
                      From
                    </Label>
                    <Input
                      id="expiryLossFrom"
                      type="date"
                      value={expiryLossFrom}
                      onChange={(e) => setExpiryLossFrom(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="expiryLossTo" className="text-[11px] text-muted-foreground">
                      To
                    </Label>
                    <Input
                      id="expiryLossTo"
                      type="date"
                      value={expiryLossTo}
                      onChange={(e) => setExpiryLossTo(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Event type</Label>
                  <Select
                    value={expiryLossSource}
                    onValueChange={(v) =>
                      setExpiryLossSource(v as 'all' | 'disposal' | 'supplier_return')
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{EXPIRY_LOSS_SOURCE_LABELS.all}</SelectItem>
                      <SelectItem value="disposal">{EXPIRY_LOSS_SOURCE_LABELS.disposal}</SelectItem>
                      <SelectItem value="supplier_return">
                        {EXPIRY_LOSS_SOURCE_LABELS.supplier_return}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 border-t border-border/50 pt-2">
                  <Label className="text-[11px] text-muted-foreground">Columns</Label>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                    {EXPIRY_LOSS_COL_DEFS.filter((c) => {
                      if (c.key === 'value' && !canViewCostPrice) return false;
                      return true;
                    }).map((c) => (
                      <label
                        key={c.key}
                        className={cn(
                          'flex items-center gap-1.5 text-[11px]',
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
                </div>
                <p className="border-t border-border/50 pt-2 text-[11px] leading-snug text-muted-foreground">
                  Expired write-offs and batch supplier returns. Manager overrides:{' '}
                  <Link to="/audit-log" className="font-medium text-foreground hover:underline">
                    Audit Report
                  </Link>
                  .
                </p>
              </div>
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
                {expiryLossLoading ? (
                  <div className="flex h-full items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : expiryLossReportHtml ? (
                  <PrintPreviewFrame
                    ref={previewRef}
                    html={expiryLossReportHtml}
                    variant="a4"
                    orientation={pageOrientation}
                    scale={previewZoom === 'fit' ? undefined : previewZoom}
                    onPageInfo={setPreviewPages}
                    className="h-full min-h-0 rounded-sm bg-transparent"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    No expiry disposals or supplier returns in this period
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
                        className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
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
              <p className="text-[11px] text-muted-foreground">{formulaOpHint}</p>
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
              <p className="text-[11px] text-muted-foreground">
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
