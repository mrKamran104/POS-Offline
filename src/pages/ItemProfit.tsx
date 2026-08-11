import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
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
  TrendingUp,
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
import { rowsToCsv, todayCsvStamp } from '@/lib/csvExport';
import { formatLooseStockDisplay } from '@/lib/looseStock';
import { getEditionShopFallback } from '@/lib/branding';
import { cn } from '@/lib/utils';

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;
type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number] | 'fit';

type ItemColKey = 'productName' | 'category' | 'qtySold' | 'revenue' | 'cost' | 'profit' | 'margin';

const ITEM_COL_DEFS: { key: ItemColKey; label: string; locked?: boolean }[] = [
  { key: 'productName', label: 'Item', locked: true },
  { key: 'category', label: 'Category' },
  { key: 'qtySold', label: 'Qty' },
  { key: 'revenue', label: 'Revenue', locked: true },
  { key: 'cost', label: 'Cost' },
  { key: 'profit', label: 'Profit' },
  { key: 'margin', label: 'Margin' },
];

const DEFAULT_ITEM_COLS: ItemColKey[] = [
  'productName',
  'category',
  'qtySold',
  'revenue',
  'cost',
  'profit',
  'margin',
];

const PROFIT_COL_KEYS = new Set<ItemColKey>(['cost', 'profit', 'margin']);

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

type ItemRow = {
  productId?: string;
  productName: string;
  category: string;
  qtySold: number;
  qtySoldTablets: number;
  pack: number;
  unit: string;
  revenue: number;
  cost?: number;
  profit?: number;
};

/** Strip qty is stored raw in tablets — re-expand into packs+loose for display. */
function formatItemQty(r: ItemRow): string {
  const tablets = r.qtySoldTablets ?? r.qtySold;
  if (!r.pack || r.pack <= 1) {
    const rounded = Math.round(tablets * 100) / 100;
    return `${rounded}`;
  }
  const negative = tablets < 0;
  const abs = Math.abs(tablets);
  const strips = Math.floor(abs / r.pack);
  const loose = Math.round((abs - strips * r.pack) * 100) / 100;
  const label = formatLooseStockDisplay(strips, loose, r.pack, r.unit || 'Pcs');
  return negative && abs > 0 ? `-${label}` : label;
}

type ItemProfitData = {
  from: string | null;
  to: string | null;
  rows: ItemRow[];
  byCategory: { category: string; qtySold: number; revenue: number; profit: number }[];
  showProfit: boolean;
};

function marginPct(profit: number | undefined, revenue: number): string {
  if (profit == null || !revenue) return '—';
  return `${((profit / revenue) * 100).toFixed(1)}%`;
}

export default function ItemProfit() {
  const { canViewProfit } = usePermissions();
  const {
    formatMoney,
    formatAmount,
    todayKey: shopToday,
    monthStartKey,
    timezone,
    taxEnabled,
    shopType,
  } = useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => shopToday());
  const [categoryFilter, setCategoryFilter] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [data, setData] = useState<ItemProfitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [visibleCols, setVisibleCols] = useState<ItemColKey[]>(() => [...DEFAULT_ITEM_COLS]);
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

  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const result = (await api.getItemProfitReport({ from, to, tz: timezone })) as ItemProfitData;
      if (requestIdRef.current === requestId) setData(result);
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        toast({
          title: 'Failed to load item profit',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, [from, to, timezone, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const showProfit = !!(data?.showProfit && canViewProfit);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of data?.rows || []) {
      const c = (r.category || '').trim();
      if (c) set.add(c);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const displayRows = useMemo(() => {
    let rows = [...(data?.rows || [])];
    if (categoryFilter) {
      rows = rows.filter((r) => (r.category || '') === categoryFilter);
    }
    const q = itemSearch.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (r) =>
          r.productName.toLowerCase().includes(q) ||
          (r.category || '').toLowerCase().includes(q)
      );
    }
    if (showProfit) {
      rows.sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0));
    }
    return rows;
  }, [data, categoryFilter, itemSearch, showProfit]);

  const filteredCategories = useMemo(() => {
    const cats = data?.byCategory || [];
    if (!categoryFilter) return cats;
    return cats.filter((c) => c.category === categoryFilter);
  }, [data, categoryFilter]);

  const filteredTotals = useMemo(() => {
    return displayRows.reduce(
      (acc, r) => {
        acc.revenue += Number(r.revenue) || 0;
        acc.profit += Number(r.profit) || 0;
        return acc;
      },
      { revenue: 0, profit: 0 }
    );
  }, [displayRows]);

  const availableColDefs = useMemo(
    () => ITEM_COL_DEFS.filter((c) => showProfit || !PROFIT_COL_KEYS.has(c.key)),
    [showProfit]
  );

  const toggleItemCol = (key: ItemColKey) => {
    const def = ITEM_COL_DEFS.find((c) => c.key === key);
    if (def?.locked) return;
    setVisibleCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const reportHtml = useMemo(() => {
    if (!data) return '';
    const rangeLabel = `${formatReportDate(from)} → ${formatReportDate(to)}`;
    const show = new Set(visibleCols);
    const colMeta: { key: ItemColKey; label: string; align?: 'left' | 'right' }[] = [
      { key: 'productName', label: 'Item' },
      { key: 'category', label: 'Category' },
      { key: 'qtySold', label: 'Qty', align: 'right' },
      { key: 'revenue', label: 'Revenue', align: 'right' },
      ...(showProfit
        ? [
            { key: 'cost' as const, label: 'Cost', align: 'right' as const },
            { key: 'profit' as const, label: 'Profit', align: 'right' as const },
            { key: 'margin' as const, label: 'Margin %', align: 'right' as const },
          ]
        : []),
    ];
    const columns = colMeta.filter((c) => show.has(c.key));
    const filterBits = [
      categoryFilter ? `Category: ${categoryFilter}` : null,
      itemSearch.trim() ? `Search: ${itemSearch.trim()}` : null,
    ].filter(Boolean);

    return buildSimpleA4TableHtml({
      title: 'Item Profit Report',
      subtitle: `${rangeLabel}${filterBits.length ? ` · ${filterBits.join(' · ')}` : ''} · ${displayRows.length} items · Revenue is ${
        taxEnabled ? 'ex-tax, ' : ''
      }after line discount`,
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      logoUrl,
      columns,
      rows: displayRows.map((r) => ({
        productName: r.productName,
        category: r.category || '—',
        qtySold: formatItemQty(r),
        revenue: formatAmount(r.revenue),
        cost: r.cost != null ? formatAmount(r.cost) : '—',
        profit: r.profit != null ? formatAmount(r.profit) : '—',
        margin: marginPct(r.profit, r.revenue),
      })),
      sections: [
        {
          title: 'By Category',
          columns: [
            { key: 'category', label: 'Category' },
            { key: 'qtySold', label: 'Units (tab eq)', align: 'right' },
            { key: 'revenue', label: 'Revenue', align: 'right' },
            ...(showProfit
              ? [
                  { key: 'profit', label: 'Profit', align: 'right' as const },
                  { key: 'margin', label: 'Margin %', align: 'right' as const },
                ]
              : []),
          ],
          rows: filteredCategories.map((c) => ({
            category: c.category,
            qtySold: Math.round(c.qtySold * 100) / 100,
            revenue: formatAmount(c.revenue),
            profit: formatAmount(c.profit),
            margin: marginPct(c.profit, c.revenue),
          })),
        },
      ],
      printedAt: false,
      orientation: pageOrientation,
    });
  }, [
    data,
    from,
    to,
    showProfit,
    categoryFilter,
    itemSearch,
    displayRows,
    filteredCategories,
    taxEnabled,
    settings?.companyName,
    shopType,
    logoUrl,
    visibleCols,
    formatAmount,
    pageOrientation,
  ]);

  const printReport = useCallback(() => {
    if (!reportHtml) return;
    const ok = openPrintDocument(
      reportHtml,
      titleFromPrintHtml(reportHtml, 'Item Profit Report')
    );
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [reportHtml, toast]);

  const exportCsv = useCallback(() => {
    if (!displayRows.length) return;
    const itemCols = [
      { key: 'productName', label: 'Item' },
      { key: 'category', label: 'Category' },
      { key: 'qty', label: 'Qty' },
      { key: 'revenue', label: 'Revenue' },
      ...(showProfit
        ? [
            { key: 'cost', label: 'Cost' },
            { key: 'profit', label: 'Profit' },
            { key: 'margin', label: 'Margin %' },
          ]
        : []),
    ];
    const itemRows = displayRows.map((r) => ({
      productName: r.productName,
      category: r.category || '',
      qty: formatItemQty(r),
      revenue: r.revenue,
      cost: r.cost ?? '',
      profit: r.profit ?? '',
      margin: r.profit != null ? marginPct(r.profit, r.revenue) : '',
    }));
    let csv = rowsToCsv(itemCols, itemRows);
    if (filteredCategories.length) {
      const catCols = [
        { key: 'category', label: 'Category' },
        { key: 'qty', label: 'Units (tab eq)' },
        { key: 'revenue', label: 'Revenue' },
        ...(showProfit
          ? [
              { key: 'profit', label: 'Profit' },
              { key: 'margin', label: 'Margin %' },
            ]
          : []),
      ];
      const catRows = filteredCategories.map((c) => ({
        category: c.category,
        qty: Math.round(c.qtySold * 100) / 100,
        revenue: c.revenue,
        profit: c.profit,
        margin: marginPct(c.profit, c.revenue),
      }));
      csv += `\n\nBy Category\n${rowsToCsv(catCols, catRows).replace(/^\uFEFF/, '')}`;
    }
    const blob = new Blob([csv], { type: 'text/csv; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `item-profit-${from}_to_${to}-${todayCsvStamp()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({
      title: 'CSV exported',
      description: `${displayRows.length} item(s)${
        filteredCategories.length
          ? ` · ${filteredCategories.length} categor${filteredCategories.length === 1 ? 'y' : 'ies'}`
          : ''
      }`,
    });
  }, [displayRows, filteredCategories, showProfit, from, to, toast]);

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

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar title="Item Profit" icon={TrendingUp} className="pb-1.5" />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[260px_1fr]">
          <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
            <div className="app-h-scroll min-h-0 flex-1 space-y-2 p-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="itemProfitFrom" className="text-[11px] text-muted-foreground">
                    From
                  </Label>
                  <Input
                    id="itemProfitFrom"
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="itemProfitTo" className="text-[11px] text-muted-foreground">
                    To
                  </Label>
                  <Input
                    id="itemProfitTo"
                    type="date"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>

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
                    <SelectItem value="__all__">All categories</SelectItem>
                    {categories.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="itemProfitSearch" className="text-[11px] text-muted-foreground">
                  Search
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="itemProfitSearch"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="Item or category…"
                    className="h-8 pl-7 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1 border-t border-border/50 pt-2">
                <Label className="text-[11px] text-muted-foreground">Columns</Label>
                <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                  {availableColDefs.map((c) => (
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
                        onCheckedChange={() => toggleItemCol(c.key)}
                        className="h-3.5 w-3.5"
                      />
                      {c.label}
                    </label>
                  ))}
                </div>
              </div>

              {data && (
                <div className="space-y-0.5 border-t border-border/50 pt-2 text-[11px] tabular-nums text-muted-foreground">
                  <div className="flex justify-between gap-2">
                    <span>Items</span>
                    <span className="text-foreground">{displayRows.length}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Revenue</span>
                    <span className="text-foreground">{formatMoney(filteredTotals.revenue)}</span>
                  </div>
                  {showProfit ? (
                    <div className="flex justify-between gap-2">
                      <span>Profit</span>
                      <span className="text-foreground">{formatMoney(filteredTotals.profit)}</span>
                    </div>
                  ) : null}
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
                disabled={!data}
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
                      disabled={!displayRows.length}
                      onClick={() => {
                        exportCsv();
                        setExportOpen(false);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV spreadsheet
                    </button>
                    <p className="px-2 pb-1.5 pt-1 text-[10px] leading-snug text-muted-foreground">
                      Items + By Category. For PDF use Print → Save as PDF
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
              ) : reportHtml && displayRows.length ? (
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
                  No sales in range
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
