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
import { Search, Save, Trash2, Loader2, RotateCcw, Minus, Plus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import type { Product, Purchase, PurchaseItem, PurchaseReturn } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';

type Line = PurchaseItem & { key: string; currentStock: number };

function newKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
  const { suppliers, purchases, mergeProducts, patchProductStock } = usePOS();
  const { can } = usePermissions();
  const { formatMoney, formatDate } = useShopLocale();
  const { toast } = useToast();
  const searchRef = useRef<HTMLInputElement>(null);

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
  const requestIdRef = useRef(0);
  const seededPurchaseIdRef = useRef<string | null>(null);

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
    setLines(
      p.items.map((item) => ({
        key: newKey(),
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        quantity: 1,
        tradePrice: item.tradePrice,
        total: item.tradePrice,
        currentStock: 0,
      }))
    );
  }, []);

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
    (initialPurchase?.id === purchaseId ? initialPurchase : undefined);
  const supplierName =
    selectedPurchase?.supplierName ||
    suppliers.find((s) => s.id === supplierId)?.name ||
    walkInName.trim() ||
    'Supplier';

  const subtotal = useMemo(
    () => lines.reduce((s, l) => s + l.quantity * l.tradePrice, 0),
    [lines]
  );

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

  const addProductLine = (product: Product, qty = 1) => {
    const fromPurchase = selectedPurchase?.items.find((i) => i.productId === product.id);
    const tradePrice = fromPurchase?.tradePrice ?? product.costPrice ?? 0;
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) =>
          l.key === existing.key
            ? {
                ...l,
                quantity: l.quantity + qty,
                total: (l.quantity + qty) * l.tradePrice,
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
          tradePrice,
          total: qty * tradePrice,
          currentStock: product.stock,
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
        next.total = next.quantity * next.tradePrice;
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
      (initialPurchase?.id === id ? initialPurchase : undefined);
    if (!p) return;
    applyPurchase(p);
  };

  const handleSave = async () => {
    if (!can('purchaseReturns.create')) return;
    if (lines.length === 0) {
      toast({ title: 'Add at least one item', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const items: PurchaseItem[] = lines.map(
        ({ productId, productName, sku, quantity, tradePrice, total }) => ({
          productId,
          productName,
          sku,
          quantity,
          tradePrice,
          total,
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
      patchProductStock(lines.map((l) => ({ productId: l.productId, delta: -l.quantity })));
      toast({ title: 'Purchase return saved' });
      setPurchaseId('');
      setSupplierId('');
      setWalkInName('');
      setLines([]);
      setNotes('');
      await loadHistory();
    } catch (error: unknown) {
      toast({
        title: 'Return failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('purchaseReturns.delete')) return;
    try {
      await api.deletePurchaseReturn(deleteTarget.id);
      patchProductStock(
        deleteTarget.items.map((item) => ({ productId: item.productId, delta: item.quantity }))
      );
      toast({ title: 'Return deleted · stock restored' });
      await loadHistory();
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
  }, [deleteTarget, lines, saving]);

  useEffect(() => {
    if (!onActionsChange) return;
    onActionsChange({
      canSave: can('purchaseReturns.create') && lines.length > 0,
      saving,
      onSave: () => void handleSave(),
    });
    return () => onActionsChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onActionsChange, lines.length, saving]);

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
            <Select value={purchaseId || '__none__'} onValueChange={(v) => onPickPurchase(v === '__none__' ? '' : v)}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="Optional purchase" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Manual / no bill</SelectItem>
                {(
                  initialPurchase && !purchases.some((p) => p.id === initialPurchase.id)
                    ? [initialPurchase, ...purchases]
                    : purchases
                )
                  .slice(0, 80)
                  .map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.purchaseNumber} · {p.supplierName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!purchaseId && (
            <>
              <div className="flex flex-col gap-1">
                <Label className="text-xs font-semibold">Supplier</Label>
                <Select
                  value={supplierId || '__walkin__'}
                  onValueChange={(v) => setSupplierId(v === '__walkin__' ? '' : v)}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__walkin__">Other</SelectItem>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!supplierId && (
                <div className="flex flex-col gap-1">
                  <Label className="text-xs font-semibold">Name</Label>
                  <Input value={walkInName} onChange={(e) => setWalkInName(e.target.value)} className="h-9" />
                </div>
              )}
            </>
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
                    onClick={() => addProductLine(p, 1)}
                  >
                    <span className="font-medium">{p.name}</span>
                    <span className="text-xs text-muted-foreground ml-2">
                      {p.sku} · Stock {p.stock}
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
                <TableHead className="h-8 text-xs text-center w-28">Qty</TableHead>
                <TableHead className="h-8 text-xs text-right w-28">Trade</TableHead>
                <TableHead className="h-8 text-xs text-right w-28">Amount</TableHead>
                <TableHead className="h-8 w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                    Select a purchase or search items to return.
                  </TableCell>
                </TableRow>
              ) : (
                lines.map((line) => (
                  <TableRow key={line.key} className="text-sm">
                    <TableCell className="py-1.5">
                      <div className="font-medium">{line.productName}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {line.sku} · On hand {line.currentStock}
                      </div>
                    </TableCell>
                    <TableCell className="py-1.5">
                      <div className="flex items-center justify-center gap-0.5">
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-7 w-7"
                          onClick={() => updateLine(line.key, { quantity: Math.max(1, line.quantity - 1) })}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <Input
                          type="number"
                          min={1}
                          value={line.quantity}
                          onChange={(e) =>
                            updateLine(line.key, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })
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
    </div>
  );
}
