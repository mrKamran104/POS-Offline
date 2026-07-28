import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { usePermissions } from '@/hooks/usePermissions';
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
import { Search, Save, Trash2, Loader2, RotateCcw, Minus, Plus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import { BatchPickDialog } from '@/components/pos/BatchPickDialog';
import type { Product, ProductBatch, Purchase, PurchaseItem, PurchaseReturn } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { formatProductStockLabel, resolvePackQty } from '@/lib/looseStock';

type Line = PurchaseItem & {
  key: string;
  currentStock: number;
  currentLooseQty?: number;
  unitsPerPack?: number;
  unit?: string;
};

function sortFefoBatches(batches: ProductBatch[]) {
  return [...batches]
    .filter((b) => (Number(b.quantity) || 0) > 0 || (Number(b.looseQty) || 0) > 0)
    .sort((a, b) => {
      const ea = a.expiryDate ? String(a.expiryDate).slice(0, 10) : '9999-12-31';
      const eb = b.expiryDate ? String(b.expiryDate).slice(0, 10) : '9999-12-31';
      return ea.localeCompare(eb) || (a.batchNo || '').localeCompare(b.batchNo || '');
    });
}

function newKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function lineReturnAmount(
  line: Pick<Line, 'quantity' | 'looseQty' | 'tradePrice' | 'unitsPerPack'>
) {
  const pack = Number(line.unitsPerPack) || 0;
  const qty = Number(line.quantity) || 0;
  const loose = Math.max(0, Number(line.looseQty) || 0);
  const trade = Number(line.tradePrice) || 0;
  let amt = qty * trade;
  if (pack > 1 && loose > 0) amt += loose * (trade / pack);
  return Math.round(amt * 100) / 100;
}

function batchFromPurchaseItem(item: PurchaseItem): ProductBatch | undefined {
  if (!item.batchId) return undefined;
  return {
    id: item.batchId,
    productId: item.productId,
    batchNo: item.batchNo || '',
    expiryDate: item.expiryDate,
    quantity: item.receivedQty ?? item.quantity,
    looseQty: item.looseQty,
    costPrice: item.tradePrice,
  };
}

function purchaseItemToProduct(item: PurchaseItem): Product {
  return {
    id: item.productId,
    name: item.productName,
    sku: item.sku,
    costPrice: item.tradePrice,
    sellingPrice: 0,
    stock: 0,
    category: '',
    createdAt: '',
    updatedAt: '',
  };
}

type PurchaseReturnsPanelProps = {
  /** Pre-load purchase from Purchases bill detail (or URL deep link). */
  initialPurchase?: Purchase | null;
  /** Lift Save into parent PageTitleBar. */
  onActionsChange?: (actions: {
    canSave: boolean;
    saving: boolean;
    onSave: () => void;
  } | null) => void;
};

/** Purchase returns editor — embedded from Purchases bill detail / Returns history. */
export function PurchaseReturnsPanel({
  initialPurchase = null,
  onActionsChange,
}: PurchaseReturnsPanelProps) {
  useEnsurePOSData('suppliers', 'purchases');
  const { suppliers, purchases, products, mergeProducts, patchProductStock, ensureLoaded } =
    usePOS();
  const { can, isAdmin } = usePermissions();
  const { formatMoney, formatDate, showBatchExpiry, dateKey } = useShopLocale();
  const { dayClosed, enableDayClose } = useDayClosedStatus();
  const { toast } = useToast();
  const searchRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const deletingRef = useRef(false);

  const [history, setHistory] = useState<PurchaseReturn[]>([]);
  const [loading, setLoading] = useState(true);
  const [purchaseId, setPurchaseId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseReturn | null>(null);
  const [apiMatches, setApiMatches] = useState<Product[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [purchaseHits, setPurchaseHits] = useState<Purchase[]>([]);
  const requestIdRef = useRef(0);
  const purchaseSearchReqRef = useRef(0);
  const seededPurchaseIdRef = useRef<string | null>(null);
  const [batchPick, setBatchPick] = useState<{
    product: Product;
    qty: number;
    batches: ProductBatch[];
  } | null>(null);

  useEffect(() => {
    const term = purchaseSearch.trim();
    const reqId = ++purchaseSearchReqRef.current;
    const handle = window.setTimeout(async () => {
      try {
        const page = await api.getPurchasesPage({
          q: term || undefined,
          limit: 40,
          offset: 0,
        });
        if (reqId !== purchaseSearchReqRef.current) return;
        setPurchaseHits(page.items as Purchase[]);
      } catch {
        if (reqId === purchaseSearchReqRef.current) setPurchaseHits([]);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [purchaseSearch]);

  const purchaseOptions = useMemo(() => {
    const byId = new Map<string, Purchase>();
    for (const p of purchaseHits) byId.set(p.id, p);
    for (const p of purchases.slice(0, 20)) byId.set(p.id, p);
    if (initialPurchase) byId.set(initialPurchase.id, initialPurchase);
    const list = [...byId.values()].sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt))
    );
    return [
      { value: '__none__', label: 'Manual / no bill' },
      ...list.map((p) => ({
        value: p.id,
        label: `${p.purchaseNumber} · ${p.supplierName}`,
      })),
    ];
  }, [purchaseHits, purchases, initialPurchase]);

  const supplierOptions = useMemo(
    () => [
      { value: '__walkin__', label: 'Other' },
      ...suppliers.map((s) => ({ value: s.id, label: s.name })),
    ],
    [suppliers],
  );

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      setHistory(await api.getPurchaseReturns());
    } catch (error: unknown) {
      toast({
        title: 'Failed to load returns',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const applyPurchase = useCallback((p: Purchase | null) => {
    if (!p) {
      setPurchaseId('');
      setSupplierId('');
      setWalkInName('');
      setLines([]);
      setNotes('');
      setSearchTerm('');
      return;
    }
    setPurchaseId(p.id);
    setSupplierId(p.supplierId || '');
    setWalkInName('');
    setNotes('');
    setSearchTerm('');
    // Prefill lines at qty 0 — user enters return qty (avoids accidental full return)
    setLines(
      p.items.map((item) => {
        const product = products.find((x) => x.id === item.productId);
        const pack = resolvePackQty(product) || Number(product?.unitsPerPack) || 0;
        const draft: Line = {
          key: newKey(),
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          quantity: 0,
          looseQty: 0,
          tradePrice: item.tradePrice,
          total: 0,
          currentStock: product?.stock ?? 0,
          currentLooseQty: product?.looseQty ?? 0,
          unitsPerPack: pack || product?.unitsPerPack,
          unit: product?.unit,
          batchId: item.batchId,
          batchNo: item.batchNo,
          expiryDate: item.expiryDate,
        };
        return draft;
      })
    );
  }, [products]);

  // Pre-load purchase from Purchases bill detail (or URL deep link).
  useEffect(() => {
    if (initialPurchase) {
      if (seededPurchaseIdRef.current === initialPurchase.id) return;
      seededPurchaseIdRef.current = initialPurchase.id;
      applyPurchase(initialPurchase);
      return;
    }
    if (seededPurchaseIdRef.current !== null) {
      seededPurchaseIdRef.current = null;
      applyPurchase(null);
    }
  }, [initialPurchase, applyPurchase]);

  const selectedPurchase: Purchase | undefined =
    purchases.find((p) => p.id === purchaseId) ||
    purchaseHits.find((p) => p.id === purchaseId) ||
    (initialPurchase?.id === purchaseId ? initialPurchase : undefined);
  const supplierName =
    selectedPurchase?.supplierName ||
    suppliers.find((s) => s.id === supplierId)?.name ||
    walkInName.trim() ||
    'Supplier';

  const subtotal = useMemo(() => lines.reduce((s, l) => s + lineReturnAmount(l), 0), [lines]);

  const purchaseItemMatches = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term || !selectedPurchase) return [];
    return selectedPurchase.items
      .filter(
        (item) =>
          item.productName.toLowerCase().includes(term) ||
          item.sku.toLowerCase().includes(term)
      )
      .slice(0, 10)
      .map(purchaseItemToProduct);
  }, [searchTerm, selectedPurchase]);

  const productMatches = selectedPurchase ? purchaseItemMatches : apiMatches;

  useEffect(() => {
    const term = searchTerm.trim();
    if (selectedPurchase || !term) {
      setApiMatches([]);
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
        setApiMatches(items);
        mergeProducts(items);
      } catch {
        if (reqId === requestIdRef.current) setApiMatches([]);
      } finally {
        if (reqId === requestIdRef.current) setMatchesLoading(false);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [searchTerm, selectedPurchase, mergeProducts]);

  const addProductLine = (product: Product, qty = 1, batch?: ProductBatch) => {
    const fromPurchase = selectedPurchase?.items.find(
      (i) => i.productId === product.id && (!batch || i.batchId === batch.id)
    );
    const tradePrice = fromPurchase?.tradePrice ?? product.costPrice ?? 0;
    const batchId = batch?.id ?? fromPurchase?.batchId;
    const batchNo = batch?.batchNo ?? fromPurchase?.batchNo;
    const expiryDate = batch?.expiryDate ?? fromPurchase?.expiryDate;
    setLines((prev) => {
      const existing = prev.find(
        (l) => l.productId === product.id && (l.batchId || '') === (batchId || '')
      );
      if (existing) {
        return prev.map((l) => {
          if (l.key !== existing.key) return l;
          const next = { ...l, quantity: l.quantity + qty };
          return { ...next, total: lineReturnAmount(next) };
        });
      }
      const draft: Line = {
        key: newKey(),
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        quantity: qty,
        looseQty: 0,
        tradePrice,
        total: 0,
        currentStock: product.stock,
        currentLooseQty: product.looseQty ?? 0,
        unitsPerPack: resolvePackQty(product) || product.unitsPerPack,
        unit: product.unit,
        batchId,
        batchNo,
        expiryDate,
      };
      draft.total = lineReturnAmount(draft);
      return [...prev, draft];
    });
    setSearchTerm('');
    setTimeout(() => searchRef.current?.focus(), 40);
  };

  const beginAddProduct = (product: Product, qty = 1) => {
    void (async () => {
      const purchaseItems =
        selectedPurchase?.items.filter((i) => i.productId === product.id) || [];
      const purchaseBatches = purchaseItems
        .map((i) => batchFromPurchaseItem(i))
        .filter(Boolean) as ProductBatch[];
      if (purchaseBatches.length > 1) {
        setBatchPick({ product, qty, batches: purchaseBatches });
        return;
      }
      if (purchaseBatches.length === 1) {
        addProductLine(product, qty, purchaseBatches[0]);
        return;
      }
      if (showBatchExpiry) {
        try {
          const batches = sortFefoBatches((await api.getProductBatches(product.id)) as ProductBatch[]);
          if (batches.length > 1) {
            setBatchPick({ product, qty, batches });
            return;
          }
          if (batches.length === 1) {
            addProductLine(product, qty, batches[0]);
            return;
          }
        } catch {
          // fall through without batch
        }
      }
      addProductLine(product, qty);
    })();
  };

  const updateLine = (key: string, patch: Partial<Line>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        next.total = lineReturnAmount(next);
        return next;
      })
    );
  };

  const onPickPurchase = (id: string) => {
    seededPurchaseIdRef.current = id || null;
    if (!id) {
      applyPurchase(null);
      return;
    }
    const p =
      purchases.find((x) => x.id === id) ||
      purchaseHits.find((x) => x.id === id) ||
      (initialPurchase?.id === id ? initialPurchase : undefined);
    if (p) {
      applyPurchase(p);
      return;
    }
    void api
      .getPurchase(id)
      .then((raw) => applyPurchase(raw as Purchase))
      .catch((err) =>
        toast({ title: 'Purchase not found', description: getErrorMessage(err), variant: 'destructive' })
      );
  };

  const handleSave = async () => {
    if (!can('purchaseReturns.create')) return;
    if (savingRef.current) return;
    if (lines.length === 0) {
      toast({ title: 'Add at least one item', variant: 'destructive' });
      return;
    }
    if (!purchaseId) {
      toast({
        title: 'Select a purchase bill',
        description: 'Purchase returns must be linked to a bill.',
        variant: 'destructive',
      });
      return;
    }
    if (lines.every((l) => (Number(l.quantity) || 0) <= 0 && (Number(l.looseQty) || 0) <= 0)) {
      toast({ title: 'Enter strips or tablets to return', variant: 'destructive' });
      return;
    }
    const badLoose = lines.find((l) => {
      const pack = Number(l.unitsPerPack) || 0;
      return pack > 1 && (Number(l.looseQty) || 0) >= pack;
    });
    if (badLoose) {
      toast({
        title: 'Loose qty too high',
        description: `${badLoose.productName}: tablets must be less than pack (${badLoose.unitsPerPack}).`,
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
        description: 'Return will still save — reopen the day from Day Close if needed.',
      });
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const items: PurchaseItem[] = lines
        .filter((l) => (Number(l.quantity) || 0) > 0 || (Number(l.looseQty) || 0) > 0)
        .map(
          ({
            productId,
            productName,
            sku,
            quantity,
            looseQty,
            tradePrice,
            total,
            batchId,
            batchNo,
            expiryDate,
          }) => ({
            productId,
            productName,
            sku,
            quantity,
            looseQty: Math.max(0, Number(looseQty) || 0) || undefined,
            tradePrice,
            total,
            ...(batchId ? { batchId, batchNo, expiryDate } : {}),
          })
        );
      await api.createPurchaseReturn({
        purchaseId: purchaseId || undefined,
        purchaseNumber: selectedPurchase?.purchaseNumber,
        supplierId: purchaseId ? selectedPurchase?.supplierId : supplierId || undefined,
        supplierName,
        items,
        subtotal,
        discount: 0,
        total: subtotal,
        notes: notes.trim() || undefined,
      });
      patchProductStock(
        lines.map((l) => ({
          productId: l.productId,
          delta: -l.quantity,
          looseDelta: -(Number(l.looseQty) || 0) || undefined,
        }))
      );
      toast({ title: 'Purchase return saved' });
      setPurchaseId('');
      setSupplierId('');
      setWalkInName('');
      setLines([]);
      setNotes('');
      await Promise.all([loadHistory(), ensureLoaded(['purchases', 'suppliers'], true)]);
    } catch (error: unknown) {
      toast({
        title: 'Return failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('purchaseReturns.delete')) return;
    if (deletingRef.current) return;
    const recordDate = deleteTarget.createdAt ? dateKey(deleteTarget.createdAt) : '';
    if (recordDate) {
      const ok = await assertRecordDateOpen(recordDate, isAdmin, toast, {
        enableDayClose,
        actionLabel: 'Deleting',
      });
      if (!ok) return;
    } else if (dayClosed && !isAdmin) {
      toast({
        title: 'Day already closed',
        description: 'Deleting is blocked until an admin reopens Day Close.',
        variant: 'destructive',
      });
      return;
    }
    deletingRef.current = true;
    try {
      await api.deletePurchaseReturn(deleteTarget.id);
      patchProductStock(
        deleteTarget.items.map((item) => ({
          productId: item.productId,
          delta: item.quantity,
          looseDelta: Number(item.looseQty) || 0 || undefined,
        }))
      );
      toast({ title: 'Return deleted · stock restored' });
      await Promise.all([loadHistory(), ensureLoaded(['purchases', 'suppliers'], true)]);
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      deletingRef.current = false;
      setDeleteTarget(null);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteTarget, lines, saving, notes, subtotal, supplierId, supplierName, purchaseId, selectedPurchase, dayClosed]);

  useEffect(() => {
    if (!onActionsChange) return;
    onActionsChange({
      canSave: can('purchaseReturns.create') && lines.length > 0 && !!purchaseId,
      saving,
      onSave: () => void handleSave(),
    });
    return () => onActionsChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onActionsChange, lines, saving, notes, subtotal, supplierId, supplierName, purchaseId, selectedPurchase, dayClosed]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <SectionPanel
        tone="return"
        title="Return Entry"
        icon={RotateCcw}
        headerRight={
          <>
            {lines.length > 0 && (
              <Badge variant="secondary" className="ml-1 normal-case font-normal">
                {lines.length} line{lines.length === 1 ? '' : 's'}
              </Badge>
            )}
            {!onActionsChange && can('purchaseReturns.create') && (
              <Button
                type="button"
                size="sm"
                className="h-7 font-bold shrink-0 ml-auto"
                disabled={saving || lines.length === 0}
                onClick={() => void handleSave()}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                Save Return
              </Button>
            )}
          </>
        }
        bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5"
      >
          <div className="flex flex-col gap-1 col-span-2 md:col-span-1">
            <Label className="text-xs font-semibold">From purchase</Label>
            <Input
              value={purchaseSearch}
              onChange={(e) => setPurchaseSearch(e.target.value)}
              placeholder="Search bill # / supplier…"
              className="h-8 mb-1 text-xs"
            />
            <AppSelect
              value={purchaseId || '__none__'}
              onChange={(v) => onPickPurchase(v === '__none__' ? '' : v)}
              options={purchaseOptions}
              placeholder="Select purchase bill"
              isSearchable
            />
          </div>
          {!purchaseId && (
            <p className="col-span-2 md:col-span-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
              Select a purchase bill — returns must be linked to received stock.
            </p>
          )}
          <div className="flex flex-col gap-1 col-span-2 relative">
            <Label className="text-xs font-semibold">Item search</Label>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Scan / search item…"
                className="h-9 pl-9"
                disabled={!can('purchaseReturns.create')}
              />
              {matchesLoading && (
                <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
              )}
            </div>
            {searchTerm.trim() && productMatches.length > 0 && (
              <div className="absolute z-20 left-0 right-0 top-full mt-1 rounded-md border bg-popover shadow-md max-h-48 overflow-auto">
                {productMatches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="w-full text-left px-3 py-2 text-sm hover:bg-muted border-b last:border-0"
                    onClick={() => beginAddProduct(p, 1)}
                  >
                    <span className="font-medium">{p.name}</span>
                    <span className="text-xs text-muted-foreground ml-2">
                      {p.sku} · {formatProductStockLabel(p)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1 col-span-2 md:col-span-4">
            <Label className="text-xs font-semibold">Notes</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="h-9" placeholder="Optional" />
          </div>
      </SectionPanel>

      <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col overflow-hidden rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex justify-between">
          <span>Return Items</span>
          <span className="normal-case font-semibold tabular-nums">Total {formatMoney(subtotal)}</span>
        </div>
        <div className="app-h-scroll min-h-0 flex-1">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Item</TableHead>
                {showBatchExpiry && (
                  <TableHead className="h-8 text-xs hidden md:table-cell">Batch / Exp</TableHead>
                )}
                <TableHead className="h-8 text-xs text-center w-28">Strips</TableHead>
                <TableHead className="h-8 text-xs text-center w-20">Tabs</TableHead>
                <TableHead className="h-8 text-xs text-right w-28">Trade</TableHead>
                <TableHead className="h-8 text-xs text-right w-28">Amount</TableHead>
                <TableHead className="h-8 w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={showBatchExpiry ? 7 : 6} className="h-20 text-center text-sm text-muted-foreground">
                    Select a purchase or search items to return.
                  </TableCell>
                </TableRow>
              ) : (
                lines.map((line) => (
                  <TableRow key={line.key} className="text-sm">
                    <TableCell className="py-1.5">
                      <div className="font-medium">{line.productName}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {line.sku} · On hand{' '}
                        {formatProductStockLabel({
                          stock: line.currentStock,
                          looseQty: line.currentLooseQty,
                          unit: line.unit,
                          unitsPerPack: line.unitsPerPack,
                          packSize: undefined,
                        })}
                      </div>
                    </TableCell>
                    {showBatchExpiry && (
                      <TableCell className="py-1.5 text-xs hidden md:table-cell">
                        <div className="font-mono">{line.batchNo || 'FEFO'}</div>
                        <div className="text-[10px] text-muted-foreground tabular-nums">
                          {line.expiryDate
                            ? formatDate(String(line.expiryDate).slice(0, 10), 'date')
                            : '—'}
                        </div>
                      </TableCell>
                    )}
                    <TableCell className="py-1.5">
                      <div className="flex items-center justify-center gap-0.5">
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-7 w-7"
                          onClick={() => updateLine(line.key, { quantity: Math.max(0, line.quantity - 1) })}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <Input
                          type="number"
                          min={0}
                          value={line.quantity}
                          onChange={(e) =>
                            updateLine(line.key, { quantity: Math.max(0, parseInt(e.target.value, 10) || 0) })
                          }
                          className="h-7 w-14 text-center px-1"
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-7 w-7"
                          onClick={() => updateLine(line.key, { quantity: line.quantity + 1 })}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="py-1.5">
                      {(Number(line.unitsPerPack) || 0) > 1 ? (
                        <Input
                          type="number"
                          min={0}
                          value={line.looseQty ?? 0}
                          onChange={(e) =>
                            updateLine(line.key, {
                              looseQty: Math.max(0, parseInt(e.target.value, 10) || 0),
                            })
                          }
                          className="h-7 w-14 text-center px-1 mx-auto"
                          title="Loose tablets to return"
                        />
                      ) : (
                        <span className="block text-center text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-1.5 text-right tabular-nums">{formatMoney(line.tradePrice)}</TableCell>
                    <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                      {formatMoney(line.total)}
                    </TableCell>
                    <TableCell className="py-1.5">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="flex min-h-[180px] flex-col overflow-hidden rounded-md border bg-card lg:min-h-0">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
          Return History · {history.length}
        </div>
        <div className="app-h-scroll min-h-0 flex-1">
          {loading ? (
            <div className="flex h-20 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Return #</TableHead>
                  <TableHead className="h-8 text-xs">Supplier</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Purchase</TableHead>
                  <TableHead className="h-8 text-right text-xs">Total</TableHead>
                  <TableHead className="h-8 text-xs hidden md:table-cell">Date</TableHead>
                  <TableHead className="h-8 w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-16 text-center text-sm text-muted-foreground">
                      No purchase returns yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  history.map((r) => (
                    <TableRow key={r.id} className={cn('text-sm')}>
                      <TableCell className="py-1.5 font-mono text-xs">{r.returnNumber}</TableCell>
                      <TableCell className="py-1.5">{r.supplierName}</TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                        {r.purchaseNumber || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(r.total)}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden md:table-cell">
                        {formatDate(r.createdAt, 'short')}
                      </TableCell>
                      <TableCell className="py-1.5">
                        {can('purchaseReturns.delete') && (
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
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </div>
      </div>

      <HotkeyBar hint="Purchase Returns · F9 saves">
        <Hotkey keys="F2" label="Item Search" />
        <Hotkey keys="F9" label="Save Return" />
        <Hotkey keys="Enter" label="Add Item" />
      </HotkeyBar>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete purchase return?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.returnNumber}</strong> and restore stock quantities?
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

      <BatchPickDialog
        open={!!batchPick}
        productName={batchPick?.product.name || ''}
        product={batchPick?.product || null}
        batches={batchPick?.batches || []}
        formatDate={formatDate}
        onCancel={() => setBatchPick(null)}
        onPick={(batch) => {
          if (!batchPick) return;
          addProductLine(batchPick.product, batchPick.qty, batch);
          setBatchPick(null);
        }}
      />
    </div>
  );
}
