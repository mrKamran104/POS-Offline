import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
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
  CircleDollarSign,
  Download,
  Printer,
  ZoomIn,
  ZoomOut,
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
import {
  htmlFromPreview,
  titleFromPrintHtml,
  type PrintPageOrientation,
} from '@/lib/print';
import { isFbrReady, mergePrintTemplate } from '@/lib/print/types';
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
  reportFilterInputClass,
  reportFilterSelectContentClass,
} from '@/components/ReportStudioAsideLayout';
import { ReportPeriodSelect } from '@/components/ReportPeriodSelect';
import { ReportMultiFilter } from '@/components/ReportMultiFilter';
import { ReportColumnsCollapsible } from '@/components/ReportColumnsCollapsible';
import { useReportPeriodRange } from '@/hooks/useReportPeriodRange';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { getEditionShopFallback } from '@/lib/branding';
import {
  pickReportColumns,
  reportSnColDefEntry,
  reportDateColMeta,
  reportDateTimeColMeta,
  formatReportDateTime,
  formatReportPeriod,
  formatReportDate,
  reportTimestampCells,
  reportAppliedFiltersLine,
  withReportSerial,
} from '@/lib/reportColumns';

const PREVIEW_ZOOM_STEPS = [0.75, 1, 1.25] as const;
type PreviewZoom = (typeof PREVIEW_ZOOM_STEPS)[number];

type ExpenseColKey = 'sn' | 'date' | 'dateTime' | 'category' | 'description' | 'method' | 'amount';

const EXPENSE_COL_DEFS: { key: ExpenseColKey; label: string; locked?: boolean }[] = [
  reportSnColDefEntry(),
  { key: 'category', label: 'Category' },
  { key: 'description', label: 'Description', locked: true },
  { key: 'method', label: 'Method' },
  reportDateColMeta(),
  reportDateTimeColMeta(),
  { key: 'amount', label: 'Amount', locked: true },
];

const DEFAULT_EXPENSE_COLS: ExpenseColKey[] = [
  'sn',
  'category',
  'description',
  'method',
  'dateTime',
  'amount',
];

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

type TaxRegisterData = {
  from: string | null;
  to: string | null;
  summary: {
    saleTax: number;
    saleReturnTax: number;
    netSaleTax: number;
    purchaseTax: number;
    purchaseReturnTax: number;
    netPurchaseTax: number;
    netPayable: number;
  };
  days: {
    day: string;
    saleTax: number;
    saleReturnTax: number;
    purchaseTax: number;
    purchaseReturnTax: number;
    netSaleTax: number;
    netPurchaseTax: number;
  }[];
};

export default function ProfitLoss() {
  const [searchParams, setSearchParams] = useSearchParams();
  const isTax = searchParams.get('view') === 'tax';
  const { canViewProfit } = usePermissions();
  const {
    formatAmount,
    formatMoney,
    timezone,
    enablePurchases,
    taxEnabled,
    showBatchExpiry,
    shopType,
  } = useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();
  const period = useReportPeriodRange();
  const { from, to } = period;
  const fbrReady = isFbrReady(mergePrintTemplate(settings?.templateConfig).fbr);

  const [data, setData] = useState<ProfitLossData | null>(null);
  const [taxData, setTaxData] = useState<TaxRegisterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [fbrExporting, setFbrExporting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [visibleExpenseCols, setVisibleExpenseCols] = useState<ExpenseColKey[]>(() => [
    ...DEFAULT_EXPENSE_COLS,
  ]);
  const [columnsOpen, setColumnsOpen] = useState(false);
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

  // Guards against a stale request overwriting fresher data when filters change quickly.
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setCategoryFilter([]);
    try {
      if (isTax) {
        const result = (await api.getTaxRegisterReport({ from, to, tz: timezone })) as TaxRegisterData;
        if (requestIdRef.current === requestId) {
          setTaxData(result);
          setData(null);
        }
      } else {
        const result = (await api.getProfitLossReport({ from, to, tz: timezone })) as ProfitLossData;
        if (requestIdRef.current === requestId) {
          setData(result);
          setTaxData(null);
        }
      }
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        toast({
          title: isTax ? 'Failed to load tax register' : 'Failed to load profit / loss',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, [from, to, timezone, toast, isTax]);

  useEffect(() => {
    void load();
  }, [load]);

  const showProfit = !!(data?.showProfit && canViewProfit);
  const s = data?.summary;

  const filteredExpenses = useMemo(() => {
    const rows = data?.expenseRows || [];
    if (!categoryFilter.length) return rows;
    const set = new Set(categoryFilter);
    return rows.filter((e) => set.has((e.category || '').trim()));
  }, [data, categoryFilter]);

  const summaryRows = useMemo(() => {
    if (!s) return [];
    const bills = s.invoiceCount;
    const retBills = s.returnCount;
    const expN = s.expenseCount;
    const minus = (n: number) => -Math.abs(Number(n) || 0);
    return [
      {
        line: taxEnabled
          ? `Sales — ${bills} bill${bills === 1 ? '' : 's'} (ex-tax)`
          : `Sales — ${bills} bill${bills === 1 ? '' : 's'}`,
        amount: s.grossSales,
      },
      {
        line: taxEnabled
          ? `Sale returns — ${retBills} bill${retBills === 1 ? '' : 's'} (ex-tax)`
          : `Sale returns — ${retBills} bill${retBills === 1 ? '' : 's'}`,
        amount: minus(s.saleReturnsTotal),
      },
      { line: 'Net sales', amount: s.netSales },
      {
        line: `Expenses — ${expN} entr${expN === 1 ? 'y' : 'ies'}`,
        amount: minus(s.expensesTotal),
      },
      ...(showBatchExpiry
        ? [{ line: 'Expiry loss', amount: minus(s.expiryLossTotal ?? 0) }]
        : []),
      ...(showProfit
        ? [
            { line: 'Gross profit (on sale bills)', amount: s.grossProfit ?? 0 },
            {
              line: `Profit reversed on returns — ${retBills} bill${retBills === 1 ? '' : 's'} (margin only, not sale value)`,
              amount: minus((s.grossProfit ?? 0) - (s.netProfit ?? 0)),
            },
            { line: 'Profit after return margin', amount: s.netProfit ?? 0 },
            {
              line: showBatchExpiry
                ? 'Net after expenses & expiry'
                : 'Net after expenses',
              amount: s.netAfterExpenses ?? 0,
            },
          ]
        : []),
      ...(taxEnabled ? [{ line: 'Tax collected (not profit)', amount: s.taxCollected || 0 }] : []),
      { line: 'Discounts given (already in sales)', amount: s.discountsTotal || 0 },
      ...(enablePurchases ? [{ line: 'Purchases (stock-in, not COGS)', amount: s.purchasesTotal }] : []),
    ];
  }, [s, taxEnabled, enablePurchases, showBatchExpiry, showProfit]);

  const toggleExpenseCol = (key: ExpenseColKey) => {
    const def = EXPENSE_COL_DEFS.find((c) => c.key === key);
    if (def?.locked) return;
    setVisibleExpenseCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const taxReportPayload = useMemo((): JsreportTablePayload | null => {
    if (!isTax || !taxData) return null;
    const period = formatReportPeriod(from, to);
    const sm = taxData.summary;
    const days = taxData.days;
    const showPurch = enablePurchases;
    const columns = [
      { key: 'day', label: 'Day' },
      { key: 'saleTax', label: 'Sale tax', align: 'right' as const, hug: true },
      { key: 'saleReturnTax', label: 'Sale ret. tax', align: 'right' as const, hug: true },
      { key: 'netSaleTax', label: 'Net sale tax', align: 'right' as const, hug: true },
      ...(showPurch
        ? [
            { key: 'purchaseTax', label: 'Purchase tax', align: 'right' as const, hug: true },
            { key: 'purchaseReturnTax', label: 'Pur. ret. tax', align: 'right' as const, hug: true },
            { key: 'netPurchaseTax', label: 'Net pur. tax', align: 'right' as const, hug: true },
          ]
        : []),
    ];
    return simpleA4ToJsreport({
      title: 'Tax Register',
      period,
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      shopAddress: settings?.address || null,
      shopPhone: settings?.phone || null,
      shopEmail: settings?.email || null,
      logoUrl,
      subtitle: showPurch
        ? 'Sale tax minus sale-return tax, versus purchase tax minus purchase-return tax.'
        : 'Sale tax minus sale-return tax for the period.',
      kpis: [
        { label: 'Sale tax', value: formatMoney(sm.saleTax) },
        { label: 'Sale return tax', value: formatMoney(sm.saleReturnTax) },
        { label: 'Net sale tax', value: formatMoney(sm.netSaleTax) },
        ...(showPurch
          ? [
              { label: 'Purchase tax', value: formatMoney(sm.purchaseTax) },
              { label: 'Net purchase tax', value: formatMoney(sm.netPurchaseTax) },
              {
                label: 'Net payable',
                value: formatMoney(sm.netPayable),
                hint: 'Sale tax − purchase tax',
              },
            ]
          : []),
      ],
      tableTitle: 'Day-wise tax',
      columns,
      rows: days.map((d) => ({
        day: formatReportDate(d.day),
        saleTax: formatAmount(d.saleTax),
        saleReturnTax: formatAmount(d.saleReturnTax),
        netSaleTax: formatAmount(d.netSaleTax),
        ...(showPurch
          ? {
              purchaseTax: formatAmount(d.purchaseTax),
              purchaseReturnTax: formatAmount(d.purchaseReturnTax),
              netPurchaseTax: formatAmount(d.netPurchaseTax),
            }
          : {}),
      })),
      totalsRow: days.length
        ? {
            day: 'Total',
            saleTax: formatAmount(sm.saleTax),
            saleReturnTax: formatAmount(sm.saleReturnTax),
            netSaleTax: formatAmount(sm.netSaleTax),
            ...(showPurch
              ? {
                  purchaseTax: formatAmount(sm.purchaseTax),
                  purchaseReturnTax: formatAmount(sm.purchaseReturnTax),
                  netPurchaseTax: formatAmount(sm.netPurchaseTax),
                }
              : {}),
          }
        : undefined,
      printedAt: formatReportDateTime(new Date()),
      orientation: pageOrientation,
    });
  }, [
    isTax,
    taxData,
    from,
    to,
    enablePurchases,
    settings?.companyName,
    settings?.address,
    settings?.phone,
    settings?.email,
    shopType,
    logoUrl,
    formatAmount,
    formatMoney,
    pageOrientation,
  ]);

  const pnlReportPayload = useMemo((): JsreportTablePayload | null => {
    if (isTax || !data || !s) return null;
    const rangeLabel = formatReportPeriod(from, to);
    const showExpense = new Set(visibleExpenseCols);
    showExpense.add('description');
    const expenseColMeta: { key: ExpenseColKey; label: string; align?: 'left' | 'right'; hug?: boolean }[] = [
      { key: 'category', label: 'Category', hug: true },
      { key: 'description', label: 'Description' },
      { key: 'method', label: 'Method', hug: true },
      { ...reportDateColMeta(), hug: true },
      { ...reportDateTimeColMeta(), hug: true },
      { key: 'amount', label: 'Amount', align: 'right', hug: true },
    ];
    const finalLine = showBatchExpiry ? 'Net after expenses & expiry' : 'Net after expenses';
    const infoKeys = new Set([
      'Tax collected (not profit)',
      'Discounts given (already in sales)',
      'Purchases (stock-in, not COGS)',
    ]);
    const stmtRows = summaryRows
      .filter((r) => r.line !== finalLine && !infoKeys.has(r.line))
      .map((r) => ({
        particulars: r.line,
        amount: formatAmount(r.amount),
      }));
    const netRow = summaryRows.find((r) => r.line === finalLine);
    const infoRows = summaryRows.filter((r) => infoKeys.has(r.line));
    const sections = [
      ...(infoRows.length
        ? [
            {
              title: 'Reference — not minus from profit',
              columns: [
                { key: 'particulars', label: 'Particulars' },
                { key: 'amount', label: 'Amount', align: 'right' as const, hug: true },
              ],
              rows: infoRows.map((r) => ({
                particulars: r.line,
                amount: formatAmount(r.amount),
              })),
            },
          ]
        : []),
      ...(data.expensesByCategory.length
        ? [
            {
              title: 'Expenses by category',
              columns: [
                { key: 'category', label: 'Category' },
                { key: 'total', label: 'Amount', align: 'right' as const, hug: true },
              ],
              rows: data.expensesByCategory.map((c) => ({
                category: c.category,
                total: formatAmount(c.total),
              })),
              totalsRow: {
                category: 'Total expenses',
                total: formatAmount(
                  data.expensesByCategory.reduce((sum, c) => sum + (Number(c.total) || 0), 0)
                ),
              },
            },
          ]
        : []),
      ...(filteredExpenses.length
        ? [
            {
              title: categoryFilter.length
                ? `Expense list — ${categoryFilter.join(', ')}`
                : 'Expense list',
              columns: pickReportColumns(expenseColMeta, showExpense),
              rows: withReportSerial(
                filteredExpenses.map((e) => ({
                  ...reportTimestampCells(e.date),
                  category: e.category || '—',
                  description: e.description || '—',
                  method: e.method || '—',
                  amount: formatAmount(e.amount),
                }))
              ),
              totalsRow: {
                sn: '',
                category: 'Total',
                description: '',
                method: '',
                date: '',
                dateTime: '',
                amount: formatAmount(
                  filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
                ),
              },
            },
          ]
        : []),
    ];
    return simpleA4ToJsreport({
      title: 'Profit & Loss',
      period: rangeLabel,
      filters: reportAppliedFiltersLine([{ label: 'Category', on: categoryFilter }]),
      shopName: settings?.companyName || getEditionShopFallback(shopType),
      shopAddress: settings?.address || null,
      shopPhone: settings?.phone || null,
      shopEmail: settings?.email || null,
      logoUrl,
      subtitle: taxEnabled
        ? 'Sales and returns are ex-tax. Minus amounts are deducted. Discount is already in sales. Tax is shown separately — not profit.'
        : 'Minus amounts are deducted. Discount is already in sales.',
      kpis: [
        {
          label: 'Sale bills',
          value: String(s.invoiceCount),
          hint: formatMoney(s.grossSales),
        },
        {
          label: 'Return bills',
          value: String(s.returnCount),
          hint: formatMoney(s.saleReturnsTotal),
        },
        {
          label: 'Expense entries',
          value: String(s.expenseCount),
          hint: formatMoney(s.expensesTotal),
        },
        { label: 'Net sales', value: formatMoney(s.netSales) },
        ...(taxEnabled
          ? [{ label: 'Tax collected', value: formatMoney(s.taxCollected || 0) }]
          : []),
        ...(showProfit
          ? [{ label: 'Net after expenses', value: formatMoney(s.netAfterExpenses ?? s.netProfit ?? 0) }]
          : []),
      ],
      tableTitle: 'How the period adds up',
      columns: [
        { key: 'particulars', label: 'Particulars' },
        { key: 'amount', label: 'Amount', align: 'right', hug: true },
      ],
      rows: stmtRows,
      totalsRow: netRow
        ? { particulars: finalLine, amount: formatAmount(netRow.amount) }
        : undefined,
      sections,
      printedAt: formatReportDateTime(new Date()),
      orientation: pageOrientation,
    });
  }, [
    isTax,
    data,
    s,
    from,
    to,
    enablePurchases,
    taxEnabled,
    showBatchExpiry,
    categoryFilter,
    settings?.companyName,
    settings?.address,
    settings?.phone,
    settings?.email,
    shopType,
    logoUrl,
    summaryRows,
    filteredExpenses,
    visibleExpenseCols,
    formatAmount,
    formatMoney,
    showProfit,
    pageOrientation,
  ]);

  const reportPayload = isTax ? taxReportPayload : pnlReportPayload;

  const { html: reportHtml, loading: reportRenderLoading } = useJsreportHtml(
    reportPayload,
    pageOrientation
  );

  const printReport = useCallback(() => {
    if (!reportHtml) return;
    const ok = openPrintDocument(
      htmlFromPreview(previewRef.current, reportHtml),
      titleFromPrintHtml(reportHtml, isTax ? 'Tax Register' : 'Profit & Loss')
    );
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups to print this report.',
        variant: 'destructive',
      });
    }
  }, [reportHtml, toast, isTax]);

  const exportFbrSummary = useCallback(async () => {
    if (!fbrReady) return;
    setFbrExporting(true);
    try {
      const result = await api.downloadFbrSummaryCsv({ from, to, tz: timezone });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename.endsWith('.csv') ? result.filename : `${result.filename}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast({
        title: 'FBR summary exported',
        description: `${result.count} bill(s) · submitted ${result.submitted} · pending ${result.pending} · failed ${result.failed}`,
      });
    } catch (error: unknown) {
      toast({
        title: 'FBR export failed',
        description: getErrorMessage(error, 'Check Settings → FBR token/NTN'),
        variant: 'destructive',
      });
    } finally {
      setFbrExporting(false);
    }
  }, [fbrReady, from, to, timezone, toast]);

  const exportCsv = useCallback(() => {
    if (isTax && taxData) {
      const sm = taxData.summary;
      const n = downloadCsv(
        `tax-register-${from}_to_${to}.csv`,
        [
          { key: 'day', label: 'Day' },
          { key: 'saleTax', label: 'Sale tax' },
          { key: 'saleReturnTax', label: 'Sale return tax' },
          { key: 'netSaleTax', label: 'Net sale tax' },
          ...(enablePurchases
            ? [
                { key: 'purchaseTax', label: 'Purchase tax' },
                { key: 'purchaseReturnTax', label: 'Purchase return tax' },
                { key: 'netPurchaseTax', label: 'Net purchase tax' },
              ]
            : []),
        ],
        taxData.days.map((d) => ({
          day: formatReportDate(d.day),
          saleTax: d.saleTax,
          saleReturnTax: d.saleReturnTax,
          netSaleTax: d.netSaleTax,
          purchaseTax: d.purchaseTax,
          purchaseReturnTax: d.purchaseReturnTax,
          netPurchaseTax: d.netPurchaseTax,
        }))
      );
      toast({
        title: 'CSV exported',
        description: n ? `${n} day(s). Net payable ${sm.netPayable}` : 'No day rows',
      });
      return;
    }
    if (!data || !s) return;
    const n = downloadCsv(
      `profit-loss-${from}_to_${to}.csv`,
      [
        { key: 'line', label: 'Particulars' },
        { key: 'amount', label: 'Amount' },
      ],
      summaryRows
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
    isTax,
    taxData,
    data,
    s,
    from,
    to,
    taxEnabled,
    enablePurchases,
    showBatchExpiry,
    showProfit,
    summaryRows,
    filteredExpenses,
    toast,
  ]);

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
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[300px_1fr]">
          <aside className="flex min-h-0 flex-col overflow-hidden border-b bg-muted/15 lg:border-b-0 lg:border-r">
            <ReportStudioAsideHeader />
            <ReportStudioAsideScroll>
              <ReportStudioFilterSection>
                <ReportFilterField label="Report">
                  <Select
                    value={isTax ? 'tax' : 'pnl'}
                    onValueChange={(v) => {
                      const next = new URLSearchParams(searchParams);
                      if (v === 'tax') next.set('view', 'tax');
                      else next.delete('view');
                      setSearchParams(next, { replace: true });
                    }}
                  >
                    <SelectTrigger className={reportFilterInputClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={reportFilterSelectContentClass}>
                      <SelectItem value="pnl">Profit & Loss</SelectItem>
                      <SelectItem value="tax">Tax Register</SelectItem>
                    </SelectContent>
                  </Select>
                </ReportFilterField>
                <ReportPeriodSelect
                  idPrefix={isTax ? 'tax' : 'pnl'}
                  preset={period.preset}
                  onPresetChange={period.setPreset}
                  customStart={period.customStart}
                  customEnd={period.customEnd}
                  onCustomStartChange={period.setCustomStart}
                  onCustomEndChange={period.setCustomEnd}
                />
                {!isTax && (
                  <>
                    <ReportMultiFilter
                      label="Expense category"
                      options={(data?.expensesByCategory || []).map((c) => c.category).filter(Boolean)}
                      selected={categoryFilter}
                      onChange={setCategoryFilter}
                    />
                    <ReportColumnsCollapsible
                      defs={EXPENSE_COL_DEFS}
                      visible={visibleExpenseCols}
                      onToggle={(k) => toggleExpenseCol(k as ExpenseColKey)}
                      open={columnsOpen}
                      onOpenChange={setColumnsOpen}
                    />
                  </>
                )}
              </ReportStudioFilterSection>
            </ReportStudioAsideScroll>
          </aside>

          <section className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-neutral-200/70 dark:bg-neutral-950/50">
            <div className="grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 bg-card px-2">
              <div className="min-w-0" />
              <ReportPreviewPageNav
                currentPage={previewPages.currentPage}
                totalPages={previewPages.totalPages}
                disabled={isTax ? !taxData : !data}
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
                  <PopoverContent
                    align="end"
                    className={cn('p-1', isTax && fbrReady ? 'w-56' : 'w-44')}
                  >
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                      disabled={isTax ? !taxData : !data || !s}
                      onClick={() => {
                        exportCsv();
                        setExportOpen(false);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {isTax ? 'Tax register CSV' : 'CSV spreadsheet'}
                    </button>
                    {isTax && fbrReady ? (
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                        disabled={fbrExporting || !taxData}
                        onClick={() => {
                          void exportFbrSummary().then(() => setExportOpen(false));
                        }}
                      >
                        {fbrExporting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        FBR summary CSV
                      </button>
                    ) : null}
                    <p className="px-2 pb-1.5 pt-1 text-[10px] leading-snug text-muted-foreground">
                      {isTax
                        ? fbrReady
                          ? 'Day-wise tax, or bill list with FBR # / status for the same period.'
                          : 'Day-wise tax. For PDF use Print → Save as PDF'
                        : 'Summary + expenses files. For PDF use Print → Save as PDF'}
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
              {loading ? (
                <div className="flex h-full items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : reportRenderLoading ? (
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
