import { useCallback, useEffect, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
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
import { Search, Save, Trash2, Loader2, SlidersHorizontal } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import type { Product, StockAdjustment } from '@/types/pos';

const REASONS = [
  { value: 'damage', label: 'Damage' },
  { value: 'lost', label: 'Lost' },
  { value: 'opening', label: 'Opening' },
  { value: 'adjustment', label: 'Adjustment' },
  { value: 'other', label: 'Other' },
] as const;

export default function StockAdjust() {
  const { mergeProducts, patchProductStock } = usePOS();
  const { can } = usePermissions();
  const { formatDate } = useShopLocale();
  const { toast } = useToast();

  const [rows, setRows] = useState<StockAdjustment[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [matches, setMatches] = useState<Product[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [qtyDelta, setQtyDelta] = useState('');
  const [reason, setReason] = useState<string>('adjustment');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StockAdjustment | null>(null);
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await api.getStockAdjustments());
    } catch (error: unknown) {
      toast({
        title: 'Failed to load adjustments',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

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
  };

  const handleSave = async () => {
    if (!can('stockAdjust.create')) return;
    const delta = parseFloat(qtyDelta);
    if (!selectedProduct || !delta || Number.isNaN(delta)) {
      toast({ title: 'Select product and enter qty (+/−)', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      await api.createStockAdjustment({
        productId: selectedProduct.id,
        quantityDelta: delta,
        reason,
        notes: notes.trim() || undefined,
      });
      patchProductStock([{ productId: selectedProduct.id, delta }]);
      toast({ title: 'Stock adjusted' });
      setSelectedProduct(null);
      setQtyDelta('');
      setNotes('');
      setSearchTerm('');
      setReason('adjustment');
      await load();
    } catch (error: unknown) {
      toast({
        title: 'Adjustment failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('stockAdjust.delete')) return;
    try {
      await api.deleteStockAdjustment(deleteTarget.id);
      patchProductStock([{ productId: deleteTarget.productId, delta: -deleteTarget.quantityDelta }]);
      toast({ title: 'Adjustment deleted · stock reversed' });
      await load();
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
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteTarget, selectedProduct, saving]);

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Stock Adjustment"
        icon={SlidersHorizontal}
        subtitle="Damage · Lost · Opening · Manual"
        actions={
          can('stockAdjust.create') ? (
            <Button
              type="button"
              size="sm"
              className="h-8 font-bold"
              disabled={saving || !selectedProduct}
              onClick={() => void handleSave()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
              Post Adjustment
            </Button>
          ) : undefined
        }
      />

      <div className="shrink-0 rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold uppercase text-muted-foreground flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Adjust Entry
        </div>
        <div className="p-3 grid grid-cols-2 md:grid-cols-4 gap-2.5">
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
                disabled={!can('stockAdjust.create')}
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
                      {p.sku} · Stock {p.stock}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {selectedProduct && (
              <p className="text-[10px] text-muted-foreground">
                Selected · On hand <strong>{selectedProduct.stock}</strong>
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Qty delta (+/−)</Label>
            <Input
              type="number"
              step="1"
              value={qtyDelta}
              onChange={(e) => setQtyDelta(e.target.value)}
              placeholder="e.g. -2 or +5"
              className="h-9"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Reason</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1 col-span-2 md:col-span-4">
            <Label className="text-xs font-semibold">Notes</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="h-9" placeholder="Optional" />
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
          Adjustment Log · {rows.length}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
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
                  <TableHead className="h-8 text-xs">Reason</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                  <TableHead className="h-8 w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-20 text-center text-sm text-muted-foreground">
                      No adjustments yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => (
                    <TableRow key={r.id} className="text-sm">
                      <TableCell className="py-1.5 font-mono text-xs">{r.adjustmentNumber}</TableCell>
                      <TableCell className="py-1.5 font-medium">{r.productName}</TableCell>
                      <TableCell
                        className={`py-1.5 text-center font-bold tabular-nums ${
                          r.quantityDelta < 0 ? 'text-destructive' : 'text-emerald-700'
                        }`}
                      >
                        {r.quantityDelta > 0 ? `+${r.quantityDelta}` : r.quantityDelta}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs capitalize">{r.reason}</TableCell>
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
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </div>

      <HotkeyBar hint="Stock Adjustment">
        <Hotkey keys="F9" label="Post Adjustment" />
      </HotkeyBar>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete adjustment?</AlertDialogTitle>
            <AlertDialogDescription>
              Reverse stock for <strong>{deleteTarget?.adjustmentNumber}</strong> (
              {deleteTarget?.quantityDelta})?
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
