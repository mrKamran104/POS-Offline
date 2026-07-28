import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Search, Save, Trash2, Loader2, SlidersHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { SectionPanel } from '@/components/SectionPanel';
import { ExpiredDisposalPanel } from '@/components/stock/ExpiredDisposalPanel';
import { StockCountPanel } from '@/components/stock/StockCountPanel';
import { AppSelect } from '@/components/AppSelect';
import { stripBatchNoteToken } from '@/lib/batchDisplay';
import {
  formatProductStripTabStockLabel,
  formatStripTabStockDisplay,
  LOOSE_COLUMN_LABEL,
  resolvePackQty,
} from '@/lib/looseStock';
import { UnitQtyHelpIcon } from '@/components/UnitQtyColumnHeaders';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import type { Product, ProductBatch, StockAdjustment } from '@/types/pos';

const REASONS = [
  { value: 'damage', label: 'Damage' },
  { value: 'lost', label: 'Lost' },
  { value: 'opening', label: 'Opening' },
  { value: 'adjustment', label: 'Adjustment' },
  { value: 'other', label: 'Other' },
] as const;

const REASON_OPTIONS = REASONS.map((r) => ({ value: r.value, label: r.label }));

const REASON_LABELS: Record<string, string> = {
  ...Object.fromEntries(REASONS.map((r) => [r.value, r.label])),
  expired: 'Expired disposal',
};

const HISTORY_REASON_OPTIONS = [
  { value: '', label: 'All reasons' },
  ...REASON_OPTIONS,
  { value: 'expired', label: 'Expired disposal' },
];

const PAGE_SIZE = 50;

function formatDeltaCell(r: StockAdjustment) {
  const strip = Number(r.quantityDelta) || 0;
  const loose = Number(r.looseQtyDelta) || 0;
  const parts: string[] = [];
  if (strip) parts.push(`${strip > 0 ? '+' : ''}${strip}`);
  if (loose) parts.push(`${loose > 0 ? '+' : ''}${loose}t`);
  return parts.length ? parts.join(' · ') : '0';
}

function isWholeNumber(n: number) {
  return Number.isFinite(n) && Number.isInteger(n);
}

type AdjResponse = StockAdjustment & {
  product?: { id: string; stock: number; looseQty?: number };
};

export default function StockAdjust() {
  const { mergeProducts, patchProductStock, applyProductStocks } = usePOS();
  const { can } = usePermissions();
  const { isAdmin } = useAuth();
  const { formatDate, showBatchExpiry } = useShopLocale();
  const { dayClosed } = useDayClosedStatus();
  const { toast } = useToast();

  const [rows, setRows] = useState<StockAdjustment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [logSearch, setLogSearch] = useState('');
  const [logSearchDebounced, setLogSearchDebounced] = useState('');
  const [logReason, setLogReason] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [matches, setMatches] = useState<Product[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [qtyDelta, setQtyDelta] = useState('');
  const [looseDelta, setLooseDelta] = useState('');
  const [reason, setReason] = useState<string>('adjustment');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StockAdjustment | null>(null);
  const [productBatches, setProductBatches] = useState<ProductBatch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [newStockExpiry, setNewStockExpiry] = useState('');
  const [newStockBatchNo, setNewStockBatchNo] = useState('');
  const listRequestIdRef = useRef(0);
  const savingRef = useRef(false);
  const requestIdRef = useRef(0);

  const packQty = selectedProduct ? resolvePackQty(selectedProduct) : null;
  const stripMode = !!(packQty && packQty > 1);
  const canCreate = can('stockAdjust.create');
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const loadPage = useCallback(
    async (nextPage: number, q: string, reasonFilter: string) => {
      const reqId = ++listRequestIdRef.current;
      setLoading(true);
      try {
        const result = await api.getStockAdjustmentsPage({
          q: q.trim() || undefined,
          reason: reasonFilter || undefined,
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== listRequestIdRef.current) return;
        const items = (result.items || []) as StockAdjustment[];
        const nextTotal = Number(result.total) || 0;
        const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
        if (nextPage > maxPage && nextTotal > 0) {
          setPage(maxPage);
          return;
        }
        setRows(items);
        setTotal(nextTotal);
      } catch (error: unknown) {
        if (reqId !== listRequestIdRef.current) return;
        setRows([]);
        setTotal(0);
        toast({
          title: 'Failed to load adjustments',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      } finally {
        if (reqId === listRequestIdRef.current) setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    const t = window.setTimeout(() => setLogSearchDebounced(logSearch), 250);
    return () => window.clearTimeout(t);
  }, [logSearch]);

  useEffect(() => {
    setPage(0);
  }, [logSearchDebounced, logReason]);

  useEffect(() => {
    void loadPage(page, logSearchDebounced, logReason);
  }, [page, logSearchDebounced, logReason, loadPage]);

  const reload = useCallback(() => {
    void loadPage(page, logSearchDebounced, logReason);
  }, [loadPage, page, logSearchDebounced, logReason]);

  useEffect(() => {
    const term = searchTerm.trim();
    if (!term || selectedProduct) {
      setMatches([]);
      setMatchesLoading(false);
      return;
    }
    const reqId = ++requestIdRef.current;
    setMatchesLoading(true);
    const handle = window.setTimeout(async () => {
      try {
        const page = await api.getProductsPage({ q: term, limit: 12 });
        if (reqId !== requestIdRef.current) return;
        const items = page.items as Product[];
        setMatches(items);
        mergeProducts(items);
      } catch {
        if (reqId === requestIdRef.current) setMatches([]);
      } finally {
        if (reqId === requestIdRef.current) setMatchesLoading(false);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [searchTerm, selectedProduct, mergeProducts]);

  const pickProduct = (p: Product) => {
    setSelectedProduct(p);
    setSearchTerm(p.name);
    setMatches([]);
    setBatchId('');
    setQtyDelta('');
    setLooseDelta('');
    setNewStockExpiry('');
    setNewStockBatchNo('');
  };

  useEffect(() => {
    if (!selectedProduct || !showBatchExpiry) {
      setProductBatches([]);
      setBatchId('');
      return;
    }
    let cancelled = false;
    setBatchesLoading(true);
    void api.getProductBatches(selectedProduct.id).then((list) => {
      if (cancelled) return;
      const rowsList = (list as ProductBatch[]).filter(
        (b) => (Number(b.quantity) || 0) > 0 || (Number(b.looseQty) || 0) > 0
      );
      setProductBatches(rowsList);
      setBatchId('');
      setBatchesLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedProduct, showBatchExpiry]);

  const qtyDeltaNum = parseFloat(qtyDelta);
  const looseDeltaNum = parseFloat(looseDelta);
  const stripDeltaVal = !Number.isNaN(qtyDeltaNum) ? qtyDeltaNum : 0;
  const looseDeltaVal =
    stripMode && !Number.isNaN(looseDeltaNum) ? looseDeltaNum : 0;
  const hasAnyDelta = stripDeltaVal !== 0 || looseDeltaVal !== 0;

  const showBatchPicker =
    showBatchExpiry && !!selectedProduct && hasAnyDelta && productBatches.length > 0;
  const needsBatchPick =
    showBatchPicker && (stripDeltaVal < 0 || looseDeltaVal < 0);
  // Adding new stock (surplus/opening, no specific existing batch chosen) creates a fresh
  // batch server-side — the operator must supply that batch's real expiry rather than
  // silently inheriting the FEFO head's (possibly unrelated/stale) expiry date.
  const isPositiveAdd = stripDeltaVal > 0 || looseDeltaVal > 0;
  const needsNewStockExpiry =
    showBatchExpiry && !!selectedProduct && isPositiveAdd && !batchId;

  const batchOptions = useMemo(() => {
    const pack = packQty && packQty > 1 ? packQty : 0;
    return [
      {
        value: '__pick__',
        label: batchesLoading
          ? 'Loading…'
          : needsBatchPick
            ? 'Select batch'
            : 'FEFO head (default)',
      },
      ...productBatches.map((b) => {
        const qtyLabel =
          pack > 1
            ? formatStripTabStockDisplay(b.quantity, Number(b.looseQty) || 0, pack, 'Tab')
            : String(b.quantity);
        const exp = b.expiryDate
          ? formatDate(String(b.expiryDate).slice(0, 10), 'date')
          : '—';
        return {
          value: b.id,
          label: `${b.batchNo || '—'} · Exp ${exp} · ${qtyLabel}`,
        };
      }),
    ];
  }, [productBatches, packQty, batchesLoading, formatDate, needsBatchPick]);

  const handleSave = useCallback(async () => {
    if (savingRef.current) return;
    if (!canCreate) return;
    if (!selectedProduct || !hasAnyDelta) {
      toast({
        title: stripMode
          ? `Select product and enter strip and/or ${LOOSE_COLUMN_LABEL.toLowerCase()} (+/−)`
          : 'Select product and enter qty (+/−)',
        variant: 'destructive',
      });
      return;
    }
    if (!isWholeNumber(stripDeltaVal) || (stripMode && !isWholeNumber(looseDeltaVal))) {
      toast({ title: 'Use whole numbers only', variant: 'destructive' });
      return;
    }
    if (needsBatchPick && !batchId) {
      toast({ title: 'Select batch to deduct from', variant: 'destructive' });
      return;
    }
    if (needsNewStockExpiry && !newStockExpiry.trim()) {
      toast({
        title: 'Expiry date required',
        description: `Adding new stock for ${selectedProduct.name} needs an expiry date.`,
        variant: 'destructive',
      });
      return;
    }
    if (dayClosed) {
      if (!isAdmin) {
        toast({
          title: 'Day already closed',
          description: 'Saving is blocked until an admin reopens Day Close.',
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: 'Day already closed',
        description: 'Adjustment will still save — reopen day close if this date should stay open.',
      });
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const created = (await api.createStockAdjustment({
        productId: selectedProduct.id,
        quantityDelta: stripDeltaVal || 0,
        looseQtyDelta: stripMode ? looseDeltaVal || 0 : undefined,
        reason,
        notes: notes.trim() || undefined,
        batchId: showBatchPicker && batchId ? batchId : undefined,
        expiryDate: needsNewStockExpiry ? newStockExpiry.trim() : undefined,
        batchNo: needsNewStockExpiry && newStockBatchNo.trim() ? newStockBatchNo.trim() : undefined,
      })) as AdjResponse;

      if (created.product) {
        applyProductStocks([created.product]);
      } else {
        patchProductStock([
          {
            productId: selectedProduct.id,
            delta: stripDeltaVal || 0,
            looseDelta: stripMode ? looseDeltaVal || 0 : undefined,
          },
        ]);
      }
      toast({ title: 'Stock adjusted' });
      setSelectedProduct(null);
      setQtyDelta('');
      setLooseDelta('');
      setNotes('');
      setSearchTerm('');
      setReason('adjustment');
      setBatchId('');
      setNewStockExpiry('');
      setNewStockBatchNo('');
      setPage(0);
      await loadPage(0, logSearchDebounced, logReason);
    } catch (error: unknown) {
      toast({
        title: 'Adjustment failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [
    canCreate,
    selectedProduct,
    hasAnyDelta,
    stripMode,
    stripDeltaVal,
    looseDeltaVal,
    needsBatchPick,
    batchId,
    showBatchPicker,
    needsNewStockExpiry,
    newStockExpiry,
    newStockBatchNo,
    reason,
    notes,
    dayClosed,
    isAdmin,
    toast,
    applyProductStocks,
    patchProductStock,
    loadPage,
    logSearchDebounced,
    logReason,
  ]);

  const handleDelete = async () => {
    if (!deleteTarget || !can('stockAdjust.delete')) return;
    try {
      const res = (await api.deleteStockAdjustment(deleteTarget.id)) as {
        product?: { id: string; stock: number; looseQty?: number };
      };
      if (res?.product) {
        applyProductStocks([res.product]);
      } else {
        patchProductStock([
          {
            productId: deleteTarget.productId,
            delta: -deleteTarget.quantityDelta,
            looseDelta: -(Number(deleteTarget.looseQtyDelta) || 0) || undefined,
          },
        ]);
      }
      toast({ title: 'Adjustment deleted · stock reversed' });
      await reload();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setDeleteTarget(null);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget || saving || !canCreate) return;
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTarget, saving, canCreate, handleSave]);

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Stock Adjust"
        icon={SlidersHorizontal}
        subtitle="Damage · lost · opening · single-line adjust"
        actions={
          canCreate ? (
            <Button
              type="button"
              size="sm"
              className="h-8 font-bold"
              disabled={saving || !selectedProduct || !hasAnyDelta || (dayClosed && !isAdmin)}
              onClick={() => void handleSave()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
              Post Adjustment
            </Button>
          ) : undefined
        }
      />

      {dayClosed && (
        <div className="shrink-0 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          {isAdmin
            ? 'Today is day-closed — new adjustments still save; reopen Day Close if this date should stay open.'
            : 'Today is day-closed — saving is blocked. Ask an admin to reopen Day Close.'}
        </div>
      )}

      {showBatchExpiry && canCreate && (
        <ExpiredDisposalPanel hideDayBanner onDisposed={(productId, delta, looseDelta, product) => {
            if (product) applyProductStocks([product]);
            else patchProductStock([{ productId, delta, looseDelta }]);
            void reload();
          }}
        />
      )}

      {canCreate && (
        <StockCountPanel
          defaultOpen={false}
          hideDayBanner
          onPosted={(products) => {
            if (products?.length) applyProductStocks(products);
            void reload();
          }}
        />
      )}

      <SectionPanel
        tone="adjust"
        title="Adjust Entry"
        icon={SlidersHorizontal}
        bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-2.5"
      >
        <div className="flex flex-col gap-1 col-span-2 relative">
          <Label className="text-xs font-semibold">Product</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setSelectedProduct(null);
              }}
              placeholder="Search name / SKU / barcode…"
              className="h-9 pl-9"
              disabled={!canCreate}
            />
            {matchesLoading && (
              <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
            )}
          </div>
          {searchTerm.trim() && !selectedProduct && matches.length > 0 && (
            <div className="absolute z-20 left-0 right-0 top-full mt-1 rounded-md border bg-popover shadow-md max-h-48 overflow-auto">
              {matches.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="w-full text-left px-3 py-2 text-sm hover:bg-muted border-b last:border-0"
                  onClick={() => pickProduct(p)}
                >
                  <span className="font-medium">{p.name}</span>
                  <span className="text-xs text-muted-foreground ml-2">
                    {p.sku} · {formatProductStripTabStockLabel(p)}
                  </span>
                </button>
              ))}
            </div>
          )}
          {selectedProduct && (
            <p className="text-[10px] text-muted-foreground">
              Selected · On hand{' '}
              <strong>{formatProductStripTabStockLabel(selectedProduct)}</strong>
              {stripMode && packQty ? (
                <span className="ml-1">({packQty} tab / strip)</span>
              ) : null}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold inline-flex items-center gap-1">
            {stripMode ? 'Strip (+/−)' : 'Qty delta (+/−)'}
            {stripMode ? <UnitQtyHelpIcon kind="units" className="h-3 w-3" /> : null}
          </Label>
          <Input
            type="number"
            step="1"
            value={qtyDelta}
            onChange={(e) => setQtyDelta(e.target.value)}
            placeholder={stripMode ? 'e.g. -1 or +2' : 'e.g. -2 or +5'}
            className="h-9"
            disabled={!canCreate}
          />
        </div>
        {stripMode && (
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold inline-flex items-center gap-1">
              {LOOSE_COLUMN_LABEL} (+/−)
              <UnitQtyHelpIcon kind="loose" className="h-3 w-3" />
            </Label>
            <Input
              type="number"
              step="1"
              value={looseDelta}
              onChange={(e) => setLooseDelta(e.target.value)}
              placeholder="e.g. -3 or +5"
              className="h-9"
              disabled={!canCreate}
            />
          </div>
        )}
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Reason</Label>
          <AppSelect
            value={reason}
            onChange={setReason}
            options={REASON_OPTIONS}
            disabled={!canCreate}
          />
        </div>
        {showBatchPicker && (
          <div className="flex flex-col gap-1 col-span-2">
            <Label className="text-xs font-semibold">
              {needsBatchPick ? 'Deduct from batch' : 'Apply to batch (optional)'}
            </Label>
            <AppSelect
              value={batchId || '__pick__'}
              onChange={(v) => setBatchId(v === '__pick__' ? '' : v)}
              options={batchOptions}
              placeholder={batchesLoading ? 'Loading…' : 'Select batch'}
              disabled={!canCreate}
            />
          </div>
        )}
        {needsNewStockExpiry && (
          <>
            <div className="flex flex-col gap-1">
              <Label className="text-xs font-semibold">New stock expiry *</Label>
              <Input
                type="date"
                value={newStockExpiry}
                onChange={(e) => setNewStockExpiry(e.target.value)}
                className="h-9"
                disabled={!canCreate}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-xs font-semibold">Batch no. (optional)</Label>
              <Input
                value={newStockBatchNo}
                onChange={(e) => setNewStockBatchNo(e.target.value)}
                placeholder="e.g. B-2201"
                className="h-9"
                disabled={!canCreate}
              />
            </div>
          </>
        )}
        <div className="flex flex-col gap-1 col-span-2 md:col-span-4">
          <Label className="text-xs font-semibold">Notes</Label>
          <Input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="h-9"
            placeholder="Optional"
            disabled={!canCreate}
          />
        </div>
      </SectionPanel>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase text-muted-foreground">
            Adjustment Log
          </span>
          <span className="text-xs text-muted-foreground">
            {total === 0 ? (
              '0'
            ) : (
              <>
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{' '}
                <b className="text-foreground">{total}</b>
              </>
            )}
          </span>
          <div className="relative flex-1 min-w-[220px] max-w-none">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Filter log…"
              className="h-9 pl-8 text-sm"
            />
          </div>
          <div className="w-[160px]">
            <AppSelect
              className="h-9"
              variant="filter"
              value={logReason || ''}
              onChange={setLogReason}
              options={HISTORY_REASON_OPTIONS}
            />
          </div>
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
                  <TableHead className="h-8 text-xs">#</TableHead>
                  <TableHead className="h-8 text-xs">Item</TableHead>
                  <TableHead className="h-8 text-xs text-center">Delta</TableHead>
                  <TableHead className="h-8 text-xs hidden md:table-cell">Batch</TableHead>
                  <TableHead className="h-8 text-xs">Reason</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Loss</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                  <TableHead className="h-8 w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-20 text-center text-sm text-muted-foreground">
                      No adjustments yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => {
                    const strip = Number(r.quantityDelta) || 0;
                    const loose = Number(r.looseQtyDelta) || 0;
                    const neg = strip < 0 || loose < 0;
                    const loss = Number(r.lossValue) || 0;
                    return (
                      <TableRow key={r.id} className="text-sm">
                        <TableCell className="py-1.5 font-mono text-xs">{r.adjustmentNumber}</TableCell>
                        <TableCell className="py-1.5 font-medium">{r.productName}</TableCell>
                        <TableCell
                          className={`py-1.5 text-center font-bold tabular-nums ${
                            neg ? 'text-destructive' : 'text-emerald-700'
                          }`}
                        >
                          {formatDeltaCell(r)}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs font-mono hidden md:table-cell">
                          {r.batchNo || '—'}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs">
                          {REASON_LABELS[r.reason] || r.reason}
                          {r.notes && (
                            <p className="text-[10px] text-muted-foreground truncate max-w-[180px]">
                              {stripBatchNoteToken(r.notes)}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs tabular-nums hidden sm:table-cell">
                          {loss > 0 ? loss.toFixed(2) : '—'}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                          {formatDate(r.createdAt, 'short')}
                        </TableCell>
                        <TableCell className="py-1.5">
                          {can('stockAdjust.delete') && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-destructive"
                              onClick={() => setDeleteTarget(r)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          )}
        </div>
        {total > 0 && (
          <div className="shrink-0 flex items-center justify-between gap-2 border-t bg-muted/40 px-2 py-1">
            <span className="text-xs text-muted-foreground">
              Page {page + 1} of {totalPages}
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7"
                disabled={loading || page <= 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7"
                disabled={loading || page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete adjustment?</AlertDialogTitle>
            <AlertDialogDescription>
              Reverse stock for <strong>{deleteTarget?.adjustmentNumber}</strong> (
              {deleteTarget ? formatDeltaCell(deleteTarget) : ''})?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDelete()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
