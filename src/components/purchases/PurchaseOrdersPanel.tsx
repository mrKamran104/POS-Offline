import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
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
  DialogFooter,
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
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useShopLocale } from '@/hooks/useShopLocale';
import type { Product, PurchaseOrder, PurchaseOrderItem } from '@/types/pos';
import type { PurchaseSuggestion } from '@/lib/stockInsights';
import { getErrorMessage } from '@/lib/errors';
import { applyQtyAdjustKey } from '@/lib/qtyKeyboard';
import { sanitizeDecimalTyping, parseDecimalTyping, roundDecimal } from '@/lib/decimalTyping';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 50;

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
  const { formatMoney, formatDate } = useShopLocale();
  const { toast } = useToast();

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('open');
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseOrder | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PurchaseOrder | null>(null);
  const reqRef = useRef(0);

  const [supplierId, setSupplierId] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [productMatches, setProductMatches] = useState<Product[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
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

  const resetCreate = () => {
    setSupplierId('');
    setLines([]);
    setNotes('');
    setExpectedDate('');
    setSearchTerm('');
    setProductMatches([]);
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
    if (!term || !createOpen) {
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
  }, [searchTerm, createOpen, mergeProducts]);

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
    if (!can('purchaseOrders.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    if (!supplierId) {
      toast({ title: 'Supplier required', variant: 'destructive' });
      return;
    }
    if (!lines.length) {
      toast({ title: 'Add at least one item', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const created = (await api.createPurchaseOrder({
        supplierId,
        items: lines.map((l) => ({
          productId: l.productId,
          productName: l.productName,
          sku: l.sku,
          quantity: l.quantity,
          tradePrice: l.tradePrice,
          taxRatePercent: l.taxRatePercent,
        })),
        notes: notes.trim() || undefined,
        expectedDate: expectedDate.trim() || undefined,
      })) as PurchaseOrder;
      toast({ title: `Saved ${created.poNumber}`, description: formatMoney(created.total) });
      resetCreate();
      onCreateOpenChange(false);
      setPage(0);
      void load();
      setSelected(created);
    } catch (err) {
      toast({ title: 'PO failed', description: getErrorMessage(err), variant: 'destructive' });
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setPage(0);
              setQ(e.target.value);
            }}
            placeholder="Search PO # / supplier…"
            className="h-8 pl-8"
          />
        </div>
        <Select
          value={statusFilter}
          onValueChange={(v) => {
            setPage(0);
            setStatusFilter(v);
          }}
        >
          <SelectTrigger className="h-8 w-[130px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="partial">Partial</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
            <SelectItem value="all">All</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[1fr_320px]">
        <div className="min-h-0 overflow-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>PO</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                    <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground py-8 text-sm">
                    No purchase orders
                  </TableCell>
                </TableRow>
              ) : (
                items.map((po) => (
                  <TableRow
                    key={po.id}
                    className={cn('cursor-pointer', selected?.id === po.id && 'bg-muted/50')}
                    onClick={() => void openDetail(po.id)}
                  >
                    <TableCell className="font-semibold tabular-nums">{po.poNumber}</TableCell>
                    <TableCell className="truncate max-w-[160px]">{po.supplierName}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn('capitalize text-[10px]', statusBadge(po.status))}>
                        {po.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(po.total)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDate(po.createdAt)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="min-h-0 overflow-auto rounded-md border p-3 space-y-2">
          {!selected ? (
            <p className="text-sm text-muted-foreground py-6 text-center">Select a PO</p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold tabular-nums">{selected.poNumber}</p>
                  <p className="text-xs text-muted-foreground">{selected.supplierName}</p>
                </div>
                <Badge variant="outline" className={cn('capitalize', statusBadge(selected.status))}>
                  {selected.status}
                </Badge>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Ord</TableHead>
                    <TableHead className="text-right">Rcv</TableHead>
                    <TableHead className="text-right">Left</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selected.items.map((it, idx) => (
                    <TableRow key={`${it.productId}-${idx}`}>
                      <TableCell className="text-xs">
                        <span className="font-medium line-clamp-2">{it.productName}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs">{it.quantity}</TableCell>
                      <TableCell className="text-right tabular-nums text-xs">
                        {Number(it.receivedQty) || 0}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs font-semibold">
                        {it.remainingQty ?? Math.max(0, it.quantity - (Number(it.receivedQty) || 0))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {selected.receipts?.length ? (
                <div className="space-y-1">
                  <p className="text-[10px] uppercase text-muted-foreground">Receives</p>
                  {selected.receipts.map((r) => (
                    <p key={r.id} className="text-xs tabular-nums">
                      {r.purchaseNumber} · {formatMoney(r.total)}
                    </p>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-1.5 pt-1">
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
                      onClick={() => setCancelTarget(selected)}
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
                      variant="ghost"
                      className="h-8 text-destructive"
                      onClick={() => setDeleteTarget(selected)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Delete
                    </Button>
                  )}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {total} PO{total === 1 ? '' : 's'}
        </span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-7 w-7"
            disabled={page <= 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="tabular-nums px-1">
            {page + 1}/{pageCount}
          </span>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-7 w-7"
            disabled={page + 1 >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          onCreateOpenChange(open);
          if (!open) resetCreate();
        }}
      >
        <DialogContent
          className="flex max-h-[90vh] max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:rounded-lg"
          onPointerDownOutside={dialogSelectOutsideGuard}
          onInteractOutside={dialogSelectOutsideGuard}
          onFocusOutside={dialogSelectOutsideGuard}
        >
          <DialogHeader className="shrink-0 space-y-1 border-b px-4 py-3 text-left">
            <DialogTitle className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4" />
              New Purchase Order
            </DialogTitle>
            <DialogDescription>
              Order only — stock updates when you Receive against this PO.
            </DialogDescription>
          </DialogHeader>

          <DialogSelectPortal className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="relative z-[600] space-y-1">
                <Label className="text-xs">Supplier</Label>
                <Select value={supplierId || undefined} onValueChange={setSupplierId}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select supplier" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="max-h-72">
                    {supplierOptions.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-muted-foreground">
                        No suppliers — add one in Suppliers first
                      </div>
                    ) : (
                      supplierOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Expected date</Label>
                <Input
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                  className="h-9"
                />
              </div>
              <div className="relative z-[600] space-y-1 sm:col-span-2">
                <Label className="text-xs">Add item</Label>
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
                    placeholder="Scan / search…"
                    className="h-9 pl-9"
                  />
                  {matchesLoading && (
                    <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
                  )}
                  {searchTerm.trim() && productMatches.length > 0 ? (
                    <div className="absolute left-0 right-0 top-full z-[700] mt-1 max-h-56 overflow-auto rounded-md border bg-popover shadow-md">
                      {productMatches.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-muted"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => addLine(p, 1)}
                        >
                          <span className="truncate font-medium">{p.name}</span>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            {p.sku}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="relative z-0 max-h-[40vh] overflow-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="w-20 text-center">Qty</TableHead>
                    {canViewCostPrice && <TableHead className="w-24 text-right">TP</TableHead>}
                    <TableHead className="w-8" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-6 text-center text-sm text-muted-foreground">
                        No lines yet
                      </TableCell>
                    </TableRow>
                  ) : (
                    lines.map((line) => (
                      <TableRow key={line.key}>
                        <TableCell className="text-sm">
                          <p className="font-medium leading-tight">{line.productName}</p>
                          <p className="text-[10px] text-muted-foreground">{line.sku}</p>
                        </TableCell>
                        <TableCell>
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
                            className="no-spinner h-7 text-center"
                          />
                        </TableCell>
                        {canViewCostPrice && (
                          <TableCell>
                            <Input
                              type="text"
                              inputMode="decimal"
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
                        <TableCell>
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

            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="min-w-[160px] flex-1 space-y-1">
                <Label className="text-xs">Notes</Label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="h-9" />
              </div>
              <p className="text-sm font-semibold tabular-nums">Est. {formatMoney(subtotal)}</p>
            </div>
          </DialogSelectPortal>

          <DialogFooter className="shrink-0 border-t px-4 py-3">
            <Button type="button" variant="outline" onClick={() => onCreateOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={saving} onClick={() => void savePo()}>
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
              Save PO
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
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
                  setDeleteTarget(null);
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

      <AlertDialog open={!!cancelTarget} onOpenChange={(o) => !o && setCancelTarget(null)}>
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
                  setCancelTarget(null);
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
