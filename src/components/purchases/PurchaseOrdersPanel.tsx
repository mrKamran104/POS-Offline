import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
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
import { DialogSelectPortal } from '@/components/AppSelect';
import { dialogSelectOutsideGuard } from '@/lib/dialogSelectGuard';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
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
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Search,
  Save,
  Trash2,
  Loader2,
  ClipboardList,
  PackageCheck,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  Pencil,
  TrendingUp,
} from 'lucide-react';
import { SectionPanel } from '@/components/SectionPanel';
import { ListEmptyRow, ListLoadingOverlay } from '@/components/list';
import { formatProductStockLabel } from '@/lib/looseStock';
import { useToast } from '@/hooks/use-toast';
import { useShopLocale } from '@/hooks/useShopLocale';
import type { Product, PurchaseOrder, PurchaseOrderItem } from '@/types/pos';
import type { PurchaseSuggestion } from '@/lib/stockInsights';
import { getErrorMessage } from '@/lib/errors';
import { applyQtyAdjustKey } from '@/lib/qtyKeyboard';
import { sanitizeDecimalTyping, parseDecimalTyping, roundDecimal } from '@/lib/decimalTyping';
import { cn } from '@/lib/utils';
import { PurchaseOrderProjectionDialog } from '@/components/purchases/PurchaseOrderProjectionDialog';

const PAGE_SIZE = 100;

type Line = PurchaseOrderItem & { key: string };

function newKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function statusBadge(status: string) {
  const s = (status || 'open').toLowerCase();
  if (s === 'closed') return 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30';
  if (s === 'partial') return 'bg-amber-500/15 text-amber-800 border-amber-500/30';
  if (s === 'cancelled') return 'bg-muted text-muted-foreground border-border';
  return 'bg-sky-500/15 text-sky-800 border-sky-500/30';
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <Label className="text-xs font-semibold text-foreground/80">{label}</Label>
      {children}
    </div>
  );
}

type Props = {
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
  /** Prefill create dialog from stock insights */
  seedSuggestions?: PurchaseSuggestion[];
  onSeedConsumed?: () => void;
  onReceive: (po: PurchaseOrder) => void;
};

export function PurchaseOrdersPanel({
  createOpen,
  onCreateOpenChange,
  seedSuggestions,
  onSeedConsumed,
  onReceive,
}: Props) {
  useEnsurePOSData('suppliers');
  const { suppliers, mergeProducts } = usePOS();
  const { can, canViewCostPrice } = usePermissions();
  const { formatAmount, formatDate } = useShopLocale();
  const { toast } = useToast();

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('open');
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const {
    target: deleteTarget,
    open: deleteOpen,
    ask: askDelete,
    close: closeDeleteDialog,
    onOpenChange: onDeleteOpenChange,
  } = useConfirmTarget<PurchaseOrder>();
  const {
    target: cancelTarget,
    open: cancelOpen,
    ask: askCancel,
    close: closeCancelDialog,
    onOpenChange: onCancelOpenChange,
  } = useConfirmTarget<PurchaseOrder>();
  const {
    target: editTarget,
    open: editOpen,
    ask: askEditPo,
    close: closeEditPo,
    onOpenChange: onEditPoOpenChange,
  } = useConfirmTarget<PurchaseOrder>();
  const editOpenRef = useRef(false);
  const reqRef = useRef(0);

  const [supplierId, setSupplierId] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [productMatches, setProductMatches] = useState<Product[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [projectionOpen, setProjectionOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchReqRef = useRef(0);

  const supplierOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        label: s.company ? `${s.name} · ${s.company}` : s.name,
      })),
    [suppliers]
  );

  const poDialogOpen = createOpen || editOpen;
  editOpenRef.current = editOpen;
  const poLinesLocked = Boolean(
    editTarget?.items?.some((it) => (Number(it.receivedQty) || 0) > 0)
  );

  const load = useCallback(async () => {
    const req = ++reqRef.current;
    setLoading(true);
    try {
      const res = await api.getPurchaseOrdersPage({
        q: q.trim() || undefined,
        status: statusFilter === 'all' ? undefined : statusFilter,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      if (req !== reqRef.current) return;
      setItems((res.items || []) as PurchaseOrder[]);
      setTotal(Number(res.total) || 0);
    } catch (err) {
      if (req !== reqRef.current) return;
      toast({ title: 'Could not load POs', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      if (req === reqRef.current) setLoading(false);
    }
  }, [q, statusFilter, page, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const resetFormFields = () => {
    setSupplierId('');
    setLines([]);
    setNotes('');
    setExpectedDate('');
    setSearchTerm('');
    setProductMatches([]);
  };

  const resetCreate = () => {
    resetFormFields();
    closeEditPo();
  };

  const openEditPo = (po: PurchaseOrder) => {
    if (!can('purchaseOrders.edit')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    askEditPo(po);
    setSupplierId(po.supplierId || '');
    setNotes(po.notes || '');
    setExpectedDate(po.expectedDate || '');
    setSearchTerm('');
    setProductMatches([]);
    setLines(
      po.items.map((it) => ({
        key: newKey(),
        productId: it.productId,
        productName: it.productName,
        sku: it.sku,
        quantity: it.quantity,
        receivedQty: Number(it.receivedQty) || 0,
        tradePrice: Number(it.tradePrice) || 0,
        total: Number(it.total) || 0,
        taxRatePercent: it.taxRatePercent,
        taxInclusive: it.taxInclusive,
        unitsPerPack: it.unitsPerPack,
      }))
    );
  };

  const closePoDialog = () => {
    if (editOpen) {
      closeEditPo();
      window.setTimeout(() => {
        if (!editOpenRef.current) resetFormFields();
      }, 220);
    } else {
      onCreateOpenChange(false);
      resetFormFields();
    }
  };

  useEffect(() => {
    if (!createOpen) return;
    if (!seedSuggestions?.length) return;
    let cancelled = false;
    (async () => {
      const next: Line[] = [];
      for (const s of seedSuggestions) {
        try {
          const product = (await api.getProduct(s.productId)) as Product;
          if (!product?.id || cancelled) continue;
          mergeProducts([product]);
          const tp = canViewCostPrice ? Number(product.costPrice) || 0 : 0;
          next.push({
            key: newKey(),
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            quantity: Math.max(1, Number(s.suggestQty) || 1),
            receivedQty: 0,
            tradePrice: tp,
            total: Math.max(1, Number(s.suggestQty) || 1) * tp,
            unitsPerPack: product.unitsPerPack,
          });
        } catch {
          /* skip missing */
        }
      }
      if (!cancelled && next.length) {
        setLines((prev) => [...prev, ...next]);
        toast({ title: `Added ${next.length} suggestion(s) to PO` });
      }
      onSeedConsumed?.();
    })();
    return () => {
      cancelled = true;
    };
  }, [createOpen, seedSuggestions, mergeProducts, canViewCostPrice, toast, onSeedConsumed]);

  useEffect(() => {
    const term = searchTerm.trim();
    if (!term || !poDialogOpen || poLinesLocked) {
      setProductMatches([]);
      setMatchesLoading(false);
      return;
    }
    const reqId = ++searchReqRef.current;
    setMatchesLoading(true);
    const handle = window.setTimeout(async () => {
      try {
        const pageRes = await api.getProductsPage({ q: term, limit: 8 });
        if (reqId !== searchReqRef.current) return;
        const hits = pageRes.items as Product[];
        setProductMatches(hits);
        mergeProducts(hits);
      } catch {
        if (reqId === searchReqRef.current) setProductMatches([]);
      } finally {
        if (reqId === searchReqRef.current) setMatchesLoading(false);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [searchTerm, poDialogOpen, poLinesLocked, mergeProducts]);

  useEffect(() => {
    if (!poDialogOpen) return;
    window.setTimeout(() => searchRef.current?.focus(), 50);
  }, [poDialogOpen]);

  const addLine = (product: Product, qty = 1) => {
    const tp = canViewCostPrice ? Number(product.costPrice) || 0 : 0;
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) =>
          l.productId === product.id
            ? {
                ...l,
                quantity: l.quantity + qty,
                total: (l.quantity + qty) * (Number(l.tradePrice) || 0),
              }
            : l
        );
      }
      return [
        ...prev,
        {
          key: newKey(),
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantity: qty,
          receivedQty: 0,
          tradePrice: tp,
          total: qty * tp,
          unitsPerPack: product.unitsPerPack,
        },
      ];
    });
    setSearchTerm('');
    setTimeout(() => searchRef.current?.focus(), 40);
  };

  const updateLine = (key: string, patch: Partial<Line>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        next.total = Math.max(0, Number(next.quantity) || 0) * (Number(next.tradePrice) || 0);
        return next;
      })
    );
  };

  const subtotal = useMemo(
    () => Math.round(lines.reduce((s, l) => s + (Number(l.total) || 0), 0) * 100) / 100,
    [lines]
  );

  const savePo = async () => {
    const editing = Boolean(editTarget);
    if (editing ? !can('purchaseOrders.edit') : !can('purchaseOrders.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    if (!supplierId) {
      toast({ title: 'Supplier required', variant: 'destructive' });
      return;
    }
    if (!editing && !lines.length) {
      toast({ title: 'Add at least one item', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        supplierId,
        items: lines.map((l) => ({
          productId: l.productId,
          productName: l.productName,
          sku: l.sku,
          quantity: l.quantity,
          tradePrice: l.tradePrice,
          taxRatePercent: l.taxRatePercent,
          taxInclusive: l.taxInclusive,
        })),
        notes: notes.trim() || undefined,
        expectedDate: expectedDate.trim() || undefined,
      };
      const saved = editing
        ? ((await api.updatePurchaseOrder(editTarget!.id, poLinesLocked ? {
            notes: payload.notes,
            expectedDate: payload.expectedDate,
          } : payload)) as PurchaseOrder)
        : ((await api.createPurchaseOrder(payload)) as PurchaseOrder);
      toast({
        title: editing ? `Updated ${saved.poNumber}` : `Saved ${saved.poNumber}`,
        description: formatAmount(saved.total),
      });
      resetCreate();
      onCreateOpenChange(false);
      setPage(0);
      void load();
      setSelected(saved);
    } catch (err) {
      toast({ title: editing ? 'Update failed' : 'PO failed', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const po = (await api.getPurchaseOrder(id)) as PurchaseOrder;
      setSelected(po);
    } catch (err) {
      toast({ title: 'Could not open PO', description: getErrorMessage(err), variant: 'destructive' });
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const createColSpan = 5 + (canViewCostPrice ? 1 : 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="shrink-0 rounded-md border bg-card p-2.5">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
          <div className="relative col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => {
                setPage(0);
                setQ(e.target.value);
              }}
              placeholder="Search PO # / supplier…"
              className="h-9 pl-8"
            />
          </div>
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setPage(0);
              setStatusFilter(v);
            }}
          >
            <SelectTrigger className="h-9 w-full" aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="open">Open</SelectItem>
              <SelectItem value="partial">Partial</SelectItem>
              <SelectItem value="closed">Closed</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
              <SelectItem value="all">All status</SelectItem>
            </SelectContent>
          </Select>
          {can('purchaseOrders.create') && (
            <Button
              type="button"
              variant="outline"
              className="col-span-2 h-9 md:col-span-1"
              onClick={() => setProjectionOpen(true)}
            >
              <TrendingUp className="h-3.5 w-3.5 mr-1" />
              From sales
            </Button>
          )}
        </div>
      </div>

      <PurchaseOrderProjectionDialog
        open={projectionOpen}
        onOpenChange={setProjectionOpen}
        onCreated={() => {
          setPage(0);
          void load();
        }}
      />

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.15fr)]">
        <div className="relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          {loading && <ListLoadingOverlay />}
          <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              PO Register
            </span>
            <span className="text-xs text-muted-foreground">
              {loading ? '…' : total === 0 ? (
                '0'
              ) : (
                <>
                  {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{' '}
                  <b className="text-foreground">{total}</b>
                </>
              )}
            </span>
          </div>
          <div className="min-h-0 flex flex-1 flex-col overflow-hidden">
            <div className="app-h-scroll min-h-0 flex-1">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-8 text-xs">PO #</TableHead>
                    <TableHead className="h-8 text-xs">Supplier</TableHead>
                    <TableHead className="h-8 text-right text-xs">Total</TableHead>
                    <TableHead className="h-8 text-xs">Status</TableHead>
                    <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.length === 0 && !loading ? (
                    <ListEmptyRow
                      colSpan={5}
                      message={q.trim() ? 'No POs match search.' : 'No purchase orders yet.'}
                    />
                  ) : (
                    items.map((po) => (
                      <TableRow
                        key={po.id}
                        className={cn(
                          'cursor-pointer text-sm',
                          selected?.id === po.id && 'bg-primary/10 hover:bg-primary/15'
                        )}
                        onClick={() => void openDetail(po.id)}
                      >
                        <TableCell className="py-1.5 font-mono text-xs font-semibold">
                          {po.poNumber}
                        </TableCell>
                        <TableCell className="py-1.5 font-medium truncate max-w-[160px]">
                          {po.supplierName}
                        </TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatAmount(po.total)}
                        </TableCell>
                        <TableCell className="py-1.5">
                          <Badge
                            variant="outline"
                            className={cn('h-5 px-1.5 py-0 text-[10px] capitalize', statusBadge(po.status))}
                          >
                            {po.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="hidden py-1.5 text-xs text-muted-foreground whitespace-nowrap sm:table-cell">
                          {formatDate(po.createdAt, 'datetime')}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            {total > PAGE_SIZE && (
              <div className="flex shrink-0 items-center justify-between gap-2 border-t px-2 py-1 text-xs text-muted-foreground">
                <span>
                  Page {page + 1} / {pageCount}
                </span>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={page <= 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={page + 1 >= pageCount}
                    onClick={() => setPage((p) => p + 1)}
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
              PO Detail
            </span>
            {selected && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {selected.poNumber}
              </Badge>
            )}
          </div>

          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-muted-foreground">
              <Eye className="h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">Select a PO</p>
              <p className="text-xs text-center">Click a row to view order lines and receive stock.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 border-b p-3 text-sm">
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Supplier</p>
                  <p className="font-semibold truncate">{selected.supplierName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Date</p>
                  <p className="font-medium text-xs">{formatDate(selected.createdAt, 'datetime')}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Status</p>
                  <Badge
                    variant="outline"
                    className={cn('mt-0.5 h-5 px-1.5 py-0 text-[10px] capitalize', statusBadge(selected.status))}
                  >
                    {selected.status}
                  </Badge>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Expected</p>
                  <p className="font-medium text-xs">
                    {selected.expectedDate ? formatDate(selected.expectedDate, 'short') : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Items</p>
                  <p className="font-medium text-xs tabular-nums">{selected.items.length}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Receives</p>
                  <p className="font-medium text-xs tabular-nums">{selected.receipts?.length || 0}</p>
                </div>
              </div>

              <div className="app-h-scroll min-h-0 flex-1">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 w-8 text-xs">#</TableHead>
                      <TableHead className="h-8 text-xs">Item</TableHead>
                      <TableHead className="h-8 w-[4.5rem] text-center text-xs">Ord</TableHead>
                      <TableHead className="h-8 w-[4.5rem] text-center text-xs">Rcv</TableHead>
                      <TableHead className="h-8 w-[4.5rem] text-center text-xs">Left</TableHead>
                      {canViewCostPrice && (
                        <TableHead className="h-8 w-[5.25rem] text-right text-xs">Trade</TableHead>
                      )}
                      <TableHead className="h-8 w-[5.25rem] text-right text-xs">Amt</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selected.items.map((it, idx) => {
                      const left =
                        it.remainingQty ?? Math.max(0, it.quantity - (Number(it.receivedQty) || 0));
                      return (
                        <TableRow key={`${it.productId}-${idx}`} className="text-sm">
                          <TableCell className="py-1.5 text-xs text-muted-foreground">{idx + 1}</TableCell>
                          <TableCell className="py-1.5 font-medium">
                            <p>{it.productName}</p>
                            {it.sku?.trim() ? (
                              <p className="text-[10px] font-normal text-muted-foreground">{it.sku}</p>
                            ) : null}
                          </TableCell>
                          <TableCell className="py-1.5 text-center tabular-nums text-xs">
                            {it.quantity}
                          </TableCell>
                          <TableCell className="py-1.5 text-center tabular-nums text-xs">
                            {Number(it.receivedQty) || 0}
                          </TableCell>
                          <TableCell className="py-1.5 text-center font-semibold tabular-nums text-xs">
                            {left}
                          </TableCell>
                          {canViewCostPrice && (
                            <TableCell className="py-1.5 text-right tabular-nums whitespace-nowrap">
                              {formatAmount(it.tradePrice)}
                            </TableCell>
                          )}
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums whitespace-nowrap">
                            {formatAmount(it.total)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="shrink-0 space-y-1 border-t bg-muted/40 px-3 py-2.5 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Sub Total:</span>
                  <span className="tabular-nums font-medium">{formatAmount(selected.subtotal)}</span>
                </div>
                {(Number(selected.tax) || 0) > 0 && (
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">GST / tax:</span>
                    <span className="tabular-nums font-medium">{formatAmount(selected.tax || 0)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3 border-t pt-1.5">
                  <span className="font-semibold">Grand Total:</span>
                  <span className="tabular-nums font-bold text-primary">{formatAmount(selected.total)}</span>
                </div>
                {selected.notes?.trim() ? (
                  <div className="text-muted-foreground">
                    <span className="font-medium text-foreground">Notes:</span> {selected.notes.trim()}
                  </div>
                ) : null}
                {selected.receipts?.length ? (
                  <div className="space-y-0.5 pt-1">
                    <p className="text-[10px] uppercase text-muted-foreground">Receives</p>
                    {selected.receipts.map((r) => (
                      <p key={r.id} className="text-xs tabular-nums">
                        {r.purchaseNumber}
                        {r.createdAt ? ` · ${formatDate(r.createdAt, 'short')}` : ''}
                        {' · '}
                        {formatAmount(r.total)}
                      </p>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="shrink-0 border-t bg-muted/30 p-3">
                <div className="flex flex-wrap gap-1.5">
                  {(selected.status === 'open' || selected.status === 'partial') &&
                    can('purchases.create') && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8"
                        onClick={() => onReceive(selected)}
                      >
                        <PackageCheck className="h-3.5 w-3.5 mr-1" />
                        Receive
                      </Button>
                    )}
                  {(selected.status === 'open' || selected.status === 'partial') &&
                    can('purchaseOrders.edit') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={() => openEditPo(selected)}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" />
                        Edit
                      </Button>
                    )}
                  {(selected.status === 'open' || selected.status === 'partial') &&
                    can('purchaseOrders.edit') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={() => askCancel(selected)}
                      >
                        Cancel PO
                      </Button>
                    )}
                  {selected.status === 'open' &&
                    !(selected.receipts?.length) &&
                    can('purchaseOrders.delete') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="h-8"
                        onClick={() => askDelete(selected)}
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
        open={poDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            closePoDialog();
            return;
          }
          if (editOpen) onEditPoOpenChange(true);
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
              <ClipboardList className="h-4 w-4" />
              {editTarget ? `Edit ${editTarget.poNumber}` : 'New Purchase Order'}
            </DialogTitle>
            <DialogDescription>
              {editTarget
                ? poLinesLocked
                  ? 'Partial receive done — only notes and expected date can change.'
                  : 'Update supplier, lines, or dates. Stock updates only when you Receive.'
                : 'Select supplier, then scan or search items. Stock updates when you Receive against this PO.'}
            </DialogDescription>
          </DialogHeader>

          <DialogSelectPortal className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
            <SectionPanel
              tone="inbound"
              title="Order Entry"
              icon={ClipboardList}
              className="relative z-30 overflow-visible"
              headerRight={
                lines.length > 0 ? (
                  <Badge variant="secondary" className="ml-1 font-normal normal-case">
                    {lines.length} line{lines.length === 1 ? '' : 's'}
                  </Badge>
                ) : null
              }
              bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5 overflow-visible"
            >
              <Field label="Supplier" className="col-span-2 relative z-[600]">
                <Select
                  value={supplierId || undefined}
                  disabled={suppliers.length === 0 || poLinesLocked}
                  onValueChange={setSupplierId}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue
                      placeholder={suppliers.length === 0 ? 'No suppliers yet' : 'Select supplier'}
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
              <Field label="Expected date">
                <Input
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field label="Item search" className="col-span-2 md:col-span-4 relative z-50">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    ref={searchRef}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (productMatches[0]) addLine(productMatches[0], 1);
                      }
                    }}
                    placeholder="Scan barcode or type code / name, then Enter"
                    className="h-9 pl-9"
                    disabled={poLinesLocked || !(editTarget ? can('purchaseOrders.edit') : can('purchaseOrders.create'))}
                  />
                  {matchesLoading && (
                    <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
                  )}
                </div>
                {searchTerm.trim() && productMatches.length > 0 ? (
                  <div className="absolute z-50 left-0 right-0 top-full mt-1 max-h-56 overflow-auto rounded-md border bg-popover shadow-md">
                    {productMatches.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-muted"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => addLine(p, 1)}
                      >
                        <span>
                          <span className="font-medium">{p.name}</span>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {p.sku}
                            {p.barcode ? ` · ${p.barcode}` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          Stock {formatProductStockLabel(p)}
                          {canViewCostPrice ? ` · TP ${formatAmount(p.costPrice)}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </Field>
              <Field label="Remarks" className="col-span-2 md:col-span-4">
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="h-9"
                  placeholder="Supplier reference, notes…"
                />
              </Field>
            </SectionPanel>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
              <div className="flex shrink-0 justify-between border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
                <span>Order Items</span>
                <span className="font-semibold normal-case tabular-nums">
                  Total {formatAmount(subtotal)}
                </span>
              </div>
              <div className="app-h-scroll min-h-0 flex-1">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 w-8 text-xs">#</TableHead>
                      <TableHead className="h-8 text-xs">Item</TableHead>
                      <TableHead className="h-8 w-24 text-center text-xs">Qty</TableHead>
                      {canViewCostPrice && (
                        <TableHead className="h-8 w-28 text-right text-xs">Trade</TableHead>
                      )}
                      <TableHead className="h-8 w-24 text-right text-xs">Amt</TableHead>
                      <TableHead className="h-8 w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lines.length === 0 ? (
                      <ListEmptyRow colSpan={createColSpan} message="Scan or search to add items." />
                    ) : (
                      lines.map((line, idx) => (
                        <TableRow key={line.key}>
                          <TableCell className="py-1.5 text-xs text-muted-foreground">
                            {idx + 1}
                          </TableCell>
                          <TableCell className="py-1.5 text-sm">
                            <p className="font-medium leading-tight">{line.productName}</p>
                            {line.sku?.trim() ? (
                              <p className="text-[10px] text-muted-foreground">{line.sku}</p>
                            ) : null}
                          </TableCell>
                          <TableCell className="py-1.5">
                            <Input
                              type="text"
                              inputMode="numeric"
                              value={line.quantity}
                              disabled={poLinesLocked}
                              onChange={(e) =>
                                updateLine(line.key, {
                                  quantity: Math.max(1, parseInt(e.target.value, 10) || 1),
                                })
                              }
                              onKeyDown={(e) => {
                                const next = applyQtyAdjustKey(e, line.quantity, { min: 1, step: 1 });
                                if (next != null) updateLine(line.key, { quantity: next });
                              }}
                              className="no-spinner h-7 w-14 px-1 text-center tabular-nums mx-auto"
                              title="Qty — +/− to step"
                            />
                          </TableCell>
                          {canViewCostPrice && (
                            <TableCell className="py-1.5">
                              <Input
                                type="text"
                                inputMode="decimal"
                                disabled={poLinesLocked}
                                value={
                                  line.tradePrice ? roundDecimal(line.tradePrice).toFixed(2) : ''
                                }
                                onChange={(e) => {
                                  const raw = sanitizeDecimalTyping(e.target.value);
                                  const n = parseDecimalTyping(raw);
                                  if (n != null) updateLine(line.key, { tradePrice: Math.max(0, n) });
                                  else if (raw === '') updateLine(line.key, { tradePrice: 0 });
                                }}
                                className="no-spinner h-7 text-right"
                                placeholder="0.00"
                              />
                            </TableCell>
                          )}
                          <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                            {formatAmount(line.total)}
                          </TableCell>
                          <TableCell className="py-1.5">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-destructive"
                              disabled={poLinesLocked}
                              onClick={() =>
                                setLines((prev) => prev.filter((l) => l.key !== line.key))
                              }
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
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={closePoDialog}>
              <Eraser className="h-3.5 w-3.5 mr-1" />
              {editTarget ? 'Close' : 'Clear'}
            </Button>
            {(editTarget ? can('purchaseOrders.edit') : can('purchaseOrders.create')) && (
              <Button
                type="button"
                size="sm"
                className="h-8 font-bold"
                disabled={saving || !supplierId || (!editTarget && lines.length === 0)}
                onClick={() => void savePo()}
              >
                {saving ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="mr-1 h-3.5 w-3.5" />
                )}
                {editTarget ? 'Update PO' : 'Save PO'}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={onDeleteOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.poNumber}?</AlertDialogTitle>
            <AlertDialogDescription>Only open POs with no receives can be deleted.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!deleteTarget) return;
                try {
                  await api.deletePurchaseOrder(deleteTarget.id);
                  setSelected(null);
                  closeDeleteDialog();
                  void load();
                  toast({ title: 'PO deleted' });
                } catch (err) {
                  toast({
                    title: 'Delete failed',
                    description: getErrorMessage(err),
                    variant: 'destructive',
                  });
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={cancelOpen} onOpenChange={onCancelOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel {cancelTarget?.poNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              Remaining qty will not be received. Past receives stay in stock.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep open</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!cancelTarget) return;
                try {
                  const updated = (await api.cancelPurchaseOrder(cancelTarget.id)) as PurchaseOrder;
                  setSelected(updated);
                  closeCancelDialog();
                  void load();
                  toast({ title: 'PO cancelled' });
                } catch (err) {
                  toast({
                    title: 'Cancel failed',
                    description: getErrorMessage(err),
                    variant: 'destructive',
                  });
                }
              }}
            >
              Cancel PO
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
