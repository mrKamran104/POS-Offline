import { useCallback, useEffect, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Search, Save, Loader2, ListOrdered, ChevronLeft, ChevronRight } from 'lucide-react';
import { ListLoadingOverlay, ListEmptyRow, ListErrorBanner } from '@/components/list';
import { useToast } from '@/hooks/use-toast';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import type { Product } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';

const PAGE_SIZE = 100;

type EditRow = {
  productId: string;
  name: string;
  sku: string;
  costPrice: string;
  sellingPrice: string;
  wholesalePrice: string;
  origCost: number;
  origSell: number;
  origWholesale: number;
};

function toEditRow(p: Product): EditRow {
  return {
    productId: p.id,
    name: p.name,
    sku: p.sku,
    costPrice: String(p.costPrice ?? 0),
    sellingPrice: String(p.sellingPrice ?? 0),
    wholesalePrice: String(p.wholesalePrice ?? 0),
    origCost: p.costPrice ?? 0,
    origSell: p.sellingPrice ?? 0,
    origWholesale: p.wholesalePrice ?? 0,
  };
}

function isRowDirty(r: EditRow, trackWholesale = true): boolean {
  const cost = parseFloat(r.costPrice);
  const sell = parseFloat(r.sellingPrice);
  const whole = parseFloat(r.wholesalePrice);
  const c = Number.isFinite(cost) ? cost : 0;
  const s = Number.isFinite(sell) ? sell : 0;
  const w = Number.isFinite(whole) ? whole : 0;
  return (
    Math.abs(c - r.origCost) > 0.0001 ||
    Math.abs(s - r.origSell) > 0.0001 ||
    (trackWholesale && Math.abs(w - r.origWholesale) > 0.0001)
  );
}

function mergePending(base: EditRow, pend: EditRow | undefined): EditRow {
  if (!pend) return base;
  return {
    ...base,
    costPrice: pend.costPrice,
    sellingPrice: pend.sellingPrice,
    wholesalePrice: pend.wholesalePrice,
    origCost: pend.origCost,
    origSell: pend.origSell,
    origWholesale: pend.origWholesale,
  };
}

/** Price list editor — used as Item Master → Rates tab. */
export function PriceListPanel() {
  const { mergeProducts } = usePOS();
  const { can, canViewCostPrice } = usePermissions();
  const { formatMoney, shopType } = useShopLocale();
  const isPharmacy = shopType === 'pharmacy';
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [rows, setRows] = useState<EditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const requestIdRef = useRef(0);
  /** Unsaved edits kept across search / page changes. */
  const [pendingById, setPendingById] = useState<Record<string, EditRow>>({});
  const pendingRef = useRef(pendingById);
  pendingRef.current = pendingById;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const loadPage = useCallback(
    async (nextPage: number, q: string) => {
      const reqId = ++requestIdRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const result = await api.getProductsPage({
          q: q.trim() || undefined,
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== requestIdRef.current) return;
        const items = (result.items || []) as Product[];
        const pending = pendingRef.current;
        setRows(items.map((p) => mergePending(toEditRow(p), pending[p.id])));
        setTotal(Number(result.total) || 0);
        mergeProducts(items);
      } catch (error: unknown) {
        if (reqId !== requestIdRef.current) return;
        const message = getErrorMessage(error, 'Failed to load items');
        setListError(message);
        setRows([]);
        setTotal(0);
      } finally {
        if (reqId === requestIdRef.current) setListLoading(false);
      }
    },
    [mergeProducts]
  );

  useEffect(() => {
    const delay = searchTerm.trim() ? 220 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, searchTerm);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [page, searchTerm, loadPage]);

  const dirtyList = Object.values(pendingById).filter((r) => isRowDirty(r, !isPharmacy));
  const dirtyCount = dirtyList.length;

  const updateCell = (productId: string, field: keyof EditRow, value: string) => {
    setRows((prev) => {
      const next = prev.map((r) => (r.productId === productId ? { ...r, [field]: value } : r));
      const updated = next.find((r) => r.productId === productId);
      if (updated) {
        setPendingById((pend) => {
          if (!isRowDirty(updated, !isPharmacy)) {
            if (!(productId in pend)) return pend;
            const { [productId]: _, ...rest } = pend;
            return rest;
          }
          return { ...pend, [productId]: updated };
        });
      }
      return next;
    });
  };

  const savingRef = useRef(false);

  const handleSave = async () => {
    if (!can('priceList.update') || savingRef.current) return;
    const toSave = Object.values(pendingRef.current).filter((r) => isRowDirty(r, !isPharmacy));
    if (toSave.length === 0) {
      toast({ title: 'No price changes' });
      return;
    }

    for (const r of toSave) {
      const cost = parseFloat(r.costPrice);
      const sell = parseFloat(r.sellingPrice);
      const whole = parseFloat(r.wholesalePrice);
      // A blank/non-numeric field must never silently fall back to 0 — that would
      // give the item away for free. Selling price is required; cost/wholesale are
      // optional (blank = leave unset), but if typed they must parse as a number.
      if (r.sellingPrice.trim() === '' || !Number.isFinite(sell)) {
        toast({
          title: 'Selling price is required',
          description: `${r.name} (${r.sku})`,
          variant: 'destructive',
        });
        return;
      }
      if (canViewCostPrice && r.costPrice.trim() !== '' && !Number.isFinite(cost)) {
        toast({
          title: 'Invalid cost price',
          description: `${r.name} (${r.sku})`,
          variant: 'destructive',
        });
        return;
      }
      if (!isPharmacy && r.wholesalePrice.trim() !== '' && !Number.isFinite(whole)) {
        toast({
          title: 'Invalid wholesale price',
          description: `${r.name} (${r.sku})`,
          variant: 'destructive',
        });
        return;
      }
      if (
        (canViewCostPrice && Number.isFinite(cost) && cost < 0) ||
        (Number.isFinite(sell) && sell < 0) ||
        (!isPharmacy && Number.isFinite(whole) && whole < 0)
      ) {
        toast({
          title: 'Prices cannot be negative',
          description: `${r.name} (${r.sku})`,
          variant: 'destructive',
        });
        return;
      }
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const updates = toSave.map((r) => {
        const cost = parseFloat(r.costPrice);
        const sell = parseFloat(r.sellingPrice);
        const whole = parseFloat(r.wholesalePrice);
        return {
          productId: r.productId,
          ...(canViewCostPrice && r.costPrice.trim() !== '' && Number.isFinite(cost)
            ? { costPrice: cost }
            : {}),
          sellingPrice: sell,
          ...(!isPharmacy && r.wholesalePrice.trim() !== '' && Number.isFinite(whole)
            ? { wholesalePrice: whole }
            : {}),
        };
      });
      const result = await api.updatePriceList(updates);
      const savedIds = new Set(toSave.map((r) => r.productId));
      setPendingById((pend) => {
        const next = { ...pend };
        for (const id of savedIds) delete next[id];
        return next;
      });
      toast({ title: result?.message || `Updated ${updates.length} item(s)` });
      await loadPage(page, searchTerm);
    } catch (error: unknown) {
      toast({
        title: 'Save failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
  }, [saving, dirtyCount, canViewCostPrice, page, searchTerm]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold uppercase text-muted-foreground">
            <ListOrdered className="h-3.5 w-3.5" />
            <span>Price List</span>
            <Badge variant="secondary" className="ml-1 h-5 px-1.5 normal-case font-normal tabular-nums">
              {listLoading && total === 0 ? (
                'Loading…'
              ) : total === 0 ? (
                '0 items'
              ) : (
                <>Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}</>
              )}
            </Badge>
            {dirtyCount > 0 && (
              <Badge variant="secondary" className="ml-1 normal-case font-normal tabular-nums">
                {dirtyCount} changed
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(0);
                }}
                placeholder="Search…"
                className="h-7 pl-7 text-xs"
              />
            </div>
            {can('priceList.update') && (
              <Button
                type="button"
                size="sm"
                className="h-7 font-bold shrink-0"
                disabled={saving || dirtyCount === 0}
                onClick={() => void handleSave()}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                Save Prices
              </Button>
            )}
          </div>
        </div>

        {listError && (
          <ListErrorBanner message={listError} onRetry={() => void loadPage(page, searchTerm)} />
        )}

        <div className="app-h-scroll min-h-0 flex-1 relative">
          {listLoading && <ListLoadingOverlay />}
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Item</TableHead>
                {canViewCostPrice && (
                  <TableHead className="h-8 text-xs text-right w-28">Cost</TableHead>
                )}
                <TableHead className="h-8 text-xs text-right w-28">
                  {isPharmacy ? 'MRP' : 'Selling'}
                </TableHead>
                {!isPharmacy && (
                  <TableHead className="h-8 text-xs text-right w-28">Wholesale</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && !listLoading ? (
                <ListEmptyRow
                  colSpan={(canViewCostPrice ? 3 : 2) + (!isPharmacy ? 1 : 0)}
                  message={listError ? 'Could not load items.' : 'No products.'}
                />
              ) : (
                rows.map((r) => {
                  const isDirty = isRowDirty(r, !isPharmacy);
                  return (
                    <TableRow
                      key={r.productId}
                      className={cn('text-sm', isDirty && 'bg-primary/5')}
                    >
                      <TableCell className="py-1.5">
                        <div className="font-medium">{r.name}</div>
                        <div className="text-[10px] text-muted-foreground font-mono">{r.sku}</div>
                      </TableCell>
                      {canViewCostPrice && (
                        <TableCell className="py-1.5">
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={r.costPrice}
                            onChange={(e) => updateCell(r.productId, 'costPrice', e.target.value)}
                            className="h-7 text-right"
                            disabled={!can('priceList.update')}
                          />
                        </TableCell>
                      )}
                      <TableCell className="py-1.5">
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={r.sellingPrice}
                          onChange={(e) => updateCell(r.productId, 'sellingPrice', e.target.value)}
                          className="h-7 text-right"
                          disabled={!can('priceList.update')}
                        />
                      </TableCell>
                      {!isPharmacy && (
                        <TableCell className="py-1.5">
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={r.wholesalePrice}
                            onChange={(e) =>
                              updateCell(r.productId, 'wholesalePrice', e.target.value)
                            }
                            className="h-7 text-right"
                            disabled={!can('priceList.update')}
                            title={`Was ${formatMoney(r.origWholesale)}`}
                          />
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {total > 0 && (
          <div className="shrink-0 flex items-center justify-between gap-2 border-t bg-muted/40 px-2 py-1">
            <span className="text-xs text-muted-foreground">
              Page {page + 1} of {totalPages}
              {dirtyCount > 0 ? ` · ${dirtyCount} unsaved` : ''}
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
                <ChevronLeft className="h-4 w-4 mr-0.5" />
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
                <ChevronRight className="h-4 w-4 ml-0.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <HotkeyBar hint="Price List">
        <Hotkey keys="F2" label="Search" />
        <Hotkey keys="F9" label="Save Prices" />
      </HotkeyBar>
    </div>
  );
}
