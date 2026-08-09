import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { AppSelect } from '@/components/AppSelect';
import { Loader2, Eye, RefreshCw, ClipboardList, Download, ShoppingCart } from 'lucide-react';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { buildSimpleA4TableHtml } from '@/lib/print';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { cn } from '@/lib/utils';
import type { StockInsights } from '@/lib/stockInsights';
import { purchaseSuggestionLabel } from '@/lib/stockInsights';
import { formatLooseStockDisplay } from '@/lib/looseStock';
import { getEditionShopFallback } from '@/lib/branding';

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

/** suggestQty is always a whole-strip purchase order qty — label it so it's not
 * mistaken for the tablet-level Str+Tab figures shown in the Stock column. */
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

function formatExpiry(formatDate: (v: string, m?: 'short' | 'date') => string, raw?: string | null) {
  if (!raw) return '—';
  return formatDate(String(raw).slice(0, 10), 'date');
}

export default function PurchaseReport() {
  useEnsurePOSData('suppliers');
  const { suppliers } = usePOS();
  const { formatMoney, formatDate, showBatchExpiry, todayKey, monthStartKey, timezone, shopType } =
    useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();

  const [tab, setTab] = useState<Tab>('purchases');
  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => todayKey());
  const [supplierId, setSupplierId] = useState('');
  const [data, setData] = useState<PurchaseReportData | null>(null);
  const [returnsData, setReturnsData] = useState<PurchaseReturnsData | null>(null);
  const [restockData, setRestockData] = useState<StockInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');

  const supplierOptions = useMemo(
    () => [
      { value: '__all__', label: 'All suppliers' },
      ...suppliers.map((s) => ({ value: s.id, label: s.name })),
    ],
    [suppliers],
  );

  // Guards against a stale (superseded) request overwriting fresher data when the
  // user changes filters/tab again before the first response arrives.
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
          title: tab === 'purchases' ? 'Failed to load purchase report' : tab === 'returns' ? 'Failed to load purchase returns' : 'Failed to load restock suggestions',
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

  const selectedPurchase = data?.rows.find((r) => r.id === selectedId) ?? null;
  const selectedReturn = returnsData?.rows.find((r) => r.id === selectedId) ?? null;
  const selectedItems =
    tab === 'purchases' ? selectedPurchase?.items ?? [] : selectedReturn?.items ?? [];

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

  const lineItemSection =
    selectedId && selectedItems.length && tab !== 'restock'
      ? [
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
                    expiryDate: formatExpiry(formatDate, item.expiryDate),
                  }
                : {}),
              quantity: lineItemQty(item),
              price: formatMoney(lineItemPrice(item)),
              total: formatMoney(lineItemTotal(item)),
            })),
          },
        ]
      : undefined;

  const handlePreview = () => {
    if (tab === 'restock') {
      if (!restockData) return;
      const shown = restockData.purchaseSuggestions.length;
      const total = restockData.purchaseSuggestionsTotal ?? shown;
      const capped = total > shown;
      setPreviewHtml(
        buildSimpleA4TableHtml({
          title: 'Purchase Restock Suggestions',
          subtitle: capped
            ? `Showing ${shown} of ${total} item(s) · low / out / expiring`
            : `${shown} item(s) · low / out / expiring`,
          shopName: settings?.companyName || getEditionShopFallback(shopType),
          columns: [
            { key: 'name', label: 'Item' },
            { key: 'sku', label: 'SKU' },
            { key: 'stock', label: 'Stock', align: 'right' },
            { key: 'reorderLevel', label: 'Reorder', align: 'right' },
            { key: 'suggestQty', label: 'Suggest', align: 'right' },
            { key: 'reason', label: 'Reason' },
          ],
          rows: restockData.purchaseSuggestions.map((s) => ({
            name: s.name,
            sku: s.sku || '—',
            stock: suggestionStockLabel(s),
            reorderLevel: s.reorderLevel,
            suggestQty: suggestionQtyLabel(s),
            reason: purchaseSuggestionLabel(s),
          })),
        })
      );
      setPreviewOpen(true);
      return;
    }
    if (tab === 'purchases') {
      if (!data) return;
      setPreviewHtml(
        buildSimpleA4TableHtml({
          title: 'Purchase Report',
          subtitle: `${from || '…'} → ${to || '…'} · ${data.totals.count} bills · ${formatMoney(data.totals.total)}`,
          shopName: settings?.companyName || getEditionShopFallback(shopType),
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
          shopName: settings?.companyName || getEditionShopFallback(shopType),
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

  const totals = tab === 'purchases' ? data?.totals : tab === 'returns' ? returnsData?.totals : undefined;
  const canPreview = tab === 'purchases' ? !!data : tab === 'returns' ? !!returnsData : !!restockData;

  const exportLineDetailCsv = () => {
    const rows = tab === 'purchases' ? data?.rows : returnsData?.rows;
    if (!rows?.length) return;
    const flat: Record<string, string | number>[] = [];
    for (const bill of rows) {
      const billNo =
        tab === 'purchases'
          ? (bill as PurchaseReportRow).purchaseNumber
          : (bill as PurchaseReturnRow).returnNumber;
      for (const item of bill.items || []) {
        flat.push({
          billNo,
          date: bill.createdAt ? formatDate(bill.createdAt, 'short') : '',
          supplier: bill.supplierName || '',
          item: item.productName || '',
          ...(showBatchExpiry
            ? {
                batch: item.batchNo || '',
                expiry: item.expiryDate ? formatExpiry(formatDate, item.expiryDate) : '',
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
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Purchase Report"
        icon={ClipboardList}
        subtitle="Purchases · Returns · Restock · Line detail"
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
                Returns
              </Button>
              <Button
                type="button"
                size="sm"
                variant={tab === 'restock' ? 'default' : 'ghost'}
                className="h-8 rounded-none"
                onClick={() => setTab('restock')}
              >
                Restock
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
                      ...(showBatchExpiry
                        ? [{ key: 'expiryDate', label: 'Nearest Expiry' }]
                        : []),
                    ],
                    restockData.purchaseSuggestions.map((s) => ({
                      name: s.name,
                      sku: s.sku || '',
                      stock: suggestionStockLabel(s),
                      reorderLevel: s.reorderLevel,
                      suggestQty: suggestionQtyLabel(s),
                      reason: purchaseSuggestionLabel(s),
                      expiryDate: s.expiryDate ? formatExpiry(formatDate, s.expiryDate) : '',
                    }))
                  );
                  const total = restockData.purchaseSuggestionsTotal ?? n;
                  toast({
                    title: 'CSV exported',
                    description:
                      total > n
                        ? `Showing ${n} of ${total} suggestion(s)`
                        : `${n} suggestion(s)`,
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
                      date: r.createdAt ? formatDate(r.createdAt, 'short') : '',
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
                      date: r.createdAt ? formatDate(r.createdAt, 'short') : '',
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
            {tab !== 'restock' && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                disabled={!(tab === 'purchases' ? data?.rows.length : returnsData?.rows.length)}
                onClick={exportLineDetailCsv}
              >
                <Download className="h-3.5 w-3.5 mr-1" />
                Line CSV
              </Button>
            )}
          </>
        }
      />

      {tab !== 'restock' && (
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
          <AppSelect
            value={supplierId || '__all__'}
            onChange={(v) => setSupplierId(v === '__all__' ? '' : v)}
            options={supplierOptions}
            placeholder="Supplier"
          />
        </div>
      </div>
      )}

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

      {tab === 'restock' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex items-center gap-2">
            <ShoppingCart className="h-3.5 w-3.5" />
            Restock suggestions
            {restockData && (
              <Badge variant="secondary" className="h-6 tabular-nums normal-case font-normal">
                {typeof restockData.purchaseSuggestionsTotal === 'number' &&
                restockData.purchaseSuggestionsTotal > restockData.purchaseSuggestions.length
                  ? `Showing ${restockData.purchaseSuggestions.length} of ${restockData.purchaseSuggestionsTotal}`
                  : `${restockData.purchaseSuggestions.length} item(s)`}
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
                    <TableHead className="h-8 text-xs">Item</TableHead>
                    <TableHead className="h-8 text-xs">SKU</TableHead>
                    <TableHead className="h-8 text-xs text-center">Stock</TableHead>
                    <TableHead className="h-8 text-xs text-center">Reorder</TableHead>
                    <TableHead className="h-8 text-xs text-center">Suggest</TableHead>
                    <TableHead className="h-8 text-xs">Reason</TableHead>
                    {showBatchExpiry && (
                      <TableHead className="h-8 text-xs hidden sm:table-cell">Expiry</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!restockData?.purchaseSuggestions.length ? (
                    <TableRow>
                      <TableCell
                        colSpan={showBatchExpiry ? 7 : 6}
                        className="h-20 text-center text-sm text-muted-foreground"
                      >
                        No restock suggestions — stock levels look OK.
                      </TableCell>
                    </TableRow>
                  ) : (
                    restockData.purchaseSuggestions.map((s) => (
                      <TableRow key={s.productId} className="text-sm">
                        <TableCell className="py-1.5 font-medium">{s.name}</TableCell>
                        <TableCell className="py-1.5 font-mono text-xs">{s.sku || '—'}</TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">
                          {suggestionStockLabel(s)}
                        </TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{s.reorderLevel}</TableCell>
                        <TableCell className="py-1.5 text-center font-bold tabular-nums text-primary">
                          {suggestionQtyLabel(s)}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs">{purchaseSuggestionLabel(s)}</TableCell>
                        {showBatchExpiry && (
                          <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                            {s.expiryDate ? formatDate(String(s.expiryDate).slice(0, 10), 'date') : '—'}
                          </TableCell>
                        )}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      ) : (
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
                    {showBatchExpiry && (
                      <>
                        <TableHead className="h-8 text-xs">Batch</TableHead>
                        <TableHead className="h-8 text-xs">Expiry</TableHead>
                      </>
                    )}
                    <TableHead className="h-8 text-xs text-center">Qty</TableHead>
                    <TableHead className="h-8 text-xs text-right">Price</TableHead>
                    <TableHead className="h-8 text-xs text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!selectedItems.length ? (
                    <TableRow>
                      <TableCell colSpan={showBatchExpiry ? 6 : 4} className="h-20 text-center text-sm text-muted-foreground">
                        No line items.
                      </TableCell>
                    </TableRow>
                  ) : (
                    selectedItems.map((item, i) => (
                      <TableRow key={`${item.productName}-${i}`} className="text-sm">
                        <TableCell className="py-1.5 font-medium">{item.productName || '—'}</TableCell>
                        {showBatchExpiry && (
                          <>
                            <TableCell className="py-1.5 font-mono text-xs">{item.batchNo || '—'}</TableCell>
                            <TableCell className="py-1.5 text-xs text-muted-foreground">
                              {formatExpiry(formatDate, item.expiryDate)}
                            </TableCell>
                          </>
                        )}
                        <TableCell className="py-1.5 text-center tabular-nums">{lineItemQty(item)}</TableCell>
                        <TableCell className="py-1.5 text-right tabular-nums">
                          {formatMoney(lineItemPrice(item))}
                        </TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(lineItemTotal(item))}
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
      )}

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={
          tab === 'purchases'
            ? 'Purchase Report'
            : tab === 'returns'
              ? 'Purchase Returns Report'
              : 'Restock Suggestions'
        }
        html={previewHtml}
      />
    </PageShell>
  );
}
