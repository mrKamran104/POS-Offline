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
  CircleDollarSign,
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
import { downloadCsv } from '@/lib/csvExport';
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
import { cn } from '@/lib/utils';
import { getEditionShopFallback } from '@/lib/branding';

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;
type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number] | 'fit';

type ExpenseColKey = 'date' | 'category' | 'description' | 'amount';

const EXPENSE_COL_DEFS: { key: ExpenseColKey; label: string; locked?: boolean }[] = [
  { key: 'date', label: 'Date' },
  { key: 'category', label: 'Category' },
  { key: 'description', label: 'Description' },
  { key: 'amount', label: 'Amount', locked: true },
];

const DEFAULT_EXPENSE_COLS: ExpenseColKey[] = ['date', 'category', 'description', 'amount'];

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

/** CSV / UI labels — DD-MM-YYYY. */
function formatFullDate(raw: string | Date | null | undefined): string {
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

type ProfitLossData = {
  from: string | null;
  to: string | null;
  showProfit: boolean;
  summary: {
    grossSales: number;
    taxCollected?: number;
    discountsTotal?: number;
    saleReturnsTotal: number;
    netSales: number;
    grossProfit: number | null;
    netProfit: number | null;
    expensesTotal: number;
    purchasesTotal: number;
    expiryLossTotal: number;
    netAfterExpenses: number | null;
    invoiceCount: number;
    returnCount: number;
    expenseCount: number;
    expiryLossRows?: number;
  };
  expensesByCategory: { category: string; total: number }[];
  expenseRows: {
    id: string;
    date: string;
    category: string;
    description: string;
    amount: number;
    method: string;
  }[];
};

export default function ProfitLoss() {
  const { canViewProfit } = usePermissions();
  const {
    formatMoney,
    formatAmount,
    todayKey: shopToday,
    monthStartKey,
    timezone,
    enablePurchases,
    taxEnabled,
    showBatchExpiry,
    shopType,
  } = useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => shopToday());
  const [data, setData] = useState<ProfitLossData | null>(null);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [visibleExpenseCols, setVisibleExpenseCols] = useState<ExpenseColKey[]>(() => [
    ...DEFAULT_EXPENSE_COLS,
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

  // Guards against a stale request overwriting fresher data when filters change quickly.
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setCategoryFilter(null);
    try {
      const result = (await api.getProfitLossReport({ from, to, tz: timezone })) as ProfitLossData;
      if (requestIdRef.current === requestId) setData(result);
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        toast({
          title: 'Failed to load profit / loss',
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
  const s = data?.summary;

  const filteredExpenses = useMemo(() => {
    const rows = data?.expenseRows || [];
    if (!categoryFilter) return rows;
    return rows.filter((e) => (e.category || '') === categoryFilter);
  }, [data, categoryFilter]);

  const summaryRows = useMemo(() => {
    if (!s) return [];
    return [
      {
        line: taxEnabled
          ? 'Gross sales (ex-tax, after discounts)'
          : 'Gross sales (after discounts)',
        amount: formatAmount(s.grossSales),
      },
      ...(taxEnabled
        ? [{ line: 'Tax collected', amount: formatAmount(s.taxCollected || 0) }]
        : []),
      { line: 'Discounts given (informational)', amount: formatAmount(s.discountsTotal || 0) },
      {
        line: taxEnabled ? 'Sale returns (ex-tax)' : 'Sale returns',
        amount: formatAmount(s.saleReturnsTotal),
      },
      { line: 'Net sales (after returns)', amount: formatAmount(s.netSales) },
      ...(enablePurchases
        ? [{ line: 'Purchases (net stock-in)', amount: formatAmount(s.purchasesTotal) }]
        : []),
      { line: 'Expenses', amount: formatAmount(s.expensesTotal) },
      ...(showBatchExpiry
        ? [{ line: 'Expiry loss (disposed)', amount: formatAmount(s.expiryLossTotal ?? 0) }]
        : []),
      ...(showProfit
        ? [
            { line: 'Gross profit', amount: formatAmount(s.grossProfit ?? 0) },
            { line: 'Net profit', amount: formatAmount(s.netProfit ?? 0) },
            {
              line: showBatchExpiry
                ? 'Net after expenses & expiry loss'
                : 'Net after expenses',
              amount: formatAmount(s.netAfterExpenses ?? 0),
            },
          ]
        : []),
    ];
  }, [s, taxEnabled, enablePurchases, showBatchExpiry, showProfit, formatAmount]);

  const toggleExpenseCol = (key: ExpenseColKey) => {
    const def = EXPENSE_COL_DEFS.find((c) => c.key === key);
    if (def?.locked) return;
    setVisibleExpenseCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const reportHtml = useMemo(() => {
    if (!data || !s) return '';
    const rangeLabel = `${formatReportDate(from)} → ${formatReportDate(to)}`;
    const showExpense = new Set(visibleExpenseCols);
    const expenseColMeta: { key: ExpenseColKey; label: string; align?: 'left' | 'right' }[] = [
      { key: 'date', label: 'Date' },
      { key: 'category', label: 'Category' },
      { key: 'description', label: 'Description' },
      { key: 'amount', label: 'Amount', align: 'right' },
    ];
    return buildSimpleA4TableHtml({
      title: 'Profit & Loss',
      subtitle: `${rangeLabel} · ${s.invoiceCount} invoices · ${s.expenseCount} expenses${
        enablePurchases ? ' · Purchases = stock-in spend, not COGS' : ''
      }${categoryFilter ? ` · Expense detail: ${categoryFilter}` : ''}`,
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      logoUrl,
      columns: [
        { key: 'line', label: 'Line' },
        { key: 'amount', label: 'Amount', align: 'right' },
      ],
      rows: summaryRows,
      sections: [
        {
          title: 'Expenses by Category',
          columns: [
            { key: 'category', label: 'Category' },
            { key: 'total', label: 'Total', align: 'right' },
          ],
          rows: data.expensesByCategory.map((c) => ({
            category: c.category,
            total: formatAmount(c.total),
          })),
        },
        {
          title: categoryFilter ? `Expense Detail (${categoryFilter})` : 'Expense Detail',
          columns: expenseColMeta.filter((c) => showExpense.has(c.key)),
          rows: filteredExpenses.map((e) => ({
            date: formatReportDate(e.date),
            category: e.category || '—',
            description: e.description || '—',
            amount: formatAmount(e.amount),
          })),
        },
      ],
      printedAt: false,
      orientation: pageOrientation,
    });
  }, [
    data,
    s,
    from,
    to,
    enablePurchases,
    categoryFilter,
    settings?.companyName,
    shopType,
    logoUrl,
    summaryRows,
    filteredExpenses,
    visibleExpenseCols,
    formatAmount,
    pageOrientation,
  ]);

  const printReport = useCallback(() => {
    if (!reportHtml) return;
    const ok = openPrintDocument(reportHtml, titleFromPrintHtml(reportHtml, 'Profit & Loss'));
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [reportHtml, toast]);

  const exportCsv = useCallback(() => {
    if (!data || !s) return;
    const summaryCsv = [
      {
        line: taxEnabled
          ? 'Gross sales (ex-tax, after discounts)'
          : 'Gross sales (after discounts)',
        amount: s.grossSales,
      },
      ...(taxEnabled ? [{ line: 'Tax collected', amount: s.taxCollected || 0 }] : []),
      { line: 'Discounts given (informational)', amount: s.discountsTotal || 0 },
      {
        line: taxEnabled ? 'Sale returns (ex-tax)' : 'Sale returns',
        amount: s.saleReturnsTotal,
      },
      { line: 'Net sales (after returns)', amount: s.netSales },
      ...(enablePurchases ? [{ line: 'Purchases (stock-in)', amount: s.purchasesTotal }] : []),
      { line: 'Expenses', amount: s.expensesTotal },
      ...(showBatchExpiry
        ? [{ line: 'Expiry loss (disposed)', amount: s.expiryLossTotal ?? 0 }]
        : []),
      ...(showProfit
        ? [
            { line: 'Gross profit', amount: s.grossProfit ?? 0 },
            { line: 'Net profit', amount: s.netProfit ?? 0 },
            {
              line: showBatchExpiry
                ? 'Net after expenses & expiry loss'
                : 'Net after expenses',
              amount: s.netAfterExpenses ?? 0,
            },
          ]
        : []),
    ];
    const n = downloadCsv(
      `profit-loss-${from}_to_${to}.csv`,
      [
        { key: 'line', label: 'Line' },
        { key: 'amount', label: 'Amount' },
      ],
      summaryCsv
    );
    downloadCsv(
      `profit-loss-expenses-${from}_to_${to}.csv`,
      [
        { key: 'date', label: 'Date' },
        { key: 'category', label: 'Category' },
        { key: 'description', label: 'Description' },
        { key: 'amount', label: 'Amount' },
      ],
      filteredExpenses.map((e) => ({
        date: e.date ? formatFullDate(e.date) : '',
        category: e.category || '',
        description: e.description || '',
        amount: e.amount,
      }))
    );
    toast({
      title: 'CSV exported',
      description: `P&L summary (${n} lines) + expenses file`,
    });
  }, [
    data,
    s,
    from,
    to,
    taxEnabled,
    enablePurchases,
    showBatchExpiry,
    showProfit,
    filteredExpenses,
    toast,
  ]);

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
      <PageTitleBar title="Profit & Loss" icon={CircleDollarSign} className="pb-1.5" />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[260px_1fr]">
          <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="space-y-2 border-b border-border/50 p-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="pnlFrom" className="text-[11px] text-muted-foreground">
                      From
                    </Label>
                    <Input
                      id="pnlFrom"
                      type="date"
                      value={from}
                      onChange={(e) => setFrom(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pnlTo" className="text-[11px] text-muted-foreground">
                      To
                    </Label>
                    <Input
                      id="pnlTo"
                      type="date"
                      value={to}
                      onChange={(e) => setTo(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-[11px] text-muted-foreground">Expense category</Label>
                    {categoryFilter ? (
                      <button
                        type="button"
                        className="text-[11px] text-muted-foreground hover:text-foreground"
                        onClick={() => setCategoryFilter(null)}
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                  <Select
                    value={categoryFilter || '__all__'}
                    onValueChange={(v) => setCategoryFilter(v === '__all__' ? null : v)}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">All categories</SelectItem>
                      {(data?.expensesByCategory || []).map((c) => (
                        <SelectItem key={c.category} value={c.category}>
                          {c.category}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1 border-t border-border/50 pt-2">
                  <Label className="text-[11px] text-muted-foreground">Expense columns</Label>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                    {EXPENSE_COL_DEFS.map((c) => (
                      <label
                        key={c.key}
                        className={cn(
                          'flex items-center gap-1.5 text-[11px]',
                          c.locked ? 'opacity-70' : 'cursor-pointer'
                        )}
                      >
                        <Checkbox
                          checked={visibleExpenseCols.includes(c.key)}
                          disabled={c.locked}
                          onCheckedChange={() => toggleExpenseCol(c.key)}
                          className="h-3.5 w-3.5"
                        />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border-b border-border/50 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                By category
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                {loading ? (
                  <div className="flex h-20 items-center justify-center">
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  </div>
                ) : !(data?.expensesByCategory.length) ? (
                  <p className="p-3 text-center text-[11px] text-muted-foreground">No expenses in range.</p>
                ) : (
                  <ul>
                    {data.expensesByCategory.map((c) => (
                      <li key={c.category}>
                        <button
                          type="button"
                          className={cn(
                            'flex w-full items-baseline justify-between gap-2 border-b border-border/40 px-2.5 py-1.5 text-left transition-colors',
                            categoryFilter === c.category
                              ? 'bg-primary/10'
                              : 'hover:bg-muted/50'
                          )}
                          onClick={() =>
                            setCategoryFilter((prev) => (prev === c.category ? null : c.category))
                          }
                        >
                          <span className="truncate text-[11px] font-medium">{c.category}</span>
                          <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">
                            {formatMoney(c.total)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {s && (
                <div className="space-y-0.5 border-t border-border/50 p-2.5 text-[11px] tabular-nums text-muted-foreground">
                  <div className="flex justify-between gap-2">
                    <span>Invoices</span>
                    <span className="text-foreground">{s.invoiceCount}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Returns</span>
                    <span className="text-foreground">{s.returnCount}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Expenses</span>
                    <span className="text-foreground">{s.expenseCount}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Net sales</span>
                    <span className="text-foreground">{formatMoney(s.netSales)}</span>
                  </div>
                  {showProfit ? (
                    <div className="flex justify-between gap-2">
                      <span>Net after exp.</span>
                      <span className="text-foreground">
                        {formatMoney(s.netAfterExpenses ?? 0)}
                      </span>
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
                      disabled={!data || !s}
                      onClick={() => {
                        exportCsv();
                        setExportOpen(false);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV spreadsheet
                    </button>
                    <p className="px-2 pb-1.5 pt-1 text-[10px] leading-snug text-muted-foreground">
                      Summary + expenses files. For PDF use Print → Save as PDF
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
                  No data for this period
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
