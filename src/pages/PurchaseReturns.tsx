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
import { Search, Save, Trash2, Loader2, RotateCcw, Minus, Plus, PackageMinus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import type { Product, Purchase, PurchaseItem, PurchaseReturn } from '@/types/pos';
import { cn } from '@/lib/utils';

type Line = PurchaseItem & { key: string; currentStock: number };

function newKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function PurchaseReturns() {
  useEnsurePOSData('products', 'suppliers', 'purchases');
  const { products, suppliers, purchases, refreshData } = usePOS();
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

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      setHistory(await api.getPurchaseReturns());
    } catch (error: unknown) {
      toast({
        title: 'Failed to load returns',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const selectedPurchase: Purchase | undefined = purchases.find((p) => p.id === purchaseId);
  const supplierName =
    selectedPurchase?.supplierName ||
    suppliers.find((s) => s.id === supplierId)?.name ||
    walkInName.trim() ||
    'Supplier';

  const subtotal = useMemo(
    () => lines.reduce((s, l) => s + l.quantity * l.tradePrice, 0),
    [lines]
  );

  const productMatches = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return [];
    const source = selectedPurchase
      ? products.filter((p) => selectedPurchase.items.some((i) => i.productId === p.id))
      : products;
    return source
      .filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          p.sku.toLowerCase().includes(term) ||
          (p.barcode || '').toLowerCase().includes(term)
      )
      .slice(0, 10);
  }, [products, searchTerm, selectedPurchase]);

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
    setPurchaseId(id);
    if (!id) {
      setLines([]);
      return;
    }
    const p = purchases.find((x) => x.id === id);
    if (!p) return;
    setSupplierId(p.supplierId || '');
    setWalkInName('');
    setLines(
      p.items.map((item) => {
        const prod = products.find((pr) => pr.id === item.productId);
        return {
          key: newKey(),
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          quantity: 1,
          tradePrice: item.tradePrice,
          total: item.tradePrice,
          currentStock: prod?.stock ?? 0,
        };
      })
    );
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
      toast({ title: 'Purchase return saved' });
      setPurchaseId('');
      setSupplierId('');
      setWalkInName('');
      setLines([]);
      setNotes('');
      await Promise.all([loadHistory(), refreshData()]);
    } catch (error: unknown) {
      toast({
        title: 'Return failed',
        description: error instanceof Error ? error.message : 'Unknown error',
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
      toast({ title: 'Return deleted · stock restored' });
      await Promise.all([loadHistory(), refreshData()]);
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: error instanceof Error ? error.message : 'Unknown error',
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

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 !pb-0 min-h-0">
      <PageTitleBar
        title="Purchase Returns"
        icon={PackageMinus}
        subtitle="Return stock to supplier · Reduce on-hand"
        actions={
          can('purchaseReturns.create') ? (
            <Button
              type="button"
              size="sm"
              className="h-8 font-bold"
              disabled={saving || lines.length === 0}
              onClick={() => void handleSave()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
              Save Return
            </Button>
          ) : undefined
        }
      />

      <div className="rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold uppercase text-muted-foreground flex items-center gap-2">
          <RotateCcw className="h-3.5 w-3.5" />
          Return Entry
          {lines.length > 0 && (
            <Badge variant="secondary" className="ml-1 normal-case font-normal">
              {lines.length} line{lines.length === 1 ? '' : 's'}
            </Badge>
          )}
        </div>
        <div className="p-3 grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5">
          <div className="flex flex-col gap-1 col-span-2 md:col-span-1">
            <Label className="text-xs font-semibold">From purchase</Label>
            <Select value={purchaseId || '__none__'} onValueChange={(v) => onPickPurchase(v === '__none__' ? '' : v)}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="Optional purchase" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Manual / no bill</SelectItem>
                {purchases.slice(0, 80).map((p) => (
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
        </div>
      </div>

      <div className="flex min-h-[160px] flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex justify-between">
          <span>Return Items</span>
          <span className="normal-case font-semibold tabular-nums">Total {formatMoney(subtotal)}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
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

      <div className="flex min-h-[160px] flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
          Return History · {history.length}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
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

      <HotkeyBar hint="Purchase Returns">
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
    </PageShell>
  );
}
