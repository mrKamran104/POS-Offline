import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Eye, RefreshCw, Package, Boxes, BookOpen, Download, Trash2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { buildSimpleA4TableHtml } from '@/lib/print';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { StockInsightsPanel } from '@/components/stock/StockInsightsPanel';
import { ExpiryLossReportPanel } from '@/components/stock/ExpiryLossReportPanel';
import type { StockInsights } from '@/lib/stockInsights';
import { cn } from '@/lib/utils';
import { getEditionShopFallback } from '@/lib/branding';

function formatStockReportQty(strips: number, loose: number, pack: number, unit = 'Pcs'): string {
  const s = Math.max(0, Math.floor(strips));
  const lo = Math.max(0, Math.round(loose * 100) / 100);
  if (pack <= 1) return `${s} ${unit}`;
  if (s > 0 && lo > 0) return `${s} Pack + ${lo} Loose`;
  if (s > 0) return `${s} Pack`;
  if (lo > 0) return `${lo} Loose`;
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
    if (strips > 0) return `${strips} Pack + ${loose} Loose`;
    return `${loose} Loose`;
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
  const { formatMoney, formatDate, showBatchExpiry, expiryWarnDays, todayKey, monthStartKey, timezone, shopType } =
    useShopLocale();
  const { settings } = usePrintAssets();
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
  const [data, setData] = useState<StockReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const [productCatalog, setProductCatalog] = useState<StockRow[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [ledgerFrom, setLedgerFrom] = useState(() => monthStartKey());
  const [ledgerTo, setLedgerTo] = useState(() => todayKey());
  const [ledger, setLedger] = useState<LedgerData | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [stockInsights, setStockInsights] = useState<StockInsights | null>(null);
  const [stockInsightsLoading, setStockInsightsLoading] = useState(true);

  /** Settings expiry window — prefer live insights (same source as alert counts). */
  const configuredExpiryDays = stockInsights?.expiryWarnDays ?? expiryWarnDays;

  const loadStockInsights = useCallback(async () => {
    setStockInsightsLoading(true);
    try {
      const res = (await api.getStockInsights()) as StockInsights;
      setStockInsights(res);
    } catch {
      setStockInsights(null);
    } finally {
      setStockInsightsLoading(false);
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

  const filteredInventory = useMemo(() => {
    const rows = data?.rows || [];
    const q = inventorySearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (categoryFilter && (r.category || '') !== categoryFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.sku || '').toLowerCase().includes(q) ||
        (r.barcode || '').toLowerCase().includes(q) ||
        (r.category || '').toLowerCase().includes(q)
      );
    });
  }, [data, inventorySearch, categoryFilter]);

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

  const openLedgerForProduct = (productId: string) => {
    setSelectedProductId(productId);
    setMode('ledger');
  };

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

  const handlePreview = () => {
    if (mode === 'inventory') {
      if (!data) return;
      const cols = [
        { key: 'name', label: 'Item' },
        { key: 'sku', label: 'SKU' },
        { key: 'stock', label: 'Qty', align: 'right' as const },
        ...(canViewCostPrice
          ? [
              { key: 'costPrice', label: 'Cost', align: 'right' as const },
              { key: 'stockValue', label: 'Stock value', align: 'right' as const },
            ]
          : []),
        { key: 'sellingPrice', label: 'Retail', align: 'right' as const },
        ...(showBatchExpiry ? [{ key: 'batchNo', label: 'Batch' }] : []),
        ...(showBatchExpiry ? [{ key: 'expiry', label: 'Expiry' }] : []),
        { key: 'status', label: 'Status' },
      ];
      const hasLoose = filteredInventory.some(
        (r) => (Number(r.unitsPerPack) || 0) > 1 || (Number(r.looseQty) || 0) > 0
      );
      setPreviewHtml(
        buildSimpleA4TableHtml({
          title: 'Stock Report',
          subtitle: `Filter: ${filter}${
            filter === 'dead' ? ` (${deadDays}d)` : filter === 'expiring' ? ` (${expiryDays}d)` : ''
          } · ${filteredInventory.length} items`,
          shopName: settings?.companyName || getEditionShopFallback(shopType),
          columns: cols,
          rows: filteredInventory.map((r) => ({
            name: r.name,
            sku: r.sku,
            stock: formatStockQty(r),
            costPrice: formatMoney(r.costPrice),
            stockValue: formatMoney(r.stockValue),
            sellingPrice: formatMoney(r.sellingPrice),
            batchNo: r.batchNo || '—',
            expiry: r.expiryDate || '—',
            status: stockStatus(r, filter),
          })),
          footerNote: hasLoose
            ? `Qty shown as Pack + Loose · ${filteredInventory.length} line(s)${
                canViewCostPrice ? ` · Stock value ${formatMoney(filteredTotals.stockValue)}` : ''
              } · Retail ${formatMoney(filteredTotals.retailValue)}`
            : `Total qty ${Math.round(filteredTotals.qty * 1000) / 1000}${
                canViewCostPrice ? ` · Stock value ${formatMoney(filteredTotals.stockValue)}` : ''
              } · Retail ${formatMoney(filteredTotals.retailValue)}`,
        })
      );
      setPreviewOpen(true);
      return;
    }

    if (!ledger) return;
    setPreviewHtml(
      buildSimpleA4TableHtml({
        title: 'Stock Ledger',
        subtitle: `${ledger.product.name} (${ledger.product.sku || '—'}) · ${ledgerFrom || '…'} → ${ledgerTo || '…'}`,
        shopName: settings?.companyName || getEditionShopFallback(shopType),
        columns: [
          { key: 'at', label: 'Date' },
          { key: 'type', label: 'Type' },
          { key: 'ref', label: 'Ref' },
          { key: 'qtyIn', label: 'In', align: 'right' },
          { key: 'qtyOut', label: 'Out', align: 'right' },
          { key: 'balance', label: 'Balance', align: 'right' },
          { key: 'note', label: 'Note' },
        ],
        rows: ledger.rows.map((r) => ({
          at: formatDate(r.at, 'short'),
          type: TYPE_LABELS[r.type] || r.type,
          ref: r.ref,
          qtyIn: r.qtyIn ? round3(r.qtyIn) : '',
          qtyOut: r.qtyOut ? round3(r.qtyOut) : '',
          balance: round3(r.balance),
          note: r.note || '',
        })),
        footerNote: `Closing balance ${round3(ledger.closingBalance)} · On hand ${
          Number(ledger.product.looseQty) > 0
            ? `${ledger.product.stock} Pack + ${ledger.product.looseQty} Loose`
            : ledger.product.stock
        }`,
      })
    );
    setPreviewOpen(true);
  };

  const canPreview = mode === 'inventory' ? !!data : mode === 'ledger' ? !!ledger : false;

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Stock Report"
        icon={Boxes}
        subtitle={
          showBatchExpiry ? 'Inventory · Ledger · Expiry loss' : 'Inventory · Ledger'
        }
        actions={
          <>
            <div className="flex rounded-md border overflow-hidden">
              <Button
                type="button"
                size="sm"
                variant={mode === 'inventory' ? 'default' : 'ghost'}
                className="h-8 rounded-none"
                onClick={() => setMode('inventory')}
              >
                <Package className="h-3.5 w-3.5 mr-1" />
                Inventory
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === 'ledger' ? 'default' : 'ghost'}
                className="h-8 rounded-none"
                onClick={() => setMode('ledger')}
              >
                <BookOpen className="h-3.5 w-3.5 mr-1" />
                Ledger
              </Button>
              {showBatchExpiry && (
                <Button
                  type="button"
                  size="sm"
                  variant={mode === 'expiryLoss' ? 'default' : 'ghost'}
                  className="h-8 rounded-none"
                  onClick={() => setMode('expiryLoss')}
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" />
                  Expiry loss
                </Button>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={mode === 'expiryLoss'}
              onClick={() => {
                if (mode === 'inventory') {
                  void loadInventory();
                  void loadStockInsights();
                } else if (mode === 'ledger') {
                  void loadLedger();
                }
              }}
            >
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
              disabled={mode === 'inventory' ? !filteredInventory.length : mode === 'ledger' ? !ledger?.rows?.length : true}
              onClick={() => {
                if (mode === 'inventory') {
                  const n = downloadCsv(
                    `stock-inventory-${todayCsvStamp()}.csv`,
                    [
                      { key: 'sku', label: 'SKU' },
                      { key: 'name', label: 'Name' },
                      { key: 'category', label: 'Category' },
                      { key: 'stock', label: 'Stock' },
                      { key: 'sellingPrice', label: 'Retail' },
                      ...(showBatchExpiry ? [{ key: 'batchNo', label: 'Batch' }] : []),
                      ...(showBatchExpiry ? [{ key: 'expiry', label: 'Expiry' }] : []),
                      { key: 'status', label: 'Status' },
                      ...(canViewCostPrice
                        ? [
                            { key: 'costPrice', label: 'Cost' },
                            { key: 'value', label: 'Value' },
                          ]
                        : []),
                    ],
                    filteredInventory.map((r) => ({
                      sku: r.sku || '',
                      name: r.name,
                      category: r.category || '',
                      stock: formatStockQty(r),
                      sellingPrice: r.sellingPrice ?? '',
                      batchNo: r.batchNo || '',
                      expiry: r.expiryDate || '',
                      status: stockStatus(r, filter),
                      costPrice: r.costPrice ?? '',
                      value: r.stockValue ?? (r.stock || 0) * (r.costPrice || 0),
                    }))
                  );
                  toast({ title: 'CSV exported', description: `${n} item(s)` });
                  return;
                }
                if (!ledger) return;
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
                    date: formatDate(r.at, 'short'),
                    type: TYPE_LABELS[r.type] || r.type,
                    ref: r.ref,
                    qtyIn: r.qtyIn ? round3(r.qtyIn) : 0,
                    qtyOut: r.qtyOut ? round3(r.qtyOut) : 0,
                    balance: round3(r.balance),
                    note: r.note || '',
                  }))
                );
                toast({ title: 'CSV exported', description: `${n} row(s)` });
              }}
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Export CSV
            </Button>
          </>
        }
      />

      {mode === 'inventory' && (
        <>
          <div className="shrink-0 rounded-md border bg-card p-3 space-y-2">
            <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1 shrink-0">
              <Label className="text-xs font-semibold">Filter</Label>
              <Select value={filter} onValueChange={applyInventoryFilter}>
                <SelectTrigger className="h-9 w-[11.5rem]">
                  <SelectValue placeholder="Filter" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All items</SelectItem>
                  <SelectItem value="low">Low stock</SelectItem>
                  <SelectItem value="out">Out of stock</SelectItem>
                  {showBatchExpiry && (
                    <>
                      <SelectItem value="expired">Expired (in stock)</SelectItem>
                      <SelectItem value="expiring">Expiring soon (FEFO)</SelectItem>
                      <SelectItem value="missingExpiry">Missing expiry</SelectItem>
                    </>
                  )}
                  <SelectItem value="dead">Dead stock</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {(filter === 'dead' || filter === 'expiring') && (
              <div className="flex flex-col gap-1 w-[7.5rem] shrink-0">
                <Label className="text-xs font-semibold">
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
                      setSearchParams({ filter: 'expiring', expiryDays: String(n) }, { replace: true });
                    }
                  }}
                  className="h-9"
                />
              </div>
            )}
            <div className="flex flex-col gap-1 min-w-[180px] flex-1">
              <Label className="text-xs font-semibold">Search</Label>
              <Input
                value={inventorySearch}
                onChange={(e) => setInventorySearch(e.target.value)}
                placeholder="Name, SKU, barcode…"
                className="h-9"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-xs font-semibold">Category</Label>
              <Select
                value={categoryFilter || '__all__'}
                onValueChange={(v) => setCategoryFilter(v === '__all__' ? '' : v)}
              >
                <SelectTrigger className="h-9 w-[160px]">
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
            </div>

            <StockInsightsPanel
              data={stockInsights}
              loading={stockInsightsLoading}
              mode="overview"
              layout="inline"
              activeFilter={filter}
              onFilterSelect={applyInventoryFilter}
            />
          </div>

          {data && (
            <div className="flex flex-wrap gap-1.5 shrink-0">
              <Badge variant="secondary" className="h-7 tabular-nums">
                Items {filteredInventory.length}
                {filteredInventory.length !== data.count ? ` / ${data.count}` : ''}
              </Badge>
              <Badge variant="outline" className="h-7 tabular-nums">
                Qty {Math.round(filteredTotals.qty * 1000) / 1000}
              </Badge>
              {canViewCostPrice && (
                <Badge variant="outline" className="h-7 tabular-nums">
                  Cost value {formatMoney(filteredTotals.stockValue)}
                </Badge>
              )}
              <Badge variant="outline" className="h-7 tabular-nums">
                Retail {formatMoney(filteredTotals.retailValue)}
              </Badge>
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
            <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
              <Package className="h-3.5 w-3.5" />
              Inventory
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
                      <TableHead className="h-8 text-xs text-right">Qty</TableHead>
                      {canViewCostPrice && (
                        <>
                          <TableHead className="h-8 text-xs text-right hidden md:table-cell">Cost</TableHead>
                          <TableHead className="h-8 text-xs text-right">Stock val</TableHead>
                        </>
                      )}
                      <TableHead className="h-8 text-xs text-right">Retail</TableHead>
                      {showBatchExpiry && (
                        <TableHead className="h-8 text-xs hidden md:table-cell">Batch</TableHead>
                      )}
                      {showBatchExpiry && (
                        <TableHead className="h-8 text-xs hidden sm:table-cell">Expiry</TableHead>
                      )}
                      <TableHead className="h-8 text-xs">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!filteredInventory.length ? (
                      <TableRow>
                        <TableCell
                          colSpan={
                            5 + (canViewCostPrice ? 2 : 0) + (showBatchExpiry ? 2 : 0)
                          }
                          className="h-20 text-center text-sm text-muted-foreground"
                        >
                          No items for this filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredInventory.map((r) => (
                        <TableRow
                          key={r.id}
                          className="text-sm cursor-pointer hover:bg-muted/50"
                          onClick={() => openLedgerForProduct(r.productId || r.id)}
                        >
                          <TableCell className="py-1.5">
                            <div className="font-medium">{r.name}</div>
                            <div className="text-[10px] text-muted-foreground">{r.category || '—'}</div>
                          </TableCell>
                          <TableCell className="py-1.5 font-mono text-xs">{r.sku}</TableCell>
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatStockQty(r)}
                          </TableCell>
                          {canViewCostPrice && (
                            <>
                              <TableCell className="py-1.5 text-right tabular-nums hidden md:table-cell">
                                {formatMoney(r.costPrice)}
                              </TableCell>
                              <TableCell className="py-1.5 text-right tabular-nums">
                                {formatMoney(r.stockValue)}
                              </TableCell>
                            </>
                          )}
                          <TableCell className="py-1.5 text-right tabular-nums">
                            {formatMoney(r.sellingPrice)}
                          </TableCell>
                          {showBatchExpiry && (
                            <TableCell className="py-1.5 text-xs font-mono hidden md:table-cell">
                              {r.batchNo || '—'}
                            </TableCell>
                          )}
                          {showBatchExpiry && (
                            <TableCell
                              className={cn(
                                'py-1.5 text-xs tabular-nums hidden sm:table-cell',
                                r.expired && 'text-destructive font-medium',
                                r.missingExpiry && !r.expired && 'text-destructive font-medium',
                                r.expiring && !r.expired && !r.missingExpiry && 'text-amber-700 dark:text-amber-400'
                              )}
                            >
                              {r.expiryDate || '—'}
                            </TableCell>
                          )}
                          <TableCell className="py-1.5 text-xs text-muted-foreground">
                            {stockStatus(r, filter)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>
        </>
      )}

      {mode === 'ledger' && (
        <>
          <div className="shrink-0 rounded-md border bg-card p-3 grid grid-cols-2 md:grid-cols-4 gap-2">
            <div className="flex flex-col gap-1 col-span-2">
              <Label className="text-xs font-semibold">Search product</Label>
              <Input
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Name, SKU, barcode…"
                className="h-9"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-xs font-semibold">From</Label>
              <Input type="date" value={ledgerFrom} onChange={(e) => setLedgerFrom(e.target.value)} className="h-9" />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-xs font-semibold">To</Label>
              <Input type="date" value={ledgerTo} onChange={(e) => setLedgerTo(e.target.value)} className="h-9" />
            </div>
          </div>

          <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[280px_1fr]">
            <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
              <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
                Products
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                {!filteredProducts.length ? (
                  <p className="p-4 text-sm text-muted-foreground text-center">No products match.</p>
                ) : (
                  <ul className="divide-y">
                    {filteredProducts.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          className={cn(
                            'w-full text-left px-3 py-2 text-sm hover:bg-muted/50 transition-colors',
                            selectedProductId === p.id && 'bg-primary/10'
                          )}
                          onClick={() => setSelectedProductId(p.id)}
                        >
                          <div className="font-medium truncate">{p.name}</div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            {p.sku || '—'} · Qty {formatStockQty(p)}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
              <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex flex-wrap items-center gap-2">
                <BookOpen className="h-3.5 w-3.5" />
                Movements
                {ledger && (
                  <>
                    <Badge variant="secondary" className="normal-case font-normal">
                      {ledger.product.name}
                    </Badge>
                    <Badge variant="outline" className="normal-case font-normal tabular-nums">
                      Closing {round3(ledger.closingBalance)}
                    </Badge>
                  </>
                )}
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                {ledgerLoading ? (
                  <div className="flex h-24 items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : !selectedProductId ? (
                  <p className="p-6 text-sm text-muted-foreground text-center">Select a product to view ledger.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableHead className="h-8 text-xs">Date</TableHead>
                        <TableHead className="h-8 text-xs">Type</TableHead>
                        <TableHead className="h-8 text-xs">Ref</TableHead>
                        <TableHead className="h-8 text-xs text-right">In</TableHead>
                        <TableHead className="h-8 text-xs text-right">Out</TableHead>
                        <TableHead className="h-8 text-xs text-right">Bal</TableHead>
                        <TableHead className="h-8 text-xs hidden md:table-cell">Note</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {!ledger?.rows.length ? (
                        <TableRow>
                          <TableCell colSpan={7} className="h-20 text-center text-sm text-muted-foreground">
                            No movements in range.
                          </TableCell>
                        </TableRow>
                      ) : (
                        ledger.rows.map((r, i) => (
                          <TableRow key={`${r.at}-${r.ref}-${i}`} className="text-sm">
                            <TableCell className="py-1.5 text-xs whitespace-nowrap">
                              {formatDate(r.at, 'short')}
                            </TableCell>
                            <TableCell className="py-1.5">
                              <Badge variant="outline" className="h-5 text-[10px]">
                                {TYPE_LABELS[r.type] || r.type}
                              </Badge>
                            </TableCell>
                            <TableCell className="py-1.5 font-mono text-xs">{r.ref}</TableCell>
                            <TableCell className="py-1.5 text-right tabular-nums">
                              {r.qtyIn ? round3(r.qtyIn) : '—'}
                            </TableCell>
                            <TableCell className="py-1.5 text-right tabular-nums">
                              {r.qtyOut ? round3(r.qtyOut) : '—'}
                            </TableCell>
                            <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                              {round3(r.balance)}
                            </TableCell>
                            <TableCell className="py-1.5 text-xs text-muted-foreground truncate max-w-[140px] hidden md:table-cell">
                              {r.note || '—'}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {mode === 'expiryLoss' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <ExpiryLossReportPanel canViewCostPrice={canViewCostPrice} />
        </div>
      )}

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={mode === 'inventory' ? 'Stock Report' : 'Stock Ledger'}
        html={previewHtml}
      />
    </PageShell>
  );
}
