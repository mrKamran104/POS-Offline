import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { usePermissions } from '@/hooks/usePermissions';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
import { api } from '@/lib/api';
import { proportionalReturnTax, proportionalLineTax } from '@/lib/tax';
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
import { DialogSelectPortal } from '@/components/AppSelect';
import { dialogSelectOutsideGuard } from '@/lib/dialogSelectGuard';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Search, Save, Trash2, Loader2, RotateCcw, ChevronLeft, ChevronRight, Eraser, Eye, FileText } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import type { Product, Purchase, PurchaseItem, PurchaseReturn } from '@/types/pos';
import { getErrorMessage } from '@/lib/errors';
import { applyQtyAdjustKey } from '@/lib/qtyKeyboard';
import { cn } from '@/lib/utils';
import { looseQtyInputTitle, resolvePackQty, usesLooseQtyColumn } from '@/lib/looseStock';
import { LooseTableHead, UnitsTableHead } from '@/components/UnitQtyColumnHeaders';
import { Badge } from '@/components/ui/badge';
import { ListEmptyRow, ListLoadingOverlay } from '@/components/list';
import {
  PurchaseDetailLines,
} from '@/components/purchases/PurchaseDetailLines';
import { purchaseLineQtyLabel } from '@/components/purchases/purchaseLineLabels';

const PAGE_SIZE = 100;

type Line = PurchaseItem & {
  key: string;
  currentStock: number;
  currentLooseQty?: number;
  unitsPerPack?: number;
  unit?: string;
  boughtQty: number;
  boughtLoose: number;
  alreadyQty: number;
  alreadyLoose: number;
  /** Remaining returnable strips on this bill (after prior returns + other cart lines). */
  maxQuantity: number;
  maxLoose?: number;
};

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

function purchaseLineKey(item: Pick<PurchaseItem, 'productId' | 'batchId'>) {
  return `${item.productId}|${item.batchId || ''}`;
}

function purchasedStripLoose(item: PurchaseItem) {
  const qty = Number(item.receivedQty != null ? item.receivedQty : item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  return { qty, loose };
}

function lineHasReturnQty(line: Pick<Line, 'quantity' | 'looseQty'>) {
  return (Number(line.quantity) || 0) > 0 || (Number(line.looseQty) || 0) > 0;
}

function buildReturnLinesFromPurchase(
  purchase: Purchase,
  returnedByKey: Record<string, { qty: number; loose: number }>,
  products: Product[]
): Line[] {
  const seen = new Set<string>();
  const out: Line[] = [];
  for (const item of purchase.items || []) {
    const lineKey = purchaseLineKey(item);
    if (seen.has(lineKey)) continue;
    seen.add(lineKey);
    const bought = purchasedStripLoose(item);
    const used = returnedByKey[lineKey] || { qty: 0, loose: 0 };
    const maxQuantity = Math.max(0, bought.qty - used.qty);
    const maxLoose = Math.max(0, bought.loose - used.loose);
    const live = products.find((x) => x.id === item.productId);
    const pack = resolvePackQty(live || item) || live?.unitsPerPack || item.unitsPerPack;
    const tradePrice = item.tradePrice ?? live?.costPrice ?? 0;
    out.push({
      key: lineKey,
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      quantity: 0,
      looseQty: 0,
      tradePrice,
      total: 0,
      batchId: item.batchId,
      batchNo: item.batchNo,
      expiryDate: item.expiryDate,
      currentStock: live?.stock ?? 0,
      currentLooseQty: live?.looseQty ?? 0,
      unitsPerPack: pack,
      unit: live?.unit,
      boughtQty: bought.qty,
      boughtLoose: bought.loose,
      alreadyQty: used.qty,
      alreadyLoose: used.loose,
      maxQuantity,
      maxLoose,
    });
  }
  return out;
}

type PurchaseReturnsPanelProps = {
  /** Pre-load purchase from Purchases bill detail (or URL deep link). */
  initialPurchase?: Purchase | null;
  /** When true with initialPurchase, open history for that bill and select first return. */
  focusHistory?: boolean;
  /** Only render the create dialog (Purchase Register overlay). */
  dialogOnly?: boolean;
  /** Controlled create-dialog open (dialogOnly or history page). */
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  onClearInitial?: () => void;
  /** Called after a return is saved successfully. */
  onSaved?: () => void;
  /** Jump back to the source purchase bill. */
  onOpenPurchase?: (purchaseId: string) => void;
};

/** Purchase returns — history list on page, new return in a large scrollable dialog. */
export function PurchaseReturnsPanel({
  initialPurchase = null,
  focusHistory = false,
  dialogOnly = false,
  createOpen: createOpenProp,
  onCreateOpenChange,
  onClearInitial,
  onSaved,
  onOpenPurchase,
}: PurchaseReturnsPanelProps) {
  useEnsurePOSData('suppliers', 'purchases');
  const { suppliers, purchases, products, patchProductStock, ensureLoaded } = usePOS();
  const { can, isAdmin } = usePermissions();
  const canCreate = can('purchaseReturns.create');
  const { formatAmount, formatDate, showBatchExpiry, dateKey } = useShopLocale();
  const { dayClosed, enableDayClose } = useDayClosedStatus();
  const { toast } = useToast();
  const savingRef = useRef(false);
  const deletingRef = useRef(false);

  const [pageItems, setPageItems] = useState<PurchaseReturn[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [listLoading, setListLoading] = useState(!dialogOnly);
  const [historySearch, setHistorySearch] = useState('');
  const [purchaseId, setPurchaseId] = useState('');
  const [loadedPurchase, setLoadedPurchase] = useState<Purchase | null>(null);
  const [, setReturnedByKey] = useState<Record<string, { qty: number; loose: number }>>(
    {}
  );
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const {
    target: deleteTarget,
    open: deleteOpen,
    ask: askDelete,
    close: closeDeleteDialog,
    onOpenChange: onDeleteOpenChange,
  } = useConfirmTarget<PurchaseReturn>();
  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [purchaseHits, setPurchaseHits] = useState<Purchase[]>([]);
  const [purchaseLoading, setPurchaseLoading] = useState(false);
  const listRequestIdRef = useRef(0);
  const purchaseSearchReqRef = useRef(0);
  const purchaseLoadReqRef = useRef(0);
  const seededPurchaseIdRef = useRef<string | null>(null);

  const [createOpenUncontrolled, setCreateOpenUncontrolled] = useState(
    () => !dialogOnly && !!initialPurchase && !focusHistory
  );
  const createOpen = createOpenProp ?? createOpenUncontrolled;
  const createOpenRef = useRef(false);
  createOpenRef.current = createOpen;
  const setCreateOpen = useCallback((open: boolean) => {
    onCreateOpenChange?.(open);
    if (createOpenProp === undefined) setCreateOpenUncontrolled(open);
  }, [onCreateOpenChange, createOpenProp]);

  const resetCreateForm = useCallback(() => {
    seededPurchaseIdRef.current = null;
    setPurchaseId('');
    setLoadedPurchase(null);
    setReturnedByKey({});
    setLines([]);
    setNotes('');
    setPurchaseSearch('');
    setPurchaseLoading(false);
  }, []);

  useEffect(() => {
    const term = purchaseSearch.trim();
    const reqId = ++purchaseSearchReqRef.current;
    const handle = window.setTimeout(async () => {
      try {
        const pageRes = await api.getPurchasesPage({
          q: term || undefined,
          limit: 40,
          offset: 0,
        });
        if (reqId !== purchaseSearchReqRef.current) return;
        setPurchaseHits(pageRes.items as Purchase[]);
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
    return list.map((p) => ({
      value: p.id,
      label: `${p.purchaseNumber} · ${p.supplierName}`,
    }));
  }, [purchaseHits, purchases, initialPurchase]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);
  const focusPurchaseId = focusHistory && initialPurchase ? initialPurchase.id : undefined;
  const billLocked = Boolean(initialPurchase) && createOpen;

  const loadHistoryPage = useCallback(
    async (nextPage: number, q: string) => {
      if (dialogOnly) return;
      const reqId = ++listRequestIdRef.current;
      setListLoading(true);
      try {
        const result = await api.getPurchaseReturnsPage({
          q: focusPurchaseId ? undefined : q.trim() || undefined,
          purchaseId: focusPurchaseId,
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== listRequestIdRef.current) return;
        const items = (result.items || []) as PurchaseReturn[];
        const nextTotal = Number(result.total) || 0;
        const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
        if (nextPage > maxPage && nextTotal > 0) {
          setPage(maxPage);
          return;
        }
        setPageItems(items);
        setTotal(nextTotal);
      } catch (error: unknown) {
        if (reqId !== listRequestIdRef.current) return;
        toast({
          title: 'Failed to load returns',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
        setPageItems([]);
        setTotal(0);
      } finally {
        if (reqId === listRequestIdRef.current) setListLoading(false);
      }
    },
    [dialogOnly, toast, focusPurchaseId]
  );

  useEffect(() => {
    setPage(0);
    setSelectedReturnId(null);
  }, [focusPurchaseId]);

  useEffect(() => {
    if (dialogOnly) return;
    const delay = historySearch.trim() && !focusPurchaseId ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadHistoryPage(page, historySearch);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [dialogOnly, page, historySearch, loadHistoryPage, focusPurchaseId]);

  const applyPurchase = useCallback((p: Purchase | null) => {
    if (!p) {
      setPurchaseId('');
      setLoadedPurchase(null);
      setReturnedByKey({});
      setLines([]);
      setNotes('');
      return;
    }
    setPurchaseId(p.id);
    setLoadedPurchase(p);
    setNotes('');
    setLines([]);
  }, []);

  const loadPurchaseForReturn = useCallback(
    async (id: string, seed?: Purchase | null) => {
      const reqId = ++purchaseLoadReqRef.current;
      setPurchaseLoading(true);
      if (seed?.id === id) {
        applyPurchase(seed);
      } else {
        setPurchaseId(id);
        setLines([]);
      }
      try {
        const raw = (await api.getPurchase(id)) as Purchase;
        if (reqId !== purchaseLoadReqRef.current) return;
        applyPurchase(raw);

        // Prior returns for this bill — caps what can still be returned.
        let prior: PurchaseReturn[] = [];
        let priorLoaded = false;
        try {
          const list = (await api.getPurchaseReturns({
            purchaseId: raw.id,
            limit: 500,
          })) as PurchaseReturn[];
          prior = (list || []).filter((r) => r.purchaseId === raw.id);
          priorLoaded = true;
        } catch {
          priorLoaded = false;
        }
        if (reqId !== purchaseLoadReqRef.current) return;
        if (!priorLoaded) {
          toast({
            title: 'Could not load prior purchase returns',
            description: 'Return lines blocked until prior returns load — try again.',
            variant: 'destructive',
          });
          setReturnedByKey({});
          setLines([]);
          return;
        }
        const used: Record<string, { qty: number; loose: number }> = {};
        const capKeys = new Set(
          (raw.items || []).map((it) => purchaseLineKey(it))
        );
        for (const r of prior) {
          for (const it of r.items || []) {
            const batchKey = purchaseLineKey(it);
            const productKey = `${it.productId}|`;
            const key = capKeys.has(batchKey)
              ? batchKey
              : [...capKeys].find((k) => k.startsWith(`${it.productId}|`)) || productKey;
            const prev = used[key] || { qty: 0, loose: 0 };
            prev.qty += Number(it.quantity) || 0;
            prev.loose += Number(it.looseQty) || 0;
            used[key] = prev;
          }
        }
        setReturnedByKey(used);
        setLines(buildReturnLinesFromPurchase(raw, used, products));
      } catch (err) {
        if (reqId !== purchaseLoadReqRef.current) return;
        toast({
          title: 'Purchase not found',
          description: getErrorMessage(err),
          variant: 'destructive',
        });
        applyPurchase(null);
      } finally {
        if (reqId === purchaseLoadReqRef.current) setPurchaseLoading(false);
      }
    },
    [applyPurchase, toast, products]
  );

  // Pre-load purchase into the create dialog — once per id, only when creating.
  useEffect(() => {
    if (!createOpen || !initialPurchase) {
      if (!createOpen) seededPurchaseIdRef.current = null;
      return;
    }
    if (seededPurchaseIdRef.current === initialPurchase.id) return;
    seededPurchaseIdRef.current = initialPurchase.id;
    void loadPurchaseForReturn(initialPurchase.id, initialPurchase);
  }, [createOpen, initialPurchase, loadPurchaseForReturn]);

  const selectedPurchase: Purchase | undefined =
    (loadedPurchase?.id === purchaseId ? loadedPurchase : undefined) ||
    purchases.find((p) => p.id === purchaseId) ||
    purchaseHits.find((p) => p.id === purchaseId) ||
    (initialPurchase?.id === purchaseId ? initialPurchase : undefined);

  useEffect(() => {
    if (dialogOnly) return;
    if (!pageItems.length) {
      setSelectedReturnId(null);
      return;
    }
    setSelectedReturnId((prev) => {
      if (prev && pageItems.some((r) => r.id === prev)) return prev;
      return pageItems[0].id;
    });
  }, [dialogOnly, pageItems]);

  const selectedReturn = useMemo(
    () => pageItems.find((r) => r.id === selectedReturnId) || null,
    [pageItems, selectedReturnId]
  );

  const supplierName =
    selectedPurchase?.supplierName ||
    suppliers.find((s) => s.id === selectedPurchase?.supplierId)?.name ||
    'Supplier';

  const subtotal = useMemo(() => lines.reduce((s, l) => s + lineReturnAmount(l), 0), [lines]);
  const returnTaxEstimate = useMemo(() => {
    if (!selectedPurchase) return 0;
    const hasLineTax = (selectedPurchase.items || []).some((it) => (Number(it.tax) || 0) > 0);
    if (hasLineTax) {
      return Math.round(
        lines.reduce((sum, l) => {
          if (!lineHasReturnQty(l)) return sum;
          const match =
            (selectedPurchase.items || []).find(
              (it) =>
                it.productId === l.productId &&
                (l.batchId ? String(it.batchId || '') === String(l.batchId) : true)
            ) || (selectedPurchase.items || []).find((it) => it.productId === l.productId);
          return sum + proportionalLineTax(match, lineReturnAmount(l));
        }, 0) * 100
      ) / 100;
    }
    if (!(Number(selectedPurchase.tax) > 0)) return 0;
    return proportionalReturnTax(selectedPurchase, subtotal);
  }, [selectedPurchase, lines, subtotal]);
  const returnTotalHint = Math.max(0, Math.round((subtotal + returnTaxEstimate) * 100) / 100);

  const hasReturnQty = useMemo(() => lines.some(lineHasReturnQty), [lines]);
  const showLooseCol = usesLooseQtyColumn(lines);
  const returnItemColSpan = (showBatchExpiry ? 5 : 4) + (showLooseCol ? 1 : 0);
  const canSave = canCreate && !!purchaseId && hasReturnQty && !purchaseLoading;

  const updateLine = (key: string, patch: Partial<Line>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.quantity != null) {
          next.quantity = Math.max(0, Math.min(l.maxQuantity, Number(patch.quantity) || 0));
        }
        if (patch.looseQty != null) {
          const pack = Number(next.unitsPerPack) || 0;
          let loose = Math.max(0, Number(patch.looseQty) || 0);
          const cap = Number(l.maxLoose) || 0;
          if (pack > 1) loose = Math.min(loose, pack - 1, cap);
          else loose = 0;
          next.looseQty = loose;
        }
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
    void loadPurchaseForReturn(id);
  };

  const handleSave = async () => {
    if (!canCreate) return;
    if (savingRef.current) return;
    if (!purchaseId) {
      toast({
        title: 'Select a purchase bill',
        description: 'Purchase returns must be linked to a bill.',
        variant: 'destructive',
      });
      return;
    }
    if (!hasReturnQty) {
      toast({ title: 'Enter packs or loose pieces to return', variant: 'destructive' });
      return;
    }
    const badLoose = lines.find((l) => {
      const pack = Number(l.unitsPerPack) || 0;
      return pack > 1 && (Number(l.looseQty) || 0) >= pack;
    });
    if (badLoose) {
      toast({
        title: 'Loose qty too high',
        description: `${badLoose.productName}: loose pieces must be less than pack (${badLoose.unitsPerPack}).`,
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
      const items: PurchaseItem[] = lines.filter(lineHasReturnQty).map(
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
        purchaseId,
        purchaseNumber: selectedPurchase?.purchaseNumber,
        supplierId: selectedPurchase?.supplierId,
        supplierName,
        items,
        subtotal,
        discount: 0,
        total: subtotal,
        notes: notes.trim() || undefined,
      });
      patchProductStock(
        items.map((l) => ({
          productId: l.productId,
          delta: -l.quantity,
          looseDelta: -(Number(l.looseQty) || 0) || undefined,
        }))
      );
      toast({ title: 'Purchase return saved' });
      setCreateOpen(false);
      window.setTimeout(() => {
        if (!createOpenRef.current) {
          resetCreateForm();
          onClearInitial?.();
        }
      }, 220);
      onSaved?.();
      if (!dialogOnly) {
        if (page !== 0) setPage(0);
        else await loadHistoryPage(0, historySearch);
      }
      await ensureLoaded(['purchases', 'suppliers'], true);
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
      if (selectedReturnId === deleteTarget.id) setSelectedReturnId(null);
      const nextTotal = Math.max(0, total - 1);
      const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
      const nextPage = Math.min(page, maxPage);
      if (nextPage !== page) setPage(nextPage);
      else await loadHistoryPage(nextPage, historySearch);
      await ensureLoaded(['purchases', 'suppliers'], true);
      onSaved?.();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      deletingRef.current = false;
      closeDeleteDialog();
    }
  };

  useEffect(() => {
    if (!createOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget) return;
      if (e.key === 'F8') {
        e.preventDefault();
        if (billLocked && initialPurchase) {
          void loadPurchaseForReturn(initialPurchase.id, initialPurchase);
          setNotes('');
        } else {
          resetCreateForm();
          onClearInitial?.();
        }
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOpen, deleteTarget, lines, saving, notes, subtotal, purchaseId, selectedPurchase, dayClosed, hasReturnQty]);

  const createDialog = (
    <Dialog
      open={createOpen}
      onOpenChange={(open) => {
        setCreateOpen(open);
        if (!open) {
          window.setTimeout(() => {
            if (!createOpenRef.current) {
              resetCreateForm();
              onClearInitial?.();
            }
          }, 220);
        }
      }}
    >
      <DialogContent
        className="flex h-[min(92vh,920px)] w-[min(1100px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:rounded-lg"
        onPointerDownOutside={dialogSelectOutsideGuard}
        onInteractOutside={dialogSelectOutsideGuard}
        onFocusOutside={dialogSelectOutsideGuard}
      >
        <DialogHeader className="shrink-0 space-y-1 border-b px-4 py-3 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <RotateCcw className="h-4 w-4" />
            New Purchase Return
          </DialogTitle>
          <DialogDescription>
            {billLocked
              ? 'Enter return qty on this bill and Save (F9). Fully returned lines stay locked.'
              : 'Select a purchase bill — enter return qty and Save (F9).'}
          </DialogDescription>
        </DialogHeader>

        <DialogSelectPortal className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
          {billLocked ? (
            <div className="shrink-0 rounded-md border bg-muted/30 px-3 py-2 text-sm">
              {purchaseLoading ? (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading bill…
                </p>
              ) : selectedPurchase ? (
                <>
                  <p className="text-[10px] uppercase text-muted-foreground">Returning against</p>
                  <p className="truncate font-semibold">
                    {selectedPurchase.purchaseNumber} · {selectedPurchase.supplierName}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatDate(selectedPurchase.createdAt, 'datetime')} · Bill{' '}
                    {formatAmount(selectedPurchase.total)} · {selectedPurchase.items.length} line
                    {selectedPurchase.items.length === 1 ? '' : 's'}
                  </p>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">Loading bill…</p>
              )}
            </div>
          ) : (
          <div className="shrink-0 grid grid-cols-1 gap-2 rounded-md border bg-card p-2.5 md:grid-cols-[1fr_auto_1fr]">
            <div className="relative z-[600] space-y-1">
              <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
                From purchase
              </Label>
              <Input
                value={purchaseSearch}
                onChange={(e) => setPurchaseSearch(e.target.value)}
                placeholder="Search bill # / supplier…"
                className="h-8 text-xs"
              />
              <Select
                value={purchaseId || undefined}
                onValueChange={(v) => onPickPurchase(v)}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Select purchase bill" />
                </SelectTrigger>
                <SelectContent position="popper" className="max-h-72">
                  {purchaseOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9"
                onClick={() => {
                  resetCreateForm();
                  onClearInitial?.();
                }}
              >
                <Eraser className="h-3.5 w-3.5 mr-1" />
                Clear
              </Button>
            </div>
            <div className="min-h-[52px] flex flex-col justify-center rounded border bg-muted/30 px-3 py-1.5 text-sm">
              {purchaseLoading ? (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading bill…
                </p>
              ) : selectedPurchase ? (
                <>
                  <p className="truncate font-semibold">
                    {selectedPurchase.purchaseNumber} · {selectedPurchase.supplierName}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatDate(selectedPurchase.createdAt, 'datetime')} · Bill{' '}
                    {formatAmount(selectedPurchase.total)} · {selectedPurchase.items.length} line
                    {selectedPurchase.items.length === 1 ? '' : 's'}
                  </p>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">Select a purchase bill to continue</p>
              )}
            </div>
          </div>
          )}

          <div className="shrink-0 space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">Notes</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="h-9"
              placeholder="Optional"
            />
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
            <div className="flex shrink-0 justify-between border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
              <span>Return Items</span>
              <span className="normal-case font-semibold tabular-nums">
                {returnTaxEstimate > 0
                  ? `Items ${formatAmount(subtotal)} · Tax ${formatAmount(returnTaxEstimate)} · Total ${formatAmount(returnTotalHint)}`
                  : `Total ${formatAmount(subtotal)}`}
              </span>
            </div>
            <div className="app-h-scroll min-h-0 flex-1">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Item</TableHead>
                    {showBatchExpiry && (
                      <TableHead className="h-8 text-xs hidden md:table-cell">Batch / Exp</TableHead>
                    )}
                    <UnitsTableHead className="w-28" />
                    {showLooseCol && <LooseTableHead className="w-20" />}
                    <TableHead className="h-8 w-28 text-right text-xs">Trade</TableHead>
                    <TableHead className="h-8 w-28 text-right text-xs">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={returnItemColSpan}
                        className="h-20 text-center text-sm text-muted-foreground"
                      >
                        {selectedPurchase
                          ? purchaseLoading
                            ? 'Loading bill items…'
                            : 'All items on this bill are already fully returned.'
                          : 'Select a purchase bill first.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    lines.map((line) => {
                      const rowLocked =
                        line.maxQuantity <= 0 && (Number(line.maxLoose) || 0) <= 0;
                      return (
                      <TableRow
                        key={line.key}
                        className={cn('text-sm', rowLocked && 'opacity-50')}
                      >
                        <TableCell className="py-1.5">
                          <div className="font-medium">{line.productName}</div>
                          <div className="text-[10px] text-muted-foreground">
                            {line.sku ? `${line.sku} · ` : ''}
                            Bought{' '}
                            {purchaseLineQtyLabel({
                              quantity: line.boughtQty,
                              receivedQty: line.boughtQty,
                              looseQty: line.boughtLoose,
                            })}
                            {(line.alreadyQty || 0) + (line.alreadyLoose || 0) > 0
                              ? ` · Returned ${purchaseLineQtyLabel({
                                  quantity: line.alreadyQty,
                                  receivedQty: line.alreadyQty,
                                  looseQty: line.alreadyLoose,
                                })}`
                              : ''}
                            {rowLocked
                              ? ' · Fully returned'
                              : ` · Left ${purchaseLineQtyLabel({
                                  quantity: line.maxQuantity,
                                  receivedQty: line.maxQuantity,
                                  looseQty: line.maxLoose,
                                })}`}
                          </div>
                        </TableCell>
                        {showBatchExpiry && (
                          <TableCell className="hidden py-1.5 text-xs md:table-cell align-middle">
                            <div className="font-mono">{line.batchNo || '—'}</div>
                            <div className="text-[10px] tabular-nums text-muted-foreground">
                              {line.expiryDate
                                ? formatDate(String(line.expiryDate).slice(0, 10), 'date')
                                : '—'}
                            </div>
                          </TableCell>
                        )}
                        <TableCell className="py-1.5">
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={line.quantity}
                            disabled={rowLocked}
                            onChange={(e) =>
                              updateLine(line.key, {
                                quantity: Math.max(0, parseInt(e.target.value, 10) || 0),
                              })
                            }
                            onKeyDown={(e) => {
                              if (rowLocked) return;
                              const next = applyQtyAdjustKey(e, line.quantity, {
                                min: 0,
                                max: line.maxQuantity,
                                step: 1,
                              });
                              if (next != null) updateLine(line.key, { quantity: next });
                            }}
                            className="no-spinner mx-auto h-7 w-14 px-1 text-center tabular-nums"
                            title={`Packs — +/− · max ${line.maxQuantity}`}
                          />
                          <p className="mt-0.5 text-center text-[10px] text-muted-foreground">
                            max {line.maxQuantity}
                          </p>
                        </TableCell>
                        {showLooseCol && (
                          <TableCell className="py-1.5">
                            {(Number(line.unitsPerPack) || 0) > 1 ? (
                              <Input
                                type="text"
                                inputMode="numeric"
                                value={line.looseQty ?? 0}
                                disabled={rowLocked}
                                onChange={(e) =>
                                  updateLine(line.key, {
                                    looseQty: Math.max(0, parseInt(e.target.value, 10) || 0),
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (rowLocked) return;
                                  const next = applyQtyAdjustKey(e, line.looseQty ?? 0, {
                                    min: 0,
                                    step: 1,
                                  });
                                  if (next != null) updateLine(line.key, { looseQty: next });
                                }}
                                className="no-spinner mx-auto h-7 w-14 px-1 text-center tabular-nums"
                                title={looseQtyInputTitle('return')}
                              />
                            ) : (
                              <span className="block text-center text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        )}
                        <TableCell className="py-1.5 text-right tabular-nums">
                          {formatAmount(line.tradePrice)}
                        </TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatAmount(line.total)}
                        </TableCell>
                      </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </DialogSelectPortal>

        <DialogFooter className="shrink-0 gap-2 border-t px-4 py-3 sm:justify-between">
          <p className="text-xs text-muted-foreground self-center">
            {billLocked ? 'F8 reset qty · F9 save' : 'F8 clear · F9 save'}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCreateOpen(false);
                window.setTimeout(() => {
                  if (!createOpenRef.current) {
                    resetCreateForm();
                    onClearInitial?.();
                  }
                }, 220);
              }}
            >
              Cancel
            </Button>
            {canCreate && (
              <Button
                type="button"
                disabled={saving || !canSave}
                onClick={() => void handleSave()}
              >
                {saving ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="mr-1 h-3.5 w-3.5" />
                )}
                Save Return (F9)
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  const deleteDialog = (
    <AlertDialog open={deleteOpen} onOpenChange={onDeleteOpenChange}>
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
  );

  if (dialogOnly) {
    return createDialog;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
      {focusPurchaseId && initialPurchase ? (
        <div className="flex shrink-0 items-center justify-between gap-2 rounded-md border bg-card px-3 py-2">
          <div className="min-w-0">
            <p className="text-[10px] uppercase text-muted-foreground">Returns for bill</p>
            <p className="truncate text-sm">
              <span className="font-mono font-semibold">{initialPurchase.purchaseNumber}</span>
              <span className="text-muted-foreground"> · {initialPurchase.supplierName}</span>
            </p>
          </div>
          <Badge variant="secondary" className="h-6 shrink-0 tabular-nums">
            {total} return{total === 1 ? '' : 's'}
          </Badge>
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.15fr)]">
        <div className="relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          {listLoading && <ListLoadingOverlay />}
          <div className="flex shrink-0 flex-col gap-1.5 border-b bg-muted/50 px-3 py-1.5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Return Register
              <span className="ml-1.5 font-normal normal-case text-muted-foreground">
                {total === 0 ? (
                  '0'
                ) : (
                  <>
                    {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{' '}
                    <b className="text-foreground">{total}</b>
                  </>
                )}
              </span>
            </span>
            {!focusPurchaseId && (
              <div className="relative w-full sm:w-96">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={historySearch}
                  onChange={(e) => {
                    setHistorySearch(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Search return # / bill / supplier…"
                  className="h-8 pl-9 text-sm"
                />
              </div>
            )}
          </div>
          <div className="app-h-scroll min-h-0 flex-1">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Return #</TableHead>
                  <TableHead className="h-8 text-xs">Date / Time</TableHead>
                  <TableHead className="h-8 text-xs">Supplier</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Purchase</TableHead>
                  <TableHead className="h-8 text-center text-xs">Items</TableHead>
                  <TableHead className="h-8 text-right text-xs">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageItems.length === 0 && !listLoading ? (
                  <ListEmptyRow
                    colSpan={6}
                    message={
                      historySearch.trim()
                        ? 'No returns match search.'
                        : focusPurchaseId
                          ? 'No returns on this bill.'
                          : 'No purchase returns yet.'
                    }
                  />
                ) : (
                  pageItems.map((r) => {
                    const itemCount = r.items?.length || 0;
                    return (
                      <TableRow
                        key={r.id}
                        onClick={() => setSelectedReturnId(r.id)}
                        className={cn(
                          'cursor-pointer text-sm',
                          selectedReturnId === r.id && 'bg-orange-500/10 hover:bg-orange-500/15'
                        )}
                      >
                        <TableCell className="py-1.5 font-mono text-xs font-semibold text-orange-600">
                          {r.returnNumber}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground whitespace-nowrap">
                          {formatDate(r.createdAt, 'datetime')}
                        </TableCell>
                        <TableCell className="py-1.5 font-medium truncate max-w-[140px]">
                          {r.supplierName}
                        </TableCell>
                        <TableCell className="hidden py-1.5 font-mono text-xs sm:table-cell">
                          {r.purchaseNumber || '—'}
                        </TableCell>
                        <TableCell className="py-1.5 text-center tabular-nums">{itemCount}</TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums text-orange-600">
                          {formatAmount(r.total)}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          {total > 0 && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/40 px-2 py-1">
              <span className="text-xs text-muted-foreground">
                Page {page + 1} of {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7"
                  disabled={listLoading || page <= 0}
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
                  disabled={listLoading || page >= totalPages - 1}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Return Detail
            </span>
            {selectedReturn && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {selectedReturn.returnNumber}
              </Badge>
            )}
          </div>
          {!selectedReturn ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-muted-foreground">
              <Eye className="h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">Select a return</p>
              <p className="text-xs text-center">Click a row to see what was returned.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 border-b p-3 text-sm">
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Supplier</p>
                  <p className="font-semibold truncate">{selectedReturn.supplierName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Date</p>
                  <p className="font-medium text-xs">{formatDate(selectedReturn.createdAt, 'long')}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Against bill</p>
                  <p className="font-mono font-semibold truncate">
                    {selectedReturn.purchaseNumber || '—'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Items</p>
                  <p className="font-medium tabular-nums">{selectedReturn.items.length}</p>
                </div>
              </div>

              <PurchaseDetailLines
                items={selectedReturn.items}
                subtotal={selectedReturn.subtotal}
                discount={selectedReturn.discount || 0}
                tax={selectedReturn.tax}
                total={selectedReturn.total}
                notes={selectedReturn.notes}
                totalLabel="Return Total"
                totalClassName="text-orange-600"
                formatAmount={formatAmount}
                formatDate={formatDate}
                showBatchExpiry={showBatchExpiry}
              />

              <div className="shrink-0 space-y-1.5 border-t bg-muted/30 p-3 text-sm">
                <div className="flex flex-wrap gap-1.5">
                  {selectedReturn.purchaseId && onOpenPurchase && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => onOpenPurchase(selectedReturn.purchaseId!)}
                    >
                      <FileText className="h-3.5 w-3.5 mr-1" />
                      Open bill
                    </Button>
                  )}
                  {can('purchaseReturns.delete') && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-8"
                      onClick={() => askDelete(selectedReturn)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {createDialog}
      {deleteDialog}
    </div>
  );
}

/** Overlay dialog for New Return from Purchase Register (no history chrome). */
export function PurchaseReturnDialog({
  open,
  onOpenChange,
  initialPurchase = null,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPurchase?: Purchase | null;
  onSaved?: () => void;
}) {
  return (
    <PurchaseReturnsPanel
      dialogOnly
      createOpen={open}
      onCreateOpenChange={onOpenChange}
      initialPurchase={initialPurchase}
      onSaved={onSaved}
    />
  );
}
