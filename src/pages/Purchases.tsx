import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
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
  Save,
  Trash2,
  Eraser,
  Search,
  Loader2,
  Truck,
  PackagePlus,
  RotateCcw,
  ArrowLeft,
  Eye,
  Pencil,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  PurchaseReturnsPanel,
  PurchaseReturnDialog,
} from '@/components/purchases/PurchaseReturnsPanel';
import { PurchaseOrdersPanel } from '@/components/purchases/PurchaseOrdersPanel';
import {
  PurchaseDetailLines,
} from '@/components/purchases/PurchaseDetailLines';
import {
  purchaseLineQtyLabel,
  purchaseLineTaxLabel,
} from '@/components/purchases/purchaseLineLabels';
import { paymentMethodLabel } from '@/lib/paymentSplit';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { resolveDiscountAmount, discountLabel, discountPercentOfSubtotal } from '@/lib/discount';
import { lineTaxSplit } from '@/lib/tax';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { renderJsreportHtml, simpleA4ToJsreport } from '@/lib/reportJsreport';
import { StockInsightsPanel } from '@/components/stock/StockInsightsPanel';
import type { PurchaseSuggestion, StockInsights } from '@/lib/stockInsights';
import { Product, Purchase, PurchaseItem, PurchaseOrder } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { formatProductStockLabel, looseQtyInputTitle, usesLooseQtyColumn } from '@/lib/looseStock';
import { applyQtyAdjustKey } from '@/lib/qtyKeyboard';
import {
  parseDecimalTyping,
  roundDecimal,
  sanitizeDecimalTyping,
} from '@/lib/decimalTyping';
import { LooseTableHead } from '@/components/UnitQtyColumnHeaders';
import { reportShopChrome } from '@/lib/reportColumns';

const HISTORY_PAGE_SIZE = 100;

type DateRange = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

type Line = PurchaseItem & {
  key: string;
  unit?: string;
  unitsPerPack?: number;
  currentStock: number;
  currentLooseQty?: number;
  freeSample?: boolean;
};

function lineBillAmount(
  line: Pick<Line, 'receivedQty' | 'quantity' | 'looseQty' | 'tradePrice' | 'unitsPerPack' | 'freeSample'>
) {
  if (line.freeSample) return 0;
  const pack = Number(line.unitsPerPack) || 0;
  const recv = Number(line.receivedQty ?? line.quantity) || 0;
  const loose = Math.max(0, Number(line.looseQty) || 0);
  const trade = Number(line.tradePrice) || 0;
  let amt = recv * trade;
  if (pack > 1 && loose > 0) amt += loose * (trade / pack);
  return Math.round(amt * 1000) / 1000;
}

function withLineTax<T extends Pick<Line, 'taxRatePercent' | 'tax' | 'taxInclusive'> & { total: number }>(
  line: T,
  opts?: { keepExplicitTax?: boolean }
): T {
  const rate = Math.max(0, Math.min(100, Number(line.taxRatePercent) || 0));
  const inclusive = Boolean(line.taxInclusive) && rate > 0;
  const split = lineTaxSplit(line.total, rate, {
    inclusive,
    explicitTax: !rate && opts?.keepExplicitTax ? line.tax : null,
  });
  return {
    ...line,
    total: split.net,
    taxRatePercent: rate > 0 ? rate : undefined,
    tax: split.tax,
    taxInclusive: inclusive || undefined,
  };
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <Label className="text-xs font-semibold text-foreground/80">{label}</Label>
      {children}
    </div>
  );
}

function newKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function Purchases() {
  useEnsurePOSData('suppliers', 'purchases');
  const { suppliers, purchases, addPurchase, deletePurchase, mergeProducts } = usePOS();
  const { can, canAccessPage, canViewCostPrice } = usePermissions();
  const { isAdmin } = useAuth();
  const {
    formatAmount,
    formatDate,
    showBatchExpiry,
    timezone,
    discountMode,
    todayKey,
    subDaysFromKey,
    nowParts,
    shopType,
  } = useShopLocale();
  const { dayClosed } = useDayClosedStatus();
  const { settings: printSettings, logoUrl } = usePrintAssets();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const showStockIn = canAccessPage('purchases');
  const showReturns = canAccessPage('purchaseReturns');

  const urlWantsReturn =
    searchParams.get('return') === '1' || searchParams.get('tab') === 'returns';
  const urlWantsOrders =
    searchParams.get('po') === '1' || searchParams.get('tab') === 'orders';

  const [returnMode, setReturnMode] = useState(
    () => (urlWantsReturn && showReturns) || (!showStockIn && showReturns)
  );
  const [poMode, setPoMode] = useState(() => urlWantsOrders && showStockIn);
  const [poCreateOpen, setPoCreateOpen] = useState(false);
  const [poSeedSuggestions, setPoSeedSuggestions] = useState<PurchaseSuggestion[] | undefined>();
  const [receivingPoId, setReceivingPoId] = useState<string | null>(null);
  const [returnPurchase, setReturnPurchase] = useState<Purchase | null>(null);
  const returnPurchaseIdRef = useRef<string | null>(null);
  const [returnFocusHistory, setReturnFocusHistory] = useState(false);
  const [createReturnOpen, setCreateReturnOpen] = useState(false);
  const [createReturnPurchase, setCreateReturnPurchase] = useState<Purchase | null>(null);

  const [stockInsights, setStockInsights] = useState<StockInsights | null>(null);
  const [stockInsightsLoading, setStockInsightsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setStockInsightsLoading(true);
    api
      .getStockInsights()
      .then((res) => {
        if (!cancelled) setStockInsights(res as StockInsights);
      })
      .catch(() => {
        if (!cancelled) setStockInsights(null);
      })
      .finally(() => {
        if (!cancelled) setStockInsightsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const clearReturnQuery = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('return');
    next.delete('purchase');
    next.delete('tab');
    next.delete('po');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const setOrdersQuery = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'orders');
    next.delete('return');
    next.delete('purchase');
    next.delete('po');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const startOrders = useCallback(() => {
    setReturnMode(false);
    setPoMode(true);
    setOrdersQuery();
  }, [setOrdersQuery]);

  const backToPurchasesFromPo = useCallback(() => {
    setPoMode(false);
    clearReturnQuery();
  }, [clearReturnQuery]);

  const setReturnQuery = useCallback(
    (purchaseId?: string | null) => {
      const next = new URLSearchParams(searchParams);
      next.set('return', '1');
      next.delete('tab');
      if (purchaseId) next.set('purchase', purchaseId);
      else next.delete('purchase');
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const startReturn = useCallback((p: Purchase) => {
    setCreateReturnPurchase(p);
    setCreateReturnOpen(true);
  }, []);

  const startReturnDetails = useCallback(
    (p: Purchase) => {
      setReturnPurchase(p);
      returnPurchaseIdRef.current = p.id;
      setReturnFocusHistory(true);
      setReturnMode(true);
      setReturnQuery(p.id);
    },
    [setReturnQuery]
  );

  const startReturnsHistory = useCallback(() => {
    setReturnPurchase(null);
    returnPurchaseIdRef.current = null;
    setReturnFocusHistory(false);
    setReturnMode(true);
    setReturnQuery(null);
  }, [setReturnQuery]);

  const backToPurchases = useCallback(() => {
    setReturnMode(false);
    setReturnPurchase(null);
    returnPurchaseIdRef.current = null;
    setReturnFocusHistory(false);
    setCreateReturnOpen(false);
    setCreateReturnPurchase(null);
    clearReturnQuery();
  }, [clearReturnQuery]);

  // Sync return / orders mode from URL / permission-only returns access
  useEffect(() => {
    const wantOrders = searchParams.get('po') === '1' || searchParams.get('tab') === 'orders';
    if (wantOrders && showStockIn) {
      setPoMode(true);
      setReturnMode(false);
      return;
    }
    if (!wantOrders) setPoMode(false);

    if (!showReturns) {
      if (returnMode) {
        setReturnMode(false);
        setReturnPurchase(null);
        returnPurchaseIdRef.current = null;
        setReturnFocusHistory(false);
      }
      return;
    }

    if (!showStockIn) {
      setReturnMode(true);
    }

    const wantReturn = searchParams.get('return') === '1' || searchParams.get('tab') === 'returns';
    if (!wantReturn) return;

    setReturnMode(true);
    setPoMode(false);

    const purchaseId = searchParams.get('purchase');
    if (!purchaseId) {
      if (returnPurchaseIdRef.current !== null) {
        setReturnPurchase(null);
        returnPurchaseIdRef.current = null;
        setReturnFocusHistory(false);
      }
      return;
    }

    if (returnPurchaseIdRef.current === purchaseId) {
      return;
    }

    const local = purchases.find((p) => p.id === purchaseId) || null;
    if (local) {
      setReturnPurchase(local);
      returnPurchaseIdRef.current = local.id;
      setReturnFocusHistory(true);
      return;
    }

    // Older than context cache (last 100) — fetch by id for deep-link returns.
    let cancelled = false;
    returnPurchaseIdRef.current = purchaseId;
    void api
      .getPurchase(purchaseId)
      .then((row) => {
        if (cancelled) return;
        const purchase = row as Purchase;
        if (!purchase?.id) {
          returnPurchaseIdRef.current = null;
          setReturnPurchase(null);
          setReturnFocusHistory(false);
          return;
        }
        setReturnPurchase(purchase);
        setReturnFocusHistory(true);
      })
      .catch(() => {
        if (cancelled) return;
        returnPurchaseIdRef.current = null;
        setReturnPurchase(null);
        setReturnFocusHistory(false);
        toast({
          title: 'Purchase not found',
          description: 'Could not open this purchase for return.',
          variant: 'destructive',
        });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, showStockIn, showReturns, purchases]);

  const [supplierId, setSupplierId] = useState<string>('');
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState('0');
  const [paidAmount, setPaidAmount] = useState('');
  /** Draft strings for decimal inputs (trade / tax) so "9." typing works. */
  const [lineDecDraft, setLineDecDraft] = useState<Record<string, string>>({});
  const [payMethod, setPayMethod] = useState<'cash' | 'card' | 'bank'>('cash');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const savingRef = useRef(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState('all');
  const [historyPeriod, setHistoryPeriod] = useState<DateRange>('month');
  const [historyCustomStart, setHistoryCustomStart] = useState(() => subDaysFromKey(todayKey(), 30));
  const [historyCustomEnd, setHistoryCustomEnd] = useState(() => todayKey());
  const [historyPage, setHistoryPage] = useState(0);
  const [historyItems, setHistoryItems] = useState<Purchase[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<Purchase | null>(null);
  const [saving, setSaving] = useState(false);
  const {
    target: deleteTarget,
    open: deleteOpen,
    ask: askDelete,
    close: closeDeleteDialog,
    onOpenChange: onDeleteOpenChange,
  } = useConfirmTarget<Purchase>();
  const {
    target: editTarget,
    open: editOpen,
    ask: askEditPurchase,
    close: closeEditPurchase,
    onOpenChange: onEditPurchaseOpenChange,
  } = useConfirmTarget<Purchase>();
  const [editNotes, setEditNotes] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editPaid, setEditPaid] = useState('');
  const [editPayMethod, setEditPayMethod] = useState<'cash' | 'card' | 'bank'>('cash');
  const [editDiscount, setEditDiscount] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewTitle, setPreviewTitle] = useState('Purchase');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [productMatches, setProductMatches] = useState<Product[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);
  const historyReqRef = useRef(0);
  const [createOpen, setCreateOpen] = useState(false);
  const createOpenRef = useRef(false);
  createOpenRef.current = createOpen;

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);
  const supplierName = selectedSupplier?.name || '';

  const supplierOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        label: s.company ? `${s.name} · ${s.company}` : s.name,
      })),
    [suppliers]
  );

  const subtotal = useMemo(() => lines.reduce((sum, l) => sum + (Number(l.total) || 0), 0), [lines]);
  const showLooseCol = usesLooseQtyColumn(lines);
  const showOrderedCol = Boolean(receivingPoId);
  const purchaseItemColSpan =
    (showBatchExpiry ? 12 : 10) -
    (showLooseCol ? 0 : 1) -
    (showOrderedCol ? 0 : 1) +
    1; // FOC column
  const discountInput = Math.max(0, parseFloat(discount) || 0);
  const discountNum = resolveDiscountAmount(subtotal, discountInput, discountMode);
  const taxAmount = useMemo(
    () => Math.round(lines.reduce((sum, l) => sum + (Number(l.tax) || 0), 0) * 100) / 100,
    [lines]
  );
  const total = Math.max(0, Math.round((subtotal - discountNum + taxAmount) * 100) / 100);
  const historyPageCount = Math.max(1, Math.ceil(historyTotal / HISTORY_PAGE_SIZE));

  const historyRange = useMemo(() => {
    const today = todayKey();
    const pad = (n: number) => String(n).padStart(2, '0');

    if (historyPeriod === 'today') {
      return { from: today, to: today };
    }

    if (historyPeriod === 'yesterday') {
      const day = subDaysFromKey(today, 1);
      return { from: day, to: day };
    }

    if (historyPeriod === 'week') {
      return { from: subDaysFromKey(today, 6), to: today };
    }

    if (historyPeriod === 'custom') {
      return { from: historyCustomStart, to: historyCustomEnd };
    }

    const { year, month } = nowParts();
    const monthStart = `${year}-${pad(month)}-01`;
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    const monthEnd = subDaysFromKey(`${nextYear}-${pad(nextMonth)}-01`, 1);
    return { from: monthStart, to: monthEnd };
  }, [historyPeriod, historyCustomStart, historyCustomEnd, nowParts, todayKey, subDaysFromKey]);

  useEffect(() => {
    const term = searchTerm.trim();
    if (!term) {
      setProductMatches([]);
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
        setProductMatches(items);
        mergeProducts(items);
      } catch {
        if (reqId === requestIdRef.current) setProductMatches([]);
      } finally {
        if (reqId === requestIdRef.current) setMatchesLoading(false);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [searchTerm, mergeProducts]);

  const loadHistory = useCallback(async () => {
    const reqId = ++historyReqRef.current;
    setHistoryLoading(true);
    try {
      const page = await api.getPurchasesPage({
        q: historySearch.trim() || undefined,
        status: historyStatus === 'all' ? undefined : historyStatus,
        from: historyRange.from,
        to: historyRange.to,
        tz: timezone,
        limit: HISTORY_PAGE_SIZE,
        offset: historyPage * HISTORY_PAGE_SIZE,
      });
      if (reqId !== historyReqRef.current) return;
      setHistoryItems(page.items as Purchase[]);
      setHistoryTotal(page.total);
    } catch {
      if (reqId === historyReqRef.current) {
        setHistoryItems([]);
        setHistoryTotal(0);
      }
    } finally {
      if (reqId === historyReqRef.current) setHistoryLoading(false);
    }
  }, [historySearch, historyStatus, historyRange, historyPage, timezone]);

  useEffect(() => {
    const handle = window.setTimeout(() => void loadHistory(), 220);
    return () => window.clearTimeout(handle);
  }, [loadHistory]);

  useEffect(() => {
    setHistoryPage(0);
  }, [historySearch, historyStatus, historyPeriod, historyCustomStart, historyCustomEnd]);

  const selectedPurchase =
    selectedDetail?.id === selectedId
      ? selectedDetail
      : historyItems.find((p) => p.id === selectedId) ||
        purchases.find((p) => p.id === selectedId) ||
        null;
  const selectedStatus = (selectedPurchase?.status || 'paid').toLowerCase();
  const selectedPaid = selectedPurchase?.paidAmount ?? 0;
  const selectedBalance = selectedPurchase
    ? selectedPurchase.balanceDue ?? Math.max(0, selectedPurchase.total - selectedPaid)
    : 0;
  const selectedReturnCredit = selectedPurchase?.returnCredit || 0;
  const selectedNetAfter =
    selectedPurchase?.netAfterReturns ?? Math.max(0, selectedBalance - selectedReturnCredit);

  useEffect(() => {
    if (!selectedId) {
      setSelectedDetail(null);
      return;
    }
    const fromPage = historyItems.find((p) => p.id === selectedId);
    if (fromPage) {
      setSelectedDetail(fromPage);
      return;
    }
    let cancelled = false;
    void api
      .getPurchase(selectedId)
      .then((p) => {
        if (!cancelled) setSelectedDetail(p as Purchase);
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedDetail(null);
          setSelectedId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, historyItems]);

  const addProductLine = useCallback(
    (product: Product, qty = 1) => {
      setLines((prev) => {
        // Only merge into an existing line when batch/expiry/trade price already
        // match — otherwise a second scan of the same SKU (different batch or
        // supplier price) would silently discard the new batch's cost/expiry.
        const rawCost = product.costPrice;
        const hasVisibleCost =
          canViewCostPrice &&
          rawCost != null &&
          Number.isFinite(Number(rawCost)) &&
          Number(rawCost) > 0;
        const tradePrice = hasVisibleCost ? Number(rawCost) : 0;
        const batchNo = product.batchNo || '';
        const expiryDate = product.expiryDate || '';
        const existing = prev.find(
          (l) =>
            l.productId === product.id &&
            (l.batchNo || '') === batchNo &&
            (l.expiryDate || '') === expiryDate &&
            Math.abs((Number(l.tradePrice) || 0) - tradePrice) < 0.001
        );
        if (existing) {
          return prev.map((l) => {
            if (l.key !== existing.key) return l;
            const next = {
              ...l,
              quantity: l.quantity + qty,
              receivedQty: (l.receivedQty ?? l.quantity) + qty,
            };
            return withLineTax({ ...next, total: lineBillAmount(next) });
          });
        }
        const draft: Line = {
          key: newKey(),
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantity: qty,
          receivedQty: qty,
          looseQty: 0,
          tradePrice,
          total: 0,
          taxRatePercent: undefined,
          tax: 0,
          batchNo,
          expiryDate,
          // Never auto-check Update TP when cost is redacted/unknown — that would wipe master TP to 0.
          updateTradePrice: hasVisibleCost,
          freeSample: false,
          unit: product.unit,
          unitsPerPack: product.unitsPerPack,
          currentStock: product.stock,
          currentLooseQty: product.looseQty ?? 0,
        };
        draft.total = lineBillAmount(draft);
        return [...prev, withLineTax(draft)];
      });
      setSearchTerm('');
      setTimeout(() => searchRef.current?.focus(), 40);
    },
    [canViewCostPrice]
  );

  const handleAddSuggestion = useCallback(
    async (s: PurchaseSuggestion) => {
      if (!can('purchases.create')) {
        toast({ title: 'Permission denied', variant: 'destructive' });
        return;
      }
      try {
        const product = (await api.getProduct(s.productId)) as Product;
        if (!product?.id) {
          toast({ title: 'Item not found', variant: 'destructive' });
          return;
        }
        setCreateOpen(true);
        mergeProducts([product]);
        addProductLine(product, s.suggestQty);
        toast({
          title: 'Added to purchase',
          description: `${product.name} · qty ${s.suggestQty}`,
        });
      } catch (err) {
        toast({
          title: 'Could not add item',
          description: getErrorMessage(err),
          variant: 'destructive',
        });
      }
    },
    [can, toast, mergeProducts, addProductLine]
  );

  const resolveAndAdd = async () => {
    const term = searchTerm.trim();
    const termLower = term.toLowerCase();
    if (!term) return;

    const exactFromMatches =
      productMatches.find((p) => (p.barcode || '').toLowerCase() === termLower) ||
      productMatches.find((p) => (p.barcodeAlt || '').toLowerCase() === termLower) ||
      productMatches.find((p) => p.sku.toLowerCase() === termLower);
    if (exactFromMatches) {
      addProductLine(exactFromMatches, 1);
      return;
    }
    if (productMatches.length === 1) {
      addProductLine(productMatches[0], 1);
      return;
    }

    try {
      const page = await api.getProductsPage({ q: term, limit: 8 });
      const hits = page.items as Product[];
      mergeProducts(hits);
      const exact =
        hits.find((p) => (p.barcode || '').toLowerCase() === termLower) ||
        hits.find((p) => (p.barcodeAlt || '').toLowerCase() === termLower) ||
        hits.find((p) => p.sku.toLowerCase() === termLower);
      if (exact) {
        addProductLine(exact, 1);
        return;
      }
      if (hits.length === 1) {
        addProductLine(hits[0], 1);
        return;
      }
    } catch {
      /* fall through to not found */
    }

    toast({ title: 'Item not found', variant: 'destructive' });
  };

  const updateLine = (key: string, patch: Partial<Line>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.quantity != null && patch.receivedQty === undefined) {
          const prevRecv = l.receivedQty ?? l.quantity;
          if (prevRecv === l.quantity) next.receivedQty = patch.quantity;
        }
        // Simple stock-in (not against PO): ordered tracks received.
        if (!receivingPoId && patch.receivedQty != null) {
          next.quantity = Math.max(0, Number(patch.receivedQty) || 0) || 1;
        }
        if (patch.freeSample === true) {
          next.tradePrice = 0;
          next.updateTradePrice = false;
        }
        if (patch.looseQty != null) {
          const pack = Number(next.unitsPerPack) || 0;
          let loose = Math.max(0, Number(patch.looseQty) || 0);
          if (pack > 1) loose = Math.min(loose, pack - 1);
          else loose = 0;
          next.looseQty = loose;
        }
        next.total = lineBillAmount(next);
        // Qty/trade change → recompute from rate; explicit tax patch keeps amount.
        if (patch.tax != null && patch.taxRatePercent === undefined) {
          return withLineTax({ ...next, taxRatePercent: undefined }, { keepExplicitTax: true });
        }
        return withLineTax(next);
      })
    );
  };

  const removeLine = (key: string) => {
    setLines((prev) => prev.filter((l) => l.key !== key));
  };

  const resetCreateForm = () => {
    setSupplierId('');
    setLines([]);
    setDiscount('0');
    setPaidAmount('');
    setPayMethod('cash');
    setDueDate('');
    setNotes('');
    setSupplierInvoiceNo('');
    setSearchTerm('');
    setProductMatches([]);
    setReceivingPoId(null);
  };

  const openNewPurchase = () => {
    resetCreateForm();
    setCreateOpen(true);
  };

  const receiveFromPo = useCallback(
    async (po: PurchaseOrder) => {
      if (!can('purchases.create')) {
        toast({ title: 'Permission denied', variant: 'destructive' });
        return;
      }
      try {
        const rem = (await api.getPurchaseOrderRemaining(po.id)) as {
          id: string;
          supplierId: string;
          supplierName: string;
          items: PurchaseItem[];
        };
        if (!rem.items?.length) {
          toast({ title: 'Nothing left to receive', variant: 'destructive' });
          return;
        }
        setPoMode(false);
        clearReturnQuery();
        resetCreateForm();
        setReceivingPoId(rem.id);
        setSupplierId(rem.supplierId || '');
        const nextLines: Line[] = [];
        for (const it of rem.items) {
          let product: Product | null = null;
          try {
            product = (await api.getProduct(it.productId)) as Product;
            if (product) mergeProducts([product]);
          } catch {
            product = null;
          }
          const qty = Math.max(1, Number(it.quantity) || 1);
          const tradePrice = Number(it.tradePrice) || 0;
          const draft: Line = {
            key: newKey(),
            productId: it.productId,
            productName: it.productName,
            sku: it.sku,
            quantity: qty,
            receivedQty: qty,
            looseQty: 0,
            tradePrice,
            total: 0,
            taxRatePercent: it.taxRatePercent,
            tax: 0,
            taxInclusive: Boolean(it.taxInclusive),
            batchNo: product?.batchNo || '',
            expiryDate: product?.expiryDate || null,
            updateTradePrice: false,
            unit: product?.unit,
            unitsPerPack: it.unitsPerPack || product?.unitsPerPack,
            currentStock: product?.stock ?? 0,
            currentLooseQty: product?.looseQty ?? 0,
          };
          draft.total = lineBillAmount(draft);
          nextLines.push(withLineTax(draft));
        }
        setLines(nextLines);
        setCreateOpen(true);
        toast({
          title: `Receiving ${po.poNumber}`,
          description: `${nextLines.length} line(s) · edit qty/batch then save`,
        });
      } catch (err) {
        toast({
          title: 'Could not load PO remaining',
          description: getErrorMessage(err),
          variant: 'destructive',
        });
      }
    },
    [can, toast, mergeProducts, clearReturnQuery]
  );

  const handleNew = () => {
    resetCreateForm();
  };

  const handleSave = async () => {
    if (!can('purchases.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    if (savingRef.current) return;
    if (lines.length === 0) {
      toast({ title: 'Add at least one item', variant: 'destructive' });
      return;
    }
    if (!supplierId) {
      toast({
        title: 'Select a supplier',
        description: 'Pick a supplier from the list before saving.',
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
        description: 'Purchase will still save — reopen day close if this date should stay open.',
      });
    }
    if (showBatchExpiry) {
      const missing = lines.find(
        (line) =>
          ((line.receivedQty ?? line.quantity) > 0 || (Number(line.looseQty) || 0) > 0) &&
          !(line.expiryDate || '').trim()
      );
      if (missing) {
        toast({
          title: 'Expiry date required',
          description: `${missing.productName} needs an expiry date on each purchase line.`,
          variant: 'destructive',
        });
        return;
      }
    }
    const overReceived = lines.find((line) => {
      const ordered = Number(line.quantity) || 0;
      const received = Number(line.receivedQty ?? line.quantity) || 0;
      return received > ordered;
    });
    if (overReceived) {
      toast({
        title: 'Received exceeds ordered',
        description: `${overReceived.productName}: received cannot be more than ordered qty.`,
        variant: 'destructive',
      });
      return;
    }

    const badLoose = lines.find((line) => {
      const pack = Number(line.unitsPerPack) || 0;
      const loose = Number(line.looseQty) || 0;
      return pack > 1 && loose >= pack;
    });
    if (badLoose) {
      toast({
        title: 'Loose qty too high',
        description: `${badLoose.productName}: loose pieces must be less than pack size (${badLoose.unitsPerPack}).`,
        variant: 'destructive',
      });
      return;
    }

    const badTp = lines.find(
      (line) =>
        !!line.updateTradePrice &&
        canViewCostPrice &&
        !(Number.isFinite(Number(line.tradePrice)) && Number(line.tradePrice) > 0)
    );
    if (badTp) {
      toast({
        title: 'Trade price required',
        description: `${badTp.productName}: enter a valid TP when Update TP is on.`,
        variant: 'destructive',
      });
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const items: PurchaseItem[] = lines.map(
        ({
          productId,
          productName,
          sku,
          quantity,
          receivedQty,
          looseQty,
          tradePrice,
          total: lineTotal,
          taxRatePercent: lineTaxRate,
          tax: lineTax,
          taxInclusive: lineTaxInclusive,
          batchNo,
          expiryDate,
          updateTradePrice,
          freeSample,
        }) => ({
          productId,
          productName,
          sku,
          quantity,
          receivedQty: receivedQty ?? quantity,
          looseQty: Math.max(0, Number(looseQty) || 0) || undefined,
          tradePrice: freeSample ? 0 : tradePrice,
          total: freeSample ? 0 : lineTotal,
          taxRatePercent: Number(lineTaxRate) > 0 ? Number(lineTaxRate) : undefined,
          tax: freeSample ? 0 : Number(lineTax) || 0,
          taxInclusive: Boolean(lineTaxInclusive) && Number(lineTaxRate) > 0 ? true : undefined,
          batchNo: batchNo || undefined,
          expiryDate: expiryDate || null,
          freeSample: !!freeSample || undefined,
          updateTradePrice:
            !freeSample &&
            !!updateTradePrice &&
            canViewCostPrice &&
            Number.isFinite(Number(tradePrice)) &&
            Number(tradePrice) > 0,
        })
      );

      const paid =
        paidAmount.trim() === ''
          ? 0
          : Math.max(0, Math.min(total, parseFloat(paidAmount) || 0));

      const result = await addPurchase({
        supplierId,
        supplierName,
        items,
        subtotal,
        discount: discountNum,
        tax: taxAmount,
        total,
        paidAmount: paid,
        payMethod: paid > 0.001 ? payMethod : undefined,
        dueDate: dueDate.trim() || undefined,
        notes: notes.trim() || undefined,
        supplierInvoiceNo: supplierInvoiceNo.trim() || undefined,
        purchaseOrderId: receivingPoId || undefined,
      });

      setCreateOpen(false);
      window.setTimeout(() => {
        if (!createOpenRef.current) resetCreateForm();
      }, 220);
      void loadHistory();
      toast({
        title: `Saved ${result.purchaseNumber}`,
        description: receivingPoId
          ? `Stock updated from PO · ${formatAmount(total)}`
          : `Stock updated · ${formatAmount(total)}`,
      });
    } catch (error: unknown) {
      toast({
        title: 'Purchase failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const openEditPurchase = (p: Purchase) => {
    if (!can('purchases.edit')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    askEditPurchase(p);
    setEditNotes(p.notes || '');
    setEditDueDate(p.dueDate || '');
    setEditPaid(String(p.paidAmount ?? 0));
    setEditPayMethod((p.payMethod as 'cash' | 'card' | 'bank') || 'cash');
    setEditDiscount(String(p.discount ?? 0));
  };

  const handleSaveEditPurchase = async () => {
    if (!editTarget || !can('purchases.edit')) return;
    setEditSaving(true);
    try {
      const updated = (await api.updatePurchase(editTarget.id, {
        notes: editNotes.trim() || null,
        dueDate: editDueDate.trim() || null,
        paidAmount: Math.max(0, parseFloat(editPaid) || 0),
        payMethod: editPayMethod,
        discount: Math.max(0, parseFloat(editDiscount) || 0),
      })) as Purchase;
      toast({ title: `Updated ${updated.purchaseNumber}` });
      closeEditPurchase();
      if (selectedId === updated.id) {
        setSelectedDetail(updated);
      }
      void loadHistory();
    } catch (error: unknown) {
      toast({
        title: 'Update failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('purchases.delete')) return;
    try {
      await deletePurchase(deleteTarget.id);
      toast({ title: 'Purchase deleted · stock reversed' });
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
        setSelectedDetail(null);
      }
      void loadHistory();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      closeDeleteDialog();
    }
  };

  const handlePrintPurchase = async (p: Purchase) => {
    const status = (p.status || 'paid').toLowerCase();
    const paid = p.paidAmount ?? 0;
    const balance = p.balanceDue ?? Math.max(0, p.total - paid);
    const title = `Purchase ${p.purchaseNumber}`;
    setPreviewTitle(title);
    setPreviewOpen(true);
    setPreviewHtml('');
    setPreviewLoading(true);
    try {
      const html = await renderJsreportHtml(
        simpleA4ToJsreport({
        title: 'Purchase Bill',
        ...reportShopChrome(printSettings, shopType, logoUrl),
        subtitle: `${p.purchaseNumber} · ${p.supplierName} · ${formatDate(p.createdAt, 'short')} · ${status}`,
        kpis: [
          { label: 'Total', value: formatAmount(p.total) },
          { label: 'Paid', value: formatAmount(paid) },
          { label: 'Balance', value: formatAmount(balance) },
        ],
        fileStem: 'Purchase-Bill',
        fileId: p.purchaseNumber,
        timezone,
        columns: [
          { key: 'item', label: 'Item' },
          { key: 'sku', label: 'SKU' },
          { key: 'qty', label: 'Received', align: 'center' },
          { key: 'batch', label: 'Batch' },
          ...(showBatchExpiry ? [{ key: 'expiry', label: 'Expiry' }] : []),
          { key: 'trade', label: 'Trade', align: 'right' },
          { key: 'tax', label: 'Tax', align: 'right' },
          { key: 'amt', label: 'Amount', align: 'right' },
        ],
        rows: p.items.map((item) => ({
          item: item.productName,
          sku: item.sku || '—',
          qty: purchaseLineQtyLabel(item),
          batch: item.batchNo?.trim() || '—',
          expiry: item.expiryDate ? formatDate(item.expiryDate, 'short') : '—',
          trade: formatAmount(item.tradePrice),
          tax: purchaseLineTaxLabel(item, formatAmount) || '—',
          amt: formatAmount(item.total),
        })),
        footerNote: [
          `Subtotal ${formatAmount(p.subtotal)}`,
          p.discount
            ? `${discountLabel(
                discountMode,
                discountPercentOfSubtotal(p.discount, p.subtotal)
              )} ${formatAmount(p.discount)}`
            : '',
          (Number(p.tax) || 0) > 0 ? `Tax ${formatAmount(Number(p.tax) || 0)}` : '',
          paid > 0.001 && p.payMethod ? `Paid via ${paymentMethodLabel(p.payMethod)}` : '',
          p.dueDate ? `Due ${formatDate(p.dueDate, 'short')}` : '',
          p.notes || '',
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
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
  };

  useEffect(() => {
    if (returnMode || !createOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (e.key === 'F8') {
        e.preventDefault();
        handleNew();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    returnMode,
    createOpen,
    deleteTarget,
    lines,
    saving,
    supplierId,
    discount,
    paidAmount,
    payMethod,
    dueDate,
    notes,
    dayClosed,
    showBatchExpiry,
  ]);

  if (poMode && showStockIn) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar
          title="Purchase Orders"
          icon={ClipboardList}
          subtitle="Order from supplier · Receive into stock when goods arrive"
          actions={
            <>
              {can('purchaseOrders.create') && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 font-bold"
                  onClick={() => setPoCreateOpen(true)}
                >
                  <ClipboardList className="h-3.5 w-3.5 mr-1" />
                  New PO
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={backToPurchasesFromPo}
              >
                <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                Back to Purchases
              </Button>
            </>
          }
        />
        <PurchaseOrdersPanel
          createOpen={poCreateOpen}
          onCreateOpenChange={setPoCreateOpen}
          seedSuggestions={poSeedSuggestions}
          onSeedConsumed={() => setPoSeedSuggestions(undefined)}
          onReceive={(po) => void receiveFromPo(po)}
        />
      </PageShell>
    );
  }

  if (returnMode && showReturns) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar
          title="Returns History"
          icon={RotateCcw}
          subtitle="Past purchase returns · New Return opens a dialog"
          actions={
            <>
              {can('purchaseReturns.create') && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8"
                  onClick={() => {
                    setCreateReturnPurchase(returnPurchase);
                    setCreateReturnOpen(true);
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1" />
                  New Return
                </Button>
              )}
              {showStockIn && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8"
                  onClick={backToPurchases}
                >
                  <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                  Back to Purchases
                </Button>
              )}
            </>
          }
        />
        <PurchaseReturnsPanel
          initialPurchase={returnPurchase ?? createReturnPurchase}
          focusHistory={returnFocusHistory}
          createOpen={createReturnOpen}
          onCreateOpenChange={(open) => {
            setCreateReturnOpen(open);
            if (!open) {
              window.setTimeout(() => setCreateReturnPurchase(null), 220);
            }
          }}
          onClearInitial={() => {
            setCreateReturnPurchase(null);
          }}
          onOpenPurchase={(id) => {
            backToPurchases();
            setSelectedId(id);
            void loadHistory();
          }}
          onSaved={() => {
            void loadHistory();
          }}
        />
      </PageShell>
    );
  }

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      {dayClosed && (
        <div className="shrink-0 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          {isAdmin
            ? 'Today is day-closed — new purchases still save; reopen Day Close if this date should stay open.'
            : 'Today is day-closed — saving is blocked. Ask an admin to reopen Day Close.'}
        </div>
      )}
      <PageTitleBar
        title="Purchases"
        icon={PackagePlus}
        subtitle="Purchase register · New Purchase opens a dialog"
        actions={
          <>
            {can('purchases.create') && (
              <Button type="button" size="sm" className="h-8 font-bold" onClick={openNewPurchase}>
                <PackagePlus className="h-3.5 w-3.5 mr-1" />
                New Purchase
              </Button>
            )}
            {(can('purchaseOrders.create') || can('purchases.create')) && (
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={startOrders}>
                <ClipboardList className="h-3.5 w-3.5 mr-1" />
                Purchase Orders
              </Button>
            )}
            {showReturns && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={startReturnsHistory}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1" />
                Returns history
              </Button>
            )}
          </>
        }
      />

      <div className="shrink-0 rounded-md border bg-card p-2.5">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
          <div className="relative col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search bill # / supplier…"
              className="h-9 pl-8"
            />
          </div>
          <Select value={historyPeriod} onValueChange={(v) => setHistoryPeriod(v as DateRange)}>
            <SelectTrigger className="h-9 w-full" aria-label="Period">
              <SelectValue placeholder="Period" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Today</SelectItem>
              <SelectItem value="yesterday">Yesterday</SelectItem>
              <SelectItem value="week">Last 7 Days</SelectItem>
              <SelectItem value="month">This Month</SelectItem>
              <SelectItem value="custom">Custom Range</SelectItem>
            </SelectContent>
          </Select>
          <Select value={historyStatus} onValueChange={setHistoryStatus}>
            <SelectTrigger className="h-9 w-full" aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All status</SelectItem>
              <SelectItem value="unpaid">Unpaid</SelectItem>
              <SelectItem value="partial">Partial</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
            </SelectContent>
          </Select>
          {historyPeriod === 'custom' && (
            <>
              <Input
                type="date"
                value={historyCustomStart}
                onChange={(e) => setHistoryCustomStart(e.target.value)}
                className="h-9"
                aria-label="From"
              />
              <Input
                type="date"
                value={historyCustomEnd}
                onChange={(e) => setHistoryCustomEnd(e.target.value)}
                className="h-9"
                aria-label="To"
              />
            </>
          )}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.15fr)]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Purchase Register
            </span>
            <span className="text-xs text-muted-foreground">
              {historyLoading ? '…' : historyTotal}
            </span>
          </div>
          <div className="min-h-0 flex flex-1 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">Bill #</TableHead>
                    <TableHead className="h-8 text-xs">Supplier</TableHead>
                    <TableHead className="h-8 text-right text-xs">Total</TableHead>
                    <TableHead className="h-8 text-xs">Status</TableHead>
                    <TableHead className="h-8 text-right text-xs hidden md:table-cell">Balance</TableHead>
                    <TableHead className="h-8 text-xs hidden lg:table-cell">Due</TableHead>
                    <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                    <TableHead className="h-8 w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyItems.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="h-20 text-center text-sm text-muted-foreground">
                        {historyLoading ? 'Loading…' : 'No purchases yet.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    historyItems.map((p) => {
                      const status = (p.status || 'paid').toLowerCase();
                      const balance = p.balanceDue ?? Math.max(0, p.total - (p.paidAmount ?? p.total));
                      return (
                        <TableRow
                          key={p.id}
                          onClick={() => setSelectedId(p.id)}
                          className={cn(
                            'cursor-pointer text-sm',
                            selectedId === p.id && 'bg-primary/10 hover:bg-primary/15'
                          )}
                        >
                          <TableCell className="py-1.5 font-mono text-xs">
                            <span className="inline-flex items-center gap-1">
                              {p.purchaseNumber}
                              {(p.returnCredit || 0) > 0.001 ? (
                                <Badge
                                  variant="secondary"
                                  className="h-5 gap-0.5 px-1.5 text-[10px] font-semibold text-orange-700 dark:text-orange-400"
                                  title={`Returns ${formatAmount(p.returnCredit || 0)}`}
                                >
                                  <RotateCcw className="h-2.5 w-2.5" />
                                </Badge>
                              ) : null}
                            </span>
                          </TableCell>
                          <TableCell className="py-1.5">{p.supplierName}</TableCell>
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatAmount(p.total)}
                          </TableCell>
                          <TableCell className="py-1.5">
                            <Badge
                              variant={
                                status === 'paid'
                                  ? 'secondary'
                                  : status === 'partial'
                                    ? 'outline'
                                    : 'destructive'
                              }
                              className="text-[10px] px-1.5 py-0 h-5 capitalize"
                            >
                              {status}
                            </Badge>
                          </TableCell>
                          <TableCell className="py-1.5 text-right tabular-nums text-xs hidden md:table-cell">
                            {formatAmount(balance)}
                          </TableCell>
                          <TableCell className="py-1.5 text-xs text-muted-foreground hidden lg:table-cell">
                            {p.dueDate ? formatDate(p.dueDate, 'short') : '—'}
                          </TableCell>
                          <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                            {formatDate(p.createdAt, 'short')}
                          </TableCell>
                          <TableCell className="py-1.5">
                            {can('purchases.delete') && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-destructive"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  askDelete(p);
                                }}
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
            </div>
            {historyTotal > HISTORY_PAGE_SIZE && (
              <div className="shrink-0 flex items-center justify-between gap-2 border-t px-2 py-1 text-xs text-muted-foreground">
                <span>
                  Page {historyPage + 1} / {historyPageCount}
                </span>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={historyPage <= 0}
                    onClick={() => setHistoryPage((p) => Math.max(0, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={historyPage + 1 >= historyPageCount}
                    onClick={() => setHistoryPage((p) => p + 1)}
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Purchase Detail
            </span>
            {selectedPurchase && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {selectedPurchase.purchaseNumber}
              </Badge>
            )}
          </div>

          {!selectedPurchase ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-muted-foreground">
              <Eye className="h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">Select a purchase</p>
              <p className="text-xs text-center">Click a row to view full bill detail.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 border-b p-3 text-sm">
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Supplier</p>
                  <p className="font-semibold truncate">{selectedPurchase.supplierName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Date</p>
                  <p className="font-medium text-xs">
                    {formatDate(selectedPurchase.createdAt, 'datetime')}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Status</p>
                  <Badge
                    variant={
                      selectedStatus === 'paid'
                        ? 'secondary'
                        : selectedStatus === 'partial'
                          ? 'outline'
                          : 'destructive'
                    }
                    className="mt-0.5 text-[10px] px-1.5 py-0 h-5 capitalize"
                  >
                    {selectedStatus}
                  </Badge>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Payment</p>
                  <p className="font-medium text-xs truncate">
                    {selectedPaid > 0.001 && selectedPurchase.payMethod
                      ? paymentMethodLabel(selectedPurchase.payMethod)
                      : selectedPaid > 0.001
                        ? 'Paid'
                        : 'Unpaid'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Due</p>
                  <p className="font-medium text-xs">
                    {selectedPurchase.dueDate
                      ? formatDate(selectedPurchase.dueDate, 'short')
                      : '—'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Items</p>
                  <p className="font-medium text-xs tabular-nums">
                    {selectedPurchase.items.length}
                  </p>
                </div>
                {selectedReturnCredit > 0.001 && (
                  <>
                    <div>
                      <p className="text-[10px] uppercase text-muted-foreground">Returns</p>
                      <p className="font-medium text-xs tabular-nums">
                        {formatAmount(selectedReturnCredit)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase text-muted-foreground">
                        Net after returns
                      </p>
                      <p className="font-medium text-xs tabular-nums">
                        {formatAmount(selectedNetAfter)}
                      </p>
                    </div>
                  </>
                )}
              </div>

              <PurchaseDetailLines
                items={selectedPurchase.items}
                subtotal={selectedPurchase.subtotal}
                discount={selectedPurchase.discount}
                tax={selectedPurchase.tax}
                total={selectedPurchase.total}
                paid={selectedPaid}
                balance={selectedBalance}
                notes={selectedPurchase.notes}
                discountLabelText={discountLabel(
                  discountMode,
                  discountPercentOfSubtotal(
                    selectedPurchase.discount,
                    selectedPurchase.subtotal
                  )
                )}
                formatAmount={formatAmount}
                formatDate={formatDate}
                showBatchExpiry={showBatchExpiry}
              />

              <div className="shrink-0 border-t bg-muted/30 p-3 space-y-1.5 text-sm">
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => handlePrintPurchase(selectedPurchase)}
                  >
                    <Eye className="h-3.5 w-3.5 mr-1" />
                    Preview
                  </Button>
                  {showReturns && selectedReturnCredit > 0.001 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => startReturnDetails(selectedPurchase)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                      View returns
                      <Badge variant="secondary" className="ml-1.5 h-5 px-1.5 text-[10px] tabular-nums">
                        {formatAmount(selectedReturnCredit)}
                      </Badge>
                    </Button>
                  )}
                  {can('purchaseReturns.create') && showReturns && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => startReturn(selectedPurchase)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                      Return
                    </Button>
                  )}
                  {can('purchases.edit') && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => openEditPurchase(selectedPurchase)}
                    >
                      <Pencil className="h-3.5 w-3.5 mr-1" />
                      Edit
                    </Button>
                  )}
                  {can('purchases.delete') && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-8"
                      onClick={() => askDelete(selectedPurchase)}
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

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            // Keep form/title until exit animation finishes.
            window.setTimeout(() => {
              if (!createOpenRef.current) resetCreateForm();
            }, 220);
          } else if (receivingPoId) {
            window.setTimeout(() => searchRef.current?.focus(), 50);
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
              <PackagePlus className="h-4 w-4" />
              {receivingPoId ? 'Receive against PO' : 'New Purchase'}
            </DialogTitle>
            <DialogDescription>
              {receivingPoId
                ? 'Qty / batch / expiry from supplier delivery · save to update stock and PO status.'
                : 'Select supplier, then scan or search items · F2 search · F8 clear · F9 save.'}
            </DialogDescription>
          </DialogHeader>
          <DialogSelectPortal className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
            {can('purchases.create') && !receivingPoId && (
              <div className="flex flex-wrap items-start gap-2 shrink-0">
                <StockInsightsPanel
                  data={stockInsights}
                  loading={stockInsightsLoading}
                  mode="purchase"
                  layout="compact"
                  onAddSuggestion={(s) => void handleAddSuggestion(s)}
                  className="min-w-0 flex-1"
                />
                {can('purchaseOrders.create') &&
                  (stockInsights?.purchaseSuggestions?.length || 0) > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 shrink-0"
                      onClick={() => {
                        setCreateOpen(false);
                        setPoSeedSuggestions(stockInsights?.purchaseSuggestions || []);
                        setPoCreateOpen(true);
                        startOrders();
                      }}
                    >
                      <ClipboardList className="h-3.5 w-3.5 mr-1" />
                      Create PO from suggestions
                    </Button>
                  )}
              </div>
            )}

            <SectionPanel
              tone="inbound"
              title="Purchase Entry"
              icon={Truck}
              className="relative z-30 overflow-visible"
              headerRight={
                lines.length > 0 ? (
                  <Badge variant="secondary" className="ml-1 normal-case font-normal">
                    {lines.length} line{lines.length === 1 ? '' : 's'}
                  </Badge>
                ) : null
              }
              bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5 overflow-visible"
            >
                <Field label="Supplier" className="col-span-2 relative z-[600]">
                  <Select
                    value={supplierId || undefined}
                    disabled={!!receivingPoId || suppliers.length === 0}
                    onValueChange={(v) => {
                      setSupplierId(v);
                      if (v && paidAmount.trim() === '') setPaidAmount('0');
                    }}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue
                        placeholder={
                          suppliers.length === 0 ? 'No suppliers yet' : 'Select supplier'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent position="popper" className="max-h-72">
                      {supplierOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {suppliers.length === 0 ? (
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      Add a supplier from the Suppliers page first.
                    </p>
                  ) : null}
                </Field>
                <Field
                  label={`Discount (${discountMode === 'percent' ? '%' : 'amount'})`}
                  className="relative"
                >
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={discount}
                    onChange={(e) => setDiscount(sanitizeDecimalTyping(e.target.value))}
                    className="no-spinner h-9"
                    placeholder="0.00"
                    disabled={!can('discount.apply')}
                  />
                  {can('discount.apply') && discountMode === 'percent' && discountNum > 0 ? (
                    <p className="pointer-events-none absolute left-0 top-full z-10 mt-0.5 whitespace-nowrap px-0.5 text-[10px] leading-none text-muted-foreground tabular-nums">
                      = {formatAmount(discountNum)}
                    </p>
                  ) : null}
                </Field>
                <Field label="Paid amount">
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(sanitizeDecimalTyping(e.target.value))}
                    placeholder="0.00 (credit / unpaid)"
                    className="no-spinner h-9"
                  />
                </Field>
                <Field label="Pay method" className="relative z-[600]">
                  <Select
                    value={payMethod}
                    onValueChange={(v) => setPayMethod((v as 'cash' | 'card' | 'bank') || 'cash')}
                    disabled={
                      (paidAmount.trim() === '' ? 0 : parseFloat(paidAmount) || 0) <= 0
                    }
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="card">Card</SelectItem>
                      <SelectItem value="bank">Bank</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Due date">
                  <Input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="h-9"
                  />
                </Field>
                <Field label="Item search" className="col-span-2 md:col-span-2 relative z-50">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      ref={searchRef}
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          resolveAndAdd();
                        }
                      }}
                      placeholder="Scan barcode or type code / name, then Enter"
                      className="h-9 pl-9"
                      disabled={!can('purchases.create')}
                    />
                    {matchesLoading && (
                      <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
                    )}
                  </div>
                  {searchTerm.trim() && productMatches.length > 0 && (
                    <div className="absolute z-50 left-0 right-0 top-full mt-1 rounded-md border bg-popover shadow-md max-h-56 overflow-auto">
                      {productMatches.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex justify-between gap-2 border-b last:border-0"
                          onClick={() => addProductLine(p, 1)}
                        >
                          <span>
                            <span className="font-medium">{p.name}</span>
                            <span className="text-muted-foreground text-xs ml-2">
                              {p.sku}
                              {p.barcode ? ` · ${p.barcode}` : ''}
                            </span>
                          </span>
                          <span className="text-xs tabular-nums text-muted-foreground shrink-0">
                            Stock {formatProductStockLabel(p)} · TP {formatAmount(p.costPrice)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </Field>
                <Field label="Supplier invoice #">
                  <Input
                    value={supplierInvoiceNo}
                    onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                    className="h-9 font-mono"
                    placeholder="Distributor bill #"
                  />
                </Field>
                <Field label="Remarks" className="col-span-2 md:col-span-3">
                  <Input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="h-9"
                    placeholder="Optional notes"
                  />
                </Field>
            </SectionPanel>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
              <div className="shrink-0 border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex justify-between">
                <span>Purchase Items</span>
                <span className="normal-case font-semibold tabular-nums">
                  Subtotal {formatAmount(subtotal)}
                  {discountNum > 0
                    ? ` · ${discountLabel(
                        discountMode,
                        discountMode === 'percent'
                          ? discountInput
                          : discountPercentOfSubtotal(discountNum, subtotal)
                      )} −${formatAmount(discountNum)}`
                    : ''}
                  {taxAmount > 0 ? ` · Tax ${formatAmount(taxAmount)}` : ''}{' '}
                  · Total {formatAmount(total)}
                </span>
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 text-xs w-8">#</TableHead>
                      <TableHead className="h-8 text-xs">Item</TableHead>
                      {showOrderedCol && (
                        <TableHead className="h-8 text-xs text-center w-28" title="Ordered packs (or units if no pack size)">
                          Ordered
                        </TableHead>
                      )}
                      <TableHead
                        className="h-8 text-xs text-center w-24"
                        title={showOrderedCol ? 'Received packs (or units if no pack size)' : 'Qty packs (or units if no pack size)'}
                      >
                        {showOrderedCol ? 'Received' : 'Qty'}
                      </TableHead>
                      {showLooseCol && <LooseTableHead className="w-20" />}
                      <TableHead className="h-8 text-xs text-right w-28">Trade</TableHead>
                      <TableHead className="h-8 text-xs text-right w-32" title="GST % from supplier invoice. Check Inc if TP already includes tax.">
                        Tax%
                      </TableHead>
                      {showBatchExpiry && (
                        <>
                          <TableHead className="h-8 text-xs w-28">Batch</TableHead>
                          <TableHead className="h-8 text-xs w-32">Expiry</TableHead>
                        </>
                      )}
                      <TableHead className="h-8 text-xs text-center w-14" title="Free of cost / bonus stock">
                        FOC
                      </TableHead>
                      <TableHead className="h-8 text-xs text-center hidden sm:table-cell w-16">TP↑</TableHead>
                      <TableHead className="h-8 text-xs text-right w-28">Amount</TableHead>
                      <TableHead className="h-8 text-xs w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lines.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={purchaseItemColSpan} className="h-24 text-center text-sm text-muted-foreground">
                          Scan or search items above to stock in.
                        </TableCell>
                      </TableRow>
                    ) : (
                      lines.map((line, idx) => (
                        <TableRow key={line.key} className="text-sm">
                          <TableCell className="py-1.5 text-muted-foreground">{idx + 1}</TableCell>
                          <TableCell className="py-1.5">
                            <div className="font-medium leading-tight">{line.productName}</div>
                            <div className="text-[10px] text-muted-foreground">
                              {line.sku}
                              {line.unit ? ` · ${line.unit}` : ''}
                              {(Number(line.unitsPerPack) || 0) > 1
                                ? ` · ${line.unitsPerPack}/pack`
                                : ''}{' '}
                              · On hand{' '}
                              {formatProductStockLabel({
                                stock: line.currentStock,
                                looseQty: line.currentLooseQty,
                                unit: line.unit,
                                unitsPerPack: line.unitsPerPack,
                                packSize: undefined,
                              })}
                            </div>
                          </TableCell>
                          {showOrderedCol && (
                            <TableCell className="py-1.5">
                              <Input
                                type="text"
                                inputMode="numeric"
                                value={line.quantity}
                                onChange={(e) =>
                                  updateLine(line.key, {
                                    quantity: Math.max(1, parseInt(e.target.value, 10) || 1),
                                  })
                                }
                                onKeyDown={(e) => {
                                  const next = applyQtyAdjustKey(e, line.quantity, { min: 1, step: 1 });
                                  if (next != null) updateLine(line.key, { quantity: next });
                                }}
                                className="no-spinner h-7 w-14 text-center px-1 tabular-nums"
                                title="Ordered — +/− to step"
                              />
                            </TableCell>
                          )}
                          <TableCell className="py-1.5">
                            <Input
                              type="text"
                              inputMode="numeric"
                              value={line.receivedQty ?? line.quantity}
                              onChange={(e) =>
                                updateLine(line.key, {
                                  receivedQty: Math.max(0, parseInt(e.target.value, 10) || 0),
                                })
                              }
                              onKeyDown={(e) => {
                                const cur = line.receivedQty ?? line.quantity;
                                const next = applyQtyAdjustKey(e, cur, { min: 0, step: 1 });
                                if (next != null) updateLine(line.key, { receivedQty: next });
                              }}
                              className="no-spinner h-7 w-16 text-center px-1 mx-auto"
                              title="Received packs — +/− to step"
                            />
                          </TableCell>
                          {showLooseCol && (
                            <TableCell className="py-1.5">
                              {(Number(line.unitsPerPack) || 0) > 1 ? (
                                <Input
                                  type="text"
                                  inputMode="numeric"
                                  value={line.looseQty ?? 0}
                                  onChange={(e) =>
                                    updateLine(line.key, {
                                      looseQty: Math.max(0, parseInt(e.target.value, 10) || 0),
                                    })
                                  }
                                  onKeyDown={(e) => {
                                    const next = applyQtyAdjustKey(e, line.looseQty ?? 0, {
                                      min: 0,
                                      step: 1,
                                    });
                                    if (next != null) updateLine(line.key, { looseQty: next });
                                  }}
                                  className="no-spinner h-7 w-14 text-center px-1 mx-auto"
                                  title={looseQtyInputTitle('receive')}
                                />
                              ) : (
                                <span className="block text-center text-muted-foreground">—</span>
                              )}
                            </TableCell>
                          )}
                          <TableCell className="py-1.5">
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={
                                lineDecDraft[`tp:${line.key}`] != null
                                  ? lineDecDraft[`tp:${line.key}`]
                                  : line.tradePrice
                                    ? roundDecimal(line.tradePrice).toFixed(2)
                                    : ''
                              }
                              onFocus={(e) => {
                                setLineDecDraft((prev) => ({
                                  ...prev,
                                  [`tp:${line.key}`]: line.tradePrice
                                    ? roundDecimal(line.tradePrice).toFixed(2)
                                    : '',
                                }));
                                e.target.select();
                              }}
                              onBlur={() =>
                                setLineDecDraft((prev) => {
                                  const next = { ...prev };
                                  delete next[`tp:${line.key}`];
                                  return next;
                                })
                              }
                              onChange={(e) => {
                                const raw = sanitizeDecimalTyping(e.target.value);
                                setLineDecDraft((prev) => ({
                                  ...prev,
                                  [`tp:${line.key}`]: raw,
                                }));
                                const n = parseDecimalTyping(raw);
                                if (n != null) {
                                  updateLine(line.key, { tradePrice: Math.max(0, n) });
                                } else if (raw === '') {
                                  updateLine(line.key, { tradePrice: 0 });
                                }
                              }}
                              className="no-spinner h-7 text-right"
                              placeholder="0.00"
                              disabled={!!line.freeSample}
                              title={line.freeSample ? 'FOC line — trade is 0' : undefined}
                            />
                          </TableCell>
                          <TableCell className="py-1.5">
                            <div className="flex items-center justify-end gap-1">
                              <Input
                                type="text"
                                inputMode="decimal"
                                value={
                                  lineDecDraft[`tax:${line.key}`] != null
                                    ? lineDecDraft[`tax:${line.key}`]
                                    : line.taxRatePercent != null && Number(line.taxRatePercent) > 0
                                      ? roundDecimal(Number(line.taxRatePercent)).toFixed(2)
                                      : ''
                                }
                                onFocus={(e) => {
                                  setLineDecDraft((prev) => ({
                                    ...prev,
                                    [`tax:${line.key}`]:
                                      line.taxRatePercent != null && Number(line.taxRatePercent) > 0
                                        ? roundDecimal(Number(line.taxRatePercent)).toFixed(2)
                                        : '',
                                  }));
                                  e.target.select();
                                }}
                                onBlur={() =>
                                  setLineDecDraft((prev) => {
                                    const next = { ...prev };
                                    delete next[`tax:${line.key}`];
                                    return next;
                                  })
                                }
                                onChange={(e) => {
                                  const raw = sanitizeDecimalTyping(e.target.value);
                                  setLineDecDraft((prev) => ({
                                    ...prev,
                                    [`tax:${line.key}`]: raw,
                                  }));
                                  if (raw.trim() === '') {
                                    updateLine(line.key, { taxRatePercent: undefined, tax: 0 });
                                    return;
                                  }
                                  const n = parseDecimalTyping(raw);
                                  if (n != null) {
                                    updateLine(line.key, {
                                      taxRatePercent: Math.max(0, Math.min(100, n)),
                                    });
                                  }
                                }}
                                className="no-spinner h-7 w-14 text-right px-1"
                                placeholder="%"
                                title={
                                  (Number(line.tax) || 0) > 0
                                    ? `Tax ${formatAmount(Number(line.tax) || 0)}`
                                    : 'GST % — check Inc if TP already includes tax'
                                }
                              />
                              <label
                                className="flex h-7 shrink-0 items-center gap-1 text-[10px] text-muted-foreground whitespace-nowrap"
                                title="Inclusive — trade price already includes this tax"
                              >
                                <Checkbox
                                  checked={!!line.taxInclusive}
                                  disabled={!(Number(line.taxRatePercent) > 0)}
                                  onCheckedChange={(v) =>
                                    updateLine(line.key, { taxInclusive: !!v })
                                  }
                                  className="h-3.5 w-3.5"
                                />
                                Inc
                              </label>
                            </div>
                          </TableCell>
                          {showBatchExpiry && (
                            <>
                              <TableCell className="py-1.5">
                                <Input
                                  value={line.batchNo || ''}
                                  onChange={(e) => updateLine(line.key, { batchNo: e.target.value })}
                                  className="h-7"
                                  placeholder="—"
                                />
                              </TableCell>
                              <TableCell className="py-1.5">
                                <Input
                                  type="date"
                                  value={line.expiryDate || ''}
                                  onChange={(e) => updateLine(line.key, { expiryDate: e.target.value })}
                                  className="h-7"
                                />
                              </TableCell>
                            </>
                          )}
                          <TableCell className="py-1.5 text-center">
                            <Checkbox
                              checked={!!line.freeSample}
                              onCheckedChange={(v) => updateLine(line.key, { freeSample: !!v })}
                              title="Free of cost / bonus — stock in, no purchase amount"
                            />
                          </TableCell>
                          <TableCell className="py-1.5 text-center hidden sm:table-cell">
                            <Checkbox
                              checked={
                                !!line.updateTradePrice &&
                                canViewCostPrice &&
                                Number.isFinite(Number(line.tradePrice)) &&
                                Number(line.tradePrice) > 0
                              }
                              disabled={
                                !!line.freeSample ||
                                !canViewCostPrice ||
                                !(Number.isFinite(Number(line.tradePrice)) && Number(line.tradePrice) > 0)
                              }
                              onCheckedChange={(v) => updateLine(line.key, { updateTradePrice: !!v })}
                              title={
                                !canViewCostPrice
                                  ? 'Trade price update requires cost visibility'
                                  : !(Number(line.tradePrice) > 0)
                                    ? 'Enter a trade price greater than 0'
                                    : 'Update item master trade price'
                              }
                            />
                          </TableCell>
                          <TableCell
                            className="py-1.5 text-right font-semibold tabular-nums"
                            title={
                              line.taxInclusive
                                ? `Entered ${formatAmount(lineBillAmount(line))} incl. tax`
                                : undefined
                            }
                          >
                            {formatAmount(line.total)}
                          </TableCell>
                          <TableCell className="py-1.5">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-destructive"
                              onClick={() => removeLine(line.key)}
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


          </DialogSelectPortal>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={handleNew}>
              <Eraser className="h-3.5 w-3.5 mr-1" />
              Clear
            </Button>
            {can('purchases.create') && (
              <Button
                type="button"
                size="sm"
                className="h-8 font-bold"
                disabled={saving || !supplierId || lines.length === 0 || (dayClosed && !isAdmin)}
                onClick={() => void handleSave()}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                Save Purchase (F9)
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <PurchaseReturnDialog
        open={createReturnOpen && !returnMode}
        onOpenChange={(open) => {
          setCreateReturnOpen(open);
          if (!open) {
            window.setTimeout(() => setCreateReturnPurchase(null), 220);
          }
        }}
        initialPurchase={createReturnPurchase}
        onSaved={() => void loadHistory()}
      />

      <Dialog open={editOpen} onOpenChange={onEditPurchaseOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {editTarget?.purchaseNumber}</DialogTitle>
            <DialogDescription>
              Update payment, due date, discount, or notes. Line items and stock cannot be changed here.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="grid gap-1">
              <Label className="text-xs font-semibold">Paid amount</Label>
              <Input
                type="text"
                inputMode="decimal"
                value={editPaid}
                onChange={(e) => setEditPaid(e.target.value)}
                className="h-9"
              />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs font-semibold">Pay method</Label>
              <Select value={editPayMethod} onValueChange={(v) => setEditPayMethod(v as typeof editPayMethod)}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="card">Card</SelectItem>
                  <SelectItem value="bank">Bank</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label className="text-xs font-semibold">Due date</Label>
              <Input
                type="date"
                value={editDueDate}
                onChange={(e) => setEditDueDate(e.target.value)}
                className="h-9"
              />
            </div>
            {can('discount.apply') && (
              <div className="grid gap-1">
                <Label className="text-xs font-semibold">Discount</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={editDiscount}
                  onChange={(e) => setEditDiscount(e.target.value)}
                  className="h-9"
                />
              </div>
            )}
            <div className="grid gap-1">
              <Label className="text-xs font-semibold">Notes</Label>
              <Input value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="h-9" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => closeEditPurchase()}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={editSaving} onClick={() => void handleSaveEditPurchase()}>
              {editSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={onDeleteOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete purchase?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-sm text-muted-foreground space-y-2">
                <p>
                  Delete <strong>{deleteTarget?.purchaseNumber}</strong> and reverse stock?
                  Trade prices will not be reverted.
                </p>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  <li>Blocked if this bill has purchase returns.</li>
                  <li>Blocked if supplier payments are allocated to this bill.</li>
                  <li>Fails if stock was already sold (cannot reverse batches / tablets).</li>
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDelete()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete & reverse stock
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={previewTitle}
        html={previewLoading ? '' : previewHtml}
      />
    </PageShell>
  );
}
