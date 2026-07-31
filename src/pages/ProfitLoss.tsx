import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Loader2, Eye, RefreshCw, CircleDollarSign, Download } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { buildSimpleA4TableHtml } from '@/lib/print';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { cn } from '@/lib/utils';
import { getEditionShopFallback } from '@/lib/branding';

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
  const { formatMoney, formatDate, todayKey: shopToday, monthStartKey, timezone, enablePurchases, taxEnabled, showBatchExpiry, shopType } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => shopToday());
  const [data, setData] = useState<ProfitLossData | null>(null);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');

  // Guards against a stale (superseded) request overwriting fresher data when the
  // user changes filters again before the first response arrives.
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

  const handlePreview = () => {
    if (!data || !s) return;
    const summaryRows = [
      {
        line: taxEnabled
          ? 'Gross sales (ex-tax, after discounts)'
          : 'Gross sales (after discounts)',
        amount: formatMoney(s.grossSales),
      },
      ...(taxEnabled
        ? [{ line: 'Tax collected', amount: formatMoney(s.taxCollected || 0) }]
        : []),
      { line: 'Discounts given (informational)', amount: formatMoney(s.discountsTotal || 0) },
      {
        line: taxEnabled ? 'Sale returns (ex-tax)' : 'Sale returns',
        amount: formatMoney(s.saleReturnsTotal),
      },
      { line: 'Net sales (after returns)', amount: formatMoney(s.netSales) },
      ...(enablePurchases
        ? [{ line: 'Purchases (net stock-in)', amount: formatMoney(s.purchasesTotal) }]
        : []),
      { line: 'Expenses', amount: formatMoney(s.expensesTotal) },
      ...(showBatchExpiry
        ? [{ line: 'Expiry loss (disposed)', amount: formatMoney(s.expiryLossTotal ?? 0) }]
        : []),
      ...(showProfit
        ? [
            { line: 'Gross profit', amount: formatMoney(s.grossProfit ?? 0) },
            { line: 'Net profit', amount: formatMoney(s.netProfit ?? 0) },
            {
              line: showBatchExpiry
                ? 'Net after expenses & expiry loss'
                : 'Net after expenses',
              amount: formatMoney(s.netAfterExpenses ?? 0),
            },
          ]
        : []),
    ];
    setPreviewHtml(
      buildSimpleA4TableHtml({
        title: 'Profit & Loss',
        subtitle: `${from} → ${to} · ${s.invoiceCount} invoices · ${s.expenseCount} expenses${
          enablePurchases ? ' · Purchases = stock-in spend, not COGS' : ''
        }${categoryFilter ? ` · Expense detail filtered: ${categoryFilter}` : ''}`,
        shopName: settings?.companyName || getEditionShopFallback(shopType),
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
              total: formatMoney(c.total),
            })),
          },
          {
            title: categoryFilter ? `Expense Detail (${categoryFilter})` : 'Expense Detail',
            columns: [
              { key: 'date', label: 'Date' },
              { key: 'category', label: 'Category' },
              { key: 'description', label: 'Description' },
              { key: 'amount', label: 'Amount', align: 'right' },
            ],
            rows: filteredExpenses.map((e) => ({
              date: formatDate(e.date, 'short'),
              category: e.category || '—',
              description: e.description || '—',
              amount: formatMoney(e.amount),
            })),
          },
        ],
      })
    );
    setPreviewOpen(true);
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Profit & Loss"
        icon={CircleDollarSign}
        subtitle="Period P&L · Includes expired stock disposal loss"
        actions={
          <>
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Refresh
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={handlePreview} disabled={!data}>
              <Eye className="h-3.5 w-3.5 mr-1" />
              Preview
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={!data || !s}
              onClick={() => {
                if (!data || !s) return;
                const summaryRows = [
                  {
                    line: taxEnabled
                      ? 'Gross sales (ex-tax, after discounts)'
                      : 'Gross sales (after discounts)',
                    amount: s.grossSales,
                  },
                  ...(taxEnabled
                    ? [{ line: 'Tax collected', amount: s.taxCollected || 0 }]
                    : []),
                  { line: 'Discounts given (informational)', amount: s.discountsTotal || 0 },
                  {
                    line: taxEnabled ? 'Sale returns (ex-tax)' : 'Sale returns',
                    amount: s.saleReturnsTotal,
                  },
                  { line: 'Net sales (after returns)', amount: s.netSales },
                  ...(enablePurchases
                    ? [{ line: 'Purchases (stock-in)', amount: s.purchasesTotal }]
                    : []),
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
                    date: e.date ? formatDate(e.date, 'short') : '',
                    category: e.category || '',
                    description: e.description || '',
                    amount: e.amount,
                  }))
                );
                toast({
                  title: 'CSV exported',
                  description: `P&L summary (${n} lines) + expenses file`,
                });
              }}
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Export CSV
            </Button>
          </>
        }
      />

      <div className="shrink-0 rounded-md border bg-card p-3 grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">From</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9" />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">To</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9" />
        </div>
        {s && (
          <div className="col-span-2 flex items-end gap-1.5 flex-wrap">
            <Badge variant="secondary" className="h-8 tabular-nums">
              Invoices {s.invoiceCount}
            </Badge>
            <Badge variant="outline" className="h-8 tabular-nums">
              Returns {s.returnCount}
            </Badge>
            <Badge variant="outline" className="h-8 tabular-nums">
              Expenses {s.expenseCount}
            </Badge>
          </div>
        )}
      </div>

      {s && (
        <div
          className={`grid grid-cols-2 md:grid-cols-3 gap-2 shrink-0 ${
            showProfit ? 'xl:grid-cols-5 2xl:grid-cols-11' : 'xl:grid-cols-4 2xl:grid-cols-9'
          }`}
        >
          <div className="rounded-md border bg-card px-3 py-2">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Gross Sales</p>
            <p className="text-sm font-bold tabular-nums">{formatMoney(s.grossSales)}</p>
            <p className="text-[9px] text-muted-foreground">
              {taxEnabled ? 'Ex-tax · after discounts' : 'After discounts'}
            </p>
          </div>
          {taxEnabled && (
            <div className="rounded-md border bg-card px-3 py-2">
              <p className="text-[10px] uppercase font-bold text-muted-foreground">Tax Collected</p>
              <p className="text-sm font-bold tabular-nums">{formatMoney(s.taxCollected || 0)}</p>
            </div>
          )}
          <div className="rounded-md border bg-card px-3 py-2">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Discounts</p>
            <p className="text-sm font-bold tabular-nums">{formatMoney(s.discountsTotal || 0)}</p>
            <p className="text-[9px] text-muted-foreground">Informational only</p>
          </div>
          <div className="rounded-md border bg-card px-3 py-2">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Sale Returns</p>
            <p className="text-sm font-bold tabular-nums">{formatMoney(s.saleReturnsTotal)}</p>
            {taxEnabled && <p className="text-[9px] text-muted-foreground">Ex-tax</p>}
          </div>
          <div className="rounded-md border bg-card px-3 py-2">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Net Sales</p>
            <p className="text-sm font-bold tabular-nums">{formatMoney(s.netSales)}</p>
            <p className="text-[9px] text-muted-foreground">After returns</p>
          </div>
          {enablePurchases && (
            <div className="rounded-md border bg-card px-3 py-2">
              <p className="text-[10px] uppercase font-bold text-muted-foreground">Purchases</p>
              <p className="text-sm font-bold tabular-nums">{formatMoney(s.purchasesTotal)}</p>
            </div>
          )}
          <div className="rounded-md border bg-card px-3 py-2">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Expenses</p>
            <p className="text-sm font-bold tabular-nums">{formatMoney(s.expensesTotal)}</p>
          </div>
          {showBatchExpiry && (
            <div className="rounded-md border bg-card px-3 py-2 border-amber-500/30">
              <p className="text-[10px] uppercase font-bold text-muted-foreground">Expiry Loss</p>
              <p className="text-sm font-bold tabular-nums text-amber-800 dark:text-amber-200">
                {formatMoney(s.expiryLossTotal ?? 0)}
              </p>
            </div>
          )}
          {showProfit ? (
            <>
              <div className="rounded-md border bg-card px-3 py-2">
                <p className="text-[10px] uppercase font-bold text-muted-foreground">Gross Profit</p>
                <p className="text-sm font-bold tabular-nums">{formatMoney(s.grossProfit ?? 0)}</p>
              </div>
              <div className="rounded-md border bg-card px-3 py-2">
                <p className="text-[10px] uppercase font-bold text-muted-foreground">Net Profit</p>
                <p className="text-sm font-bold tabular-nums">{formatMoney(s.netProfit ?? 0)}</p>
              </div>
              <div className="rounded-md border bg-card px-3 py-2">
                <p className="text-[10px] uppercase font-bold text-muted-foreground">Net after Exp.</p>
                <p className="text-sm font-bold tabular-nums">{formatMoney(s.netAfterExpenses ?? 0)}</p>
                <p className="text-[9px] text-muted-foreground">
                  {showBatchExpiry ? 'After expenses & expiry' : 'After expenses'}
                </p>
              </div>
            </>
          ) : (
            <div className="rounded-md border bg-card px-3 py-2">
              <p className="text-[10px] uppercase font-bold text-muted-foreground">Gross Profit</p>
              <p className="text-sm font-bold tabular-nums text-muted-foreground">Hidden</p>
            </div>
          )}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1fr_1.2fr]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex items-center justify-between gap-2">
            <span>Expenses by Category</span>
            {categoryFilter && (
              <button
                type="button"
                className="normal-case font-normal text-[10px] text-muted-foreground hover:underline"
                onClick={() => setCategoryFilter(null)}
              >
                Clear filter
              </button>
            )}
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            {loading ? (
              <div className="flex h-24 items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Category</TableHead>
                    <TableHead className="h-8 text-xs text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!data?.expensesByCategory.length ? (
                    <TableRow>
                      <TableCell colSpan={2} className="h-20 text-center text-sm text-muted-foreground">
                        No expenses in range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.expensesByCategory.map((c) => (
                      <TableRow
                        key={c.category}
                        className={cn(
                          'text-sm cursor-pointer hover:bg-muted/50',
                          categoryFilter === c.category && 'bg-primary/10'
                        )}
                        onClick={() =>
                          setCategoryFilter((prev) => (prev === c.category ? null : c.category))
                        }
                      >
                        <TableCell className="py-1.5 font-medium">{c.category}</TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(c.total)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            Expense Detail
            {categoryFilter && (
              <span className="normal-case font-normal text-muted-foreground ml-2">{categoryFilter}</span>
            )}
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Date</TableHead>
                  <TableHead className="h-8 text-xs">Category</TableHead>
                  <TableHead className="h-8 text-xs">Description</TableHead>
                  <TableHead className="h-8 text-xs text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!filteredExpenses.length ? (
                  <TableRow>
                    <TableCell colSpan={4} className="h-20 text-center text-sm text-muted-foreground">
                      —
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredExpenses.map((e) => (
                    <TableRow key={e.id} className="text-sm">
                      <TableCell className="py-1.5 text-xs whitespace-nowrap">
                        {formatDate(e.date, 'short')}
                      </TableCell>
                      <TableCell className="py-1.5">{e.category || '—'}</TableCell>
                      <TableCell className="py-1.5 truncate max-w-[180px]">{e.description || '—'}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(e.amount)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Profit & Loss"
        html={previewHtml}
      />
    </PageShell>
  );
}
