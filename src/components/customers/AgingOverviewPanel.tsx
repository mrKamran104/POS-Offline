import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { renderJsreportHtml, simpleA4ToJsreport } from '@/lib/reportJsreport';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import {
  reportAppliedFiltersLine,
  reportShopChrome,
} from '@/lib/reportColumns';

export type AgingRow = {
  customerId: string;
  customerName: string;
  phone: string;
  balance: number;
  daysOutstanding: number;
  bucket: string;
  oldestCreditAt?: string | null;
};

type AgingData = {
  rows: AgingRow[];
  buckets: Record<string, number>;
  totalBalance: number;
};

const BUCKET_KEYS = ['0-30', '31-60', '61-90', '90+'] as const;
type BucketKey = (typeof BUCKET_KEYS)[number];

type AgingOverviewPanelProps = {
  onSelectCustomer: (customerId: string, row?: AgingRow) => void;
};

export type AgingOverviewHandle = {
  refresh: () => void;
  preview: () => void;
};

/** Receivables aging list for Customer Master `?view=aging`. */
export const AgingOverviewPanel = forwardRef<AgingOverviewHandle, AgingOverviewPanelProps>(
  function AgingOverviewPanel({ onSelectCustomer }, ref) {
    const { formatAmount, formatDate, shopType } = useShopLocale();
    const { settings, logoUrl } = usePrintAssets();
    const { toast } = useToast();
    const [data, setData] = useState<AgingData | null>(null);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [minBalance, setMinBalance] = useState('');
    const [bucketFilter, setBucketFilter] = useState<BucketKey | 'all'>('all');
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewHtml, setPreviewHtml] = useState('');
    const [previewLoading, setPreviewLoading] = useState(false);

    const load = useCallback(async () => {
      setLoading(true);
      try {
        const data = (await api.getAgingReport()) as AgingData;
        setData(data);
      } catch (error: unknown) {
        toast({
          title: 'Failed to load aging report',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
      }
    }, [toast]);

    useEffect(() => {
      void load();
    }, [load]);

    const filteredRows = useMemo(() => {
      const rows = data?.rows || [];
      const q = search.trim().toLowerCase();
      const min = minBalance.trim() === '' ? null : Number(minBalance);
      return rows.filter((r) => {
        if (bucketFilter !== 'all' && r.bucket !== bucketFilter) return false;
        if (min != null && !Number.isNaN(min) && r.balance < min) return false;
        if (!q) return true;
        return (
          (r.customerName || '').toLowerCase().includes(q) ||
          (r.phone || '').toLowerCase().includes(q)
        );
      });
    }, [data, search, minBalance, bucketFilter]);

    // Preview must total what's actually printed — `data.totalBalance` / `data.buckets`
    // are unfiltered period totals and would mislead once search/min-balance/bucket
    // filters are applied (screen already shows filteredRows only).
    const filteredTotals = useMemo(() => {
      const buckets: Record<string, number> = {};
      let total = 0;
      for (const r of filteredRows) {
        total += Number(r.balance) || 0;
        buckets[r.bucket] = (buckets[r.bucket] || 0) + (Number(r.balance) || 0);
      }
      return { total, buckets };
    }, [filteredRows]);

    const isFiltered =
      !!search.trim() || !!minBalance.trim() || bucketFilter !== 'all';

    const handlePreview = useCallback(async () => {
      if (!data) return;
      setPreviewOpen(true);
      setPreviewHtml('');
      setPreviewLoading(true);
      try {
        const html = await renderJsreportHtml(
          simpleA4ToJsreport({
          title: 'Receivables Aging',
          ...reportShopChrome(settings, shopType, logoUrl),
          filters: reportAppliedFiltersLine([
            { label: 'Search', on: search },
            { label: 'Bucket', on: bucketFilter !== 'all' ? bucketFilter : '' },
            { label: 'Min balance', on: minBalance },
          ]),
          kpis: [
            { label: 'Accounts', value: String(filteredRows.length) },
            {
              label: isFiltered ? 'Filtered due' : 'Outstanding',
              value: formatAmount(filteredTotals.total),
            },
            ...BUCKET_KEYS.filter((k) => (filteredTotals.buckets[k] || 0) > 0).map((k) => ({
              label: k,
              value: formatAmount(filteredTotals.buckets[k] || 0),
            })),
          ],
          columns: [
            { key: 'customerName', label: 'Customer', hug: false },
            { key: 'phone', label: 'Phone', hug: true },
            { key: 'balance', label: 'Balance', align: 'right', hug: true },
            { key: 'daysOutstanding', label: 'Days', align: 'right', hug: true },
            { key: 'bucket', label: 'Bucket', hug: true },
            { key: 'oldest', label: 'Oldest', hug: true },
          ],
          rows: filteredRows.map((r) => ({
            customerName: r.customerName,
            phone: r.phone,
            balance: formatAmount(r.balance),
            daysOutstanding: r.daysOutstanding,
            bucket: r.bucket,
            oldest: r.oldestCreditAt ? formatDate(r.oldestCreditAt, 'short') : '—',
          })),
          totalsRow: {
            customerName: 'Total',
            phone: '',
            balance: formatAmount(filteredTotals.total),
            daysOutstanding: '',
            bucket: '',
            oldest: '',
          },
        })
        );
        setPreviewHtml(html);
      } catch (err) {
        setPreviewOpen(false);
        toast({
          title: 'Preview failed',
          description: getErrorMessage(err),
          variant: 'destructive',
        });
      } finally {
        setPreviewLoading(false);
      }
    }, [
      data,
      filteredRows,
      filteredTotals,
      formatDate,
      formatAmount,
      isFiltered,
      search,
      minBalance,
      bucketFilter,
      settings,
      logoUrl,
      shopType,
      toast,
    ]);

    useImperativeHandle(
      ref,
      () => ({
        refresh: () => {
          void load();
        },
        preview: handlePreview,
      }),
      [load, handlePreview]
    );

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
        <div className="shrink-0 rounded-md border bg-card p-3 grid grid-cols-2 md:grid-cols-4 gap-2">
          <div className="flex flex-col gap-1 col-span-2">
            <Label className="text-xs font-semibold">Search</Label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name or phone…"
              className="h-9"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Min balance</Label>
            <Input
              type="number"
              min={0}
              value={minBalance}
              onChange={(e) => setMinBalance(e.target.value)}
              placeholder="Optional"
              className="h-9"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setBucketFilter('all')}
            className={cn(
              'rounded-md border px-3 py-2 text-left transition-colors',
              bucketFilter === 'all' ? 'border-primary bg-primary/10' : 'bg-card hover:bg-muted/40'
            )}
          >
            <p className="text-[10px] uppercase font-bold text-muted-foreground">
              {isFiltered ? 'Visible' : 'Total'}
            </p>
            <p className="text-sm font-bold tabular-nums">
              {formatAmount(isFiltered ? filteredTotals.total : data?.totalBalance || 0)}
            </p>
          </button>
          {BUCKET_KEYS.map((k) => (
            <button
              type="button"
              key={k}
              onClick={() => setBucketFilter((prev) => (prev === k ? 'all' : k))}
              className={cn(
                'rounded-md border px-3 py-2 text-left transition-colors',
                bucketFilter === k ? 'border-primary bg-primary/10' : 'bg-card hover:bg-muted/40'
              )}
            >
              <p className="text-[10px] uppercase font-bold text-muted-foreground">{k} days</p>
              <p className="text-sm font-bold tabular-nums">
                {formatAmount(
                  isFiltered ? filteredTotals.buckets[k] || 0 : data?.buckets[k] || 0
                )}
              </p>
            </button>
          ))}
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex items-center gap-2">
            Debtors
            {data && (
              <Badge variant="secondary" className="normal-case font-normal">
                {filteredRows.length}
              </Badge>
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
                    <TableHead className="h-8 text-xs">Customer</TableHead>
                    <TableHead className="h-8 text-xs hidden sm:table-cell">Phone</TableHead>
                    <TableHead className="h-8 text-xs text-right">Balance</TableHead>
                    <TableHead className="h-8 text-xs text-right">Days</TableHead>
                    <TableHead className="h-8 text-xs">Bucket</TableHead>
                    <TableHead className="h-8 text-xs hidden md:table-cell">Oldest</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!filteredRows.length ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-20 text-center text-sm text-muted-foreground">
                        No outstanding credit balances.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredRows.map((r) => (
                      <TableRow
                        key={r.customerId}
                        className="text-sm cursor-pointer hover:bg-muted/50"
                        onClick={() => onSelectCustomer(r.customerId, r)}
                      >
                        <TableCell className="py-1.5 font-medium">{r.customerName}</TableCell>
                        <TableCell className="py-1.5 font-mono text-xs hidden sm:table-cell">
                          {r.phone}
                        </TableCell>
                        <TableCell className="py-1.5 text-right font-bold tabular-nums">
                          {formatAmount(r.balance)}
                        </TableCell>
                        <TableCell className="py-1.5 text-right tabular-nums">{r.daysOutstanding}</TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground">{r.bucket}</TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground hidden md:table-cell">
                          {r.oldestCreditAt ? formatDate(r.oldestCreditAt, 'short') : '—'}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </div>

        <ReportPreviewDialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          title="Receivables Aging"
          html={previewLoading ? '' : previewHtml}
        />
      </div>
    );
  }
);
