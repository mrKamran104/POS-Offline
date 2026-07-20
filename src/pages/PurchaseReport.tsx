import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { api } from '@/lib/api';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Eye, RefreshCw, ClipboardList, Download } from 'lucide-react';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { buildSimpleA4TableHtml } from '@/lib/print';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { cn } from '@/lib/utils';

type LineItem = {
  productName?: string;
  quantity?: number;
  tradePrice?: number;
  total?: number;
  unit?: string;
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

type Tab = 'purchases' | 'returns';

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function monthStart() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function PurchaseReport() {
  useEnsurePOSData('suppliers');
  const { suppliers } = usePOS();
  const { formatMoney, formatDate } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();

  const [tab, setTab] = useState<Tab>('purchases');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayKey);
  const [supplierId, setSupplierId] = useState('');
  const [data, setData] = useState<PurchaseReportData | null>(null);
  const [returnsData, setReturnsData] = useState<PurchaseReturnsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setSelectedId(null);
    try {
      const params = {
        from: from || undefined,
        to: to || undefined,
        supplierId: supplierId || undefined,
      };
      if (tab === 'purchases') {
        setData((await api.getPurchaseReport(params)) as PurchaseReportData);
      } else {
        setReturnsData((await api.getPurchaseReturnsReport(params)) as PurchaseReturnsData);
      }
    } catch (error: unknown) {
      toast({
        title: tab === 'purchases' ? 'Failed to load purchase report' : 'Failed to load purchase returns',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [from, to, supplierId, tab, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedPurchase = data?.rows.find((r) => r.id === selectedId) ?? null;
  const selectedReturn = returnsData?.rows.find((r) => r.id === selectedId) ?? null;
  const selectedItems =
    tab === 'purchases' ? selectedPurchase?.items ?? [] : selectedReturn?.items ?? [];

  const lineItemSection =
    selectedId && selectedItems.length
      ? [
          {
            title: `Line Items · ${
              tab === 'purchases'
                ? selectedPurchase?.purchaseNumber || ''
                : selectedReturn?.returnNumber || ''
            }`,
            columns: [
              { key: 'productName', label: 'Item' },
              { key: 'quantity', label: 'Qty', align: 'right' as const },
              { key: 'price', label: 'Price', align: 'right' as const },
              { key: 'total', label: 'Total', align: 'right' as const },
            ],
            rows: selectedItems.map((item) => {
              const price =
                item.tradePrice ?? (item as { costPrice?: number }).costPrice ?? 0;
              const total =
                item.total ?? (item.quantity || 0) * price;
              return {
                productName: item.productName || '—',
                quantity: item.quantity ?? 0,
                price: formatMoney(price),
                total: formatMoney(total),
              };
            }),
          },
        ]
      : undefined;

  const handlePreview = () => {
    if (tab === 'purchases') {
      if (!data) return;
      setPreviewHtml(
        buildSimpleA4TableHtml({
          title: 'Purchase Report',
          subtitle: `${from || '…'} → ${to || '…'} · ${data.totals.count} bills · ${formatMoney(data.totals.total)}`,
          shopName: settings?.companyName || 'Payilo POS',
          columns: [
            { key: 'purchaseNumber', label: 'Bill #' },
            { key: 'supplierName', label: 'Supplier' },
            { key: 'itemCount', label: 'Lines', align: 'right' },
            { key: 'total', label: 'Total', align: 'right' },
            { key: 'createdAt', label: 'Date' },
          ],
          rows: data.rows.map((r) => ({
            purchaseNumber: r.purchaseNumber,
            supplierName: r.supplierName,
            itemCount: r.itemCount,
            total: formatMoney(r.total),
            createdAt: formatDate(r.createdAt, 'short'),
          })),
          sections: lineItemSection,
        })
      );
    } else {
      if (!returnsData) return;
      setPreviewHtml(
        buildSimpleA4TableHtml({
          title: 'Purchase Returns Report',
          subtitle: `${from || '…'} → ${to || '…'} · ${returnsData.totals.count} returns · ${formatMoney(returnsData.totals.total)}`,
          shopName: settings?.companyName || 'Payilo POS',
          columns: [
            { key: 'returnNumber', label: 'Return #' },
            { key: 'purchaseNumber', label: 'Bill #' },
            { key: 'supplierName', label: 'Supplier' },
            { key: 'itemCount', label: 'Lines', align: 'right' },
            { key: 'total', label: 'Total', align: 'right' },
            { key: 'createdAt', label: 'Date' },
          ],
          rows: returnsData.rows.map((r) => ({
            returnNumber: r.returnNumber,
            purchaseNumber: r.purchaseNumber || '—',
            supplierName: r.supplierName,
            itemCount: r.itemCount,
            total: formatMoney(r.total),
            createdAt: formatDate(r.createdAt, 'short'),
          })),
          sections: lineItemSection,
        })
      );
    }
    setPreviewOpen(true);
  };

  const totals = tab === 'purchases' ? data?.totals : returnsData?.totals;
  const canPreview = tab === 'purchases' ? !!data : !!returnsData;

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Purchase Report"
        icon={ClipboardList}
        subtitle="Purchases · Returns · Line detail"
        actions={
          <>
            <div className="flex rounded-md border overflow-hidden">
              <Button
                type="button"
                size="sm"
                variant={tab === 'purchases' ? 'default' : 'ghost'}
                className="h-8 rounded-none"
                onClick={() => setTab('purchases')}
              >
                Purchases
              </Button>
              <Button
                type="button"
                size="sm"
                variant={tab === 'returns' ? 'default' : 'ghost'}
                className="h-8 rounded-none"
                onClick={() => setTab('returns')}
              >
                Purchase Returns
              </Button>
            </div>
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={handlePreview}
              disabled={!canPreview}
            >
              <Eye className="h-3.5 w-3.5 mr-1" />
              Preview
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={!canPreview}
              onClick={() => {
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
                      date: r.createdAt || '',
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
                      date: r.createdAt || '',
                      supplier: r.supplierName || '',
                      items: r.items?.length ?? 0,
                      total: r.total,
                    }))
                  );
                  toast({ title: 'CSV exported', description: `${n} return(s)` });
                }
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
        <div className="flex flex-col gap-1 col-span-2">
          <Label className="text-xs font-semibold">Supplier</Label>
          <Select value={supplierId || '__all__'} onValueChange={(v) => setSupplierId(v === '__all__' ? '' : v)}>
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All suppliers</SelectItem>
              {suppliers.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {totals && (
        <div className="flex flex-wrap gap-1.5 shrink-0">
          <Badge variant="secondary" className="h-7 tabular-nums">
            {tab === 'purchases' ? 'Bills' : 'Returns'} {totals.count}
          </Badge>
          <Badge variant="outline" className="h-7 tabular-nums">
            Total {formatMoney(totals.total)}
          </Badge>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.4fr_1fr]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            {tab === 'purchases' ? 'Purchases' : 'Purchase Returns'}
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            {loading ? (
              <div className="flex h-24 items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : tab === 'purchases' ? (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Bill #</TableHead>
                    <TableHead className="h-8 text-xs">Supplier</TableHead>
                    <TableHead className="h-8 text-xs text-center">Lines</TableHead>
                    <TableHead className="h-8 text-xs text-right">Total</TableHead>
                    <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!data?.rows.length ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                        No purchases in range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.rows.map((r) => (
                      <TableRow
                        key={r.id}
                        className={cn(
                          'text-sm cursor-pointer',
                          selectedId === r.id && 'bg-primary/10'
                        )}
                        onClick={() => setSelectedId(r.id)}
                      >
                        <TableCell className="py-1.5 font-mono text-xs">{r.purchaseNumber}</TableCell>
                        <TableCell className="py-1.5">{r.supplierName}</TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{r.itemCount}</TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(r.total)}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                          {formatDate(r.createdAt, 'short')}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Return #</TableHead>
                    <TableHead className="h-8 text-xs">Supplier</TableHead>
                    <TableHead className="h-8 text-xs text-center">Lines</TableHead>
                    <TableHead className="h-8 text-xs text-right">Total</TableHead>
                    <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!returnsData?.rows.length ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                        No purchase returns in range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    returnsData.rows.map((r) => (
                      <TableRow
                        key={r.id}
                        className={cn(
                          'text-sm cursor-pointer',
                          selectedId === r.id && 'bg-primary/10'
                        )}
                        onClick={() => setSelectedId(r.id)}
                      >
                        <TableCell className="py-1.5 font-mono text-xs">{r.returnNumber}</TableCell>
                        <TableCell className="py-1.5">{r.supplierName}</TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{r.itemCount}</TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(r.total)}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                          {formatDate(r.createdAt, 'short')}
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
            Line Items
            {(selectedPurchase || selectedReturn) && (
              <span className="normal-case font-normal text-muted-foreground ml-2">
                {tab === 'purchases'
                  ? selectedPurchase?.purchaseNumber
                  : selectedReturn?.returnNumber}
              </span>
            )}
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            {!selectedId ? (
              <p className="p-6 text-sm text-muted-foreground text-center">Select a row to view line items.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Item</TableHead>
                    <TableHead className="h-8 text-xs text-center">Qty</TableHead>
                    <TableHead className="h-8 text-xs text-right">Price</TableHead>
                    <TableHead className="h-8 text-xs text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!selectedItems.length ? (
                    <TableRow>
                      <TableCell colSpan={4} className="h-20 text-center text-sm text-muted-foreground">
                        No line items.
                      </TableCell>
                    </TableRow>
                  ) : (
                    selectedItems.map((item, i) => (
                      <TableRow key={`${item.productName}-${i}`} className="text-sm">
                        <TableCell className="py-1.5 font-medium">{item.productName || '—'}</TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{item.quantity ?? 0}</TableCell>
                        <TableCell className="py-1.5 text-right tabular-nums">
                          {formatMoney(
                            item.tradePrice ??
                              (item as { costPrice?: number }).costPrice ??
                              0
                          )}
                        </TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(
                            item.total ??
                              (item.quantity || 0) *
                                (item.tradePrice ??
                                  (item as { costPrice?: number }).costPrice ??
                                  0)
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
          {((tab === 'purchases' && data?.bySupplier?.length) ||
            (tab === 'returns' && returnsData?.bySupplier?.length)) && (
            <div className="border-t shrink-0 max-h-[40%] overflow-hidden flex flex-col">
              <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
                By Supplier
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 text-xs">Supplier</TableHead>
                      <TableHead className="h-8 text-xs text-center">
                        {tab === 'purchases' ? 'Bills' : 'Returns'}
                      </TableHead>
                      <TableHead className="h-8 text-xs text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(tab === 'purchases' ? data?.bySupplier : returnsData?.bySupplier)?.map((s) => (
                      <TableRow key={s.supplierName} className="text-sm">
                        <TableCell className="py-1.5 font-medium">{s.supplierName}</TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{s.count}</TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(s.total)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      </div>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={tab === 'purchases' ? 'Purchase Report' : 'Purchase Returns Report'}
        html={previewHtml}
      />
    </PageShell>
  );
}
