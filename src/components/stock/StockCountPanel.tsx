import { LooseTableHead } from '@/components/UnitQtyColumnHeaders';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { Loader2, Save, Search, ClipboardList, ChevronDown } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { SectionPanel } from '@/components/SectionPanel';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/contexts/AuthContext';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { useShopLocale } from '@/hooks/useShopLocale';
import { formatStripTabStockDisplay, resolvePackQty } from '@/lib/looseStock';
import { getErrorMessage } from '@/lib/errors';
import type { Product } from '@/types/pos';

type Props = {
  onPosted?: (products?: { id: string; stock: number; looseQty?: number }[]) => void;
  /** Collapsed by default — avoids loading the full catalog on page open. */
  defaultOpen?: boolean;
  hideDayBanner?: boolean;
};

type CountRow = Product & {
  physicalStrips: string;
  physicalLoose: string;
  /** Required for surplus lines when batch/expiry tracking is on. */
  surplusExpiry: string;
};

type Variance = {
  product: CountRow;
  stripDelta: number;
  looseDelta: number;
};

function isStripCapable(p: Product): boolean {
  const pack = resolvePackQty(p);
  return !!(pack && pack > 1);
}

function formatVar(stripDelta: number, looseDelta: number, stripMode: boolean) {
  if (!stripMode) {
    if (!stripDelta) return '0';
    return stripDelta > 0 ? `+${stripDelta}` : String(stripDelta);
  }
  const parts: string[] = [];
  if (stripDelta) parts.push(`${stripDelta > 0 ? '+' : ''}${stripDelta}`);
  if (looseDelta) parts.push(`${looseDelta > 0 ? '+' : ''}${looseDelta}t`);
  return parts.length ? parts.join(' · ') : '0';
}

export function StockCountPanel({ onPosted, defaultOpen = false, hideDayBanner = false }: Props) {
  const { can } = usePermissions();
  const { isAdmin } = useAuth();
  const { dayClosed } = useDayClosedStatus();
  const { showBatchExpiry } = useShopLocale();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [postScope, setPostScope] = useState<'filtered' | 'all'>('filtered');
  const [rows, setRows] = useState<CountRow[]>([]);
  const [open, setOpen] = useState(defaultOpen);
  const [loadedOnce, setLoadedOnce] = useState(defaultOpen);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const pageSize = 500;
      const all: Product[] = [];
      let offset = 0;
      let total = Infinity;
      while (offset < total) {
        const page = await api.getProductsPage({ limit: pageSize, offset });
        const items = (page.items || []) as Product[];
        all.push(...items);
        total = Number(page.total) || all.length;
        offset += items.length;
        if (!items.length) break;
      }
      setRows(
        all.map((p) => ({
          ...p,
          physicalStrips: String(p.stock ?? 0),
          physicalLoose: String(p.looseQty ?? 0),
          surplusExpiry: '',
        }))
      );
    } catch (error: unknown) {
      toast({
        title: 'Failed to load products',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!open || loadedOnce) return;
    setLoadedOnce(true);
    void load();
  }, [open, loadedOnce, load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.sku || '').toLowerCase().includes(q) ||
        (r.barcode || '').toLowerCase().includes(q)
    );
  }, [rows, search]);

  // A blank field means "not physically counted / unchanged" — it must NOT be treated as
  // an explicit "0" count (which would silently zero out that item's stock on post).
  const parsePhysical = useCallback((r: CountRow) => {
    const stripMode = isStripCapable(r);
    const systemStrips = Number(r.stock) || 0;
    const systemLoose = Number(r.looseQty) || 0;
    const stripsRaw = r.physicalStrips.trim();
    const looseRaw = r.physicalLoose.trim();
    const stripsProvided = stripsRaw !== '';
    const looseProvided = stripMode && looseRaw !== '';
    const physicalStrips = stripsProvided ? Number(stripsRaw) : systemStrips;
    const physicalLoose = looseProvided ? Number(looseRaw) : systemLoose;
    const stripsInvalid =
      stripsProvided &&
      (!Number.isFinite(physicalStrips) || !Number.isInteger(physicalStrips) || physicalStrips < 0);
    const looseInvalid =
      looseProvided &&
      (!Number.isFinite(physicalLoose) || !Number.isInteger(physicalLoose) || physicalLoose < 0);
    return {
      stripMode,
      systemStrips,
      systemLoose,
      physicalStrips,
      physicalLoose,
      invalid: stripsInvalid || looseInvalid,
    };
  }, []);

  const computeVariances = useCallback(
    (source: CountRow[]): Variance[] => {
      return source
        .map((r) => {
          const parsed = parsePhysical(r);
          if (parsed.invalid) return null;
          const stripDelta = parsed.physicalStrips - parsed.systemStrips;
          const looseDelta = parsed.stripMode ? parsed.physicalLoose - parsed.systemLoose : 0;
          if (stripDelta === 0 && looseDelta === 0) return null;
          return { product: r, stripDelta, looseDelta } satisfies Variance;
        })
        .filter(Boolean) as Variance[];
    },
    [parsePhysical]
  );

  const hasInvalidPhysical = useCallback(
    (source: CountRow[]) => source.some((r) => parsePhysical(r).invalid),
    [parsePhysical]
  );

  const filteredVariances = useMemo(
    () => computeVariances(filtered),
    [computeVariances, filtered]
  );
  const allVariances = useMemo(() => computeVariances(rows), [computeVariances, rows]);
  const variances = postScope === 'all' ? allVariances : filteredVariances;

  const missingSurplusExpiry = useMemo(() => {
    if (!showBatchExpiry) return [] as Variance[];
    return variances.filter(
      (v) =>
        (v.stripDelta > 0 || v.looseDelta > 0) && !String(v.product.surplusExpiry || '').trim()
    );
  }, [variances, showBatchExpiry]);

  const setPhysicalStrips = (id: string, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, physicalStrips: value } : r)));
  };

  const setPhysicalLoose = (id: string, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, physicalLoose: value } : r)));
  };

  const setSurplusExpiry = (id: string, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, surplusExpiry: value } : r)));
  };

  const formatSystemStock = (p: Product) => {
    const pack = resolvePackQty(p);
    if (pack && pack > 1) {
      return formatStripTabStockDisplay(p.stock, p.looseQty ?? 0, pack, p.unit || 'Strip');
    }
    return String(p.stock ?? 0);
  };

  const handlePost = async () => {
    if (!can('stockAdjust.create')) return;
    if (postingRef.current) return;
    const source = postScope === 'all' ? rows : filtered;
    if (hasInvalidPhysical(source)) {
      toast({
        title: 'Invalid physical count',
        description: 'Fix non-integer or negative values before posting.',
        variant: 'destructive',
      });
      setConfirmOpen(false);
      return;
    }
    if (!variances.length) {
      toast({ title: 'No variances to post', variant: 'destructive' });
      return;
    }
    if (missingSurplusExpiry.length) {
      toast({
        title: 'Expiry required for surplus',
        description: `Enter expiry for ${missingSurplusExpiry.length} surplus line(s) before posting.`,
        variant: 'destructive',
      });
      setConfirmOpen(false);
      return;
    }
    if (dayClosed) {
      if (!isAdmin) {
        toast({
          title: 'Day already closed',
          description: 'Posting is blocked until an admin reopens Day Close.',
          variant: 'destructive',
        });
        setConfirmOpen(false);
        return;
      }
      toast({
        title: 'Day already closed',
        description: 'Count will still post — reopen day close if this date should stay open.',
      });
    }
    postingRef.current = true;
    setPosting(true);
    setConfirmOpen(false);
    try {
      const res = (await api.createStockAdjustmentsBulk(
        variances.map(({ product, stripDelta, looseDelta }) => {
          const isSurplus = stripDelta > 0 || looseDelta > 0;
          return {
            productId: product.id,
            quantityDelta: stripDelta || 0,
            looseQtyDelta: isStripCapable(product) ? looseDelta || 0 : undefined,
            reason: 'adjustment',
            notes: 'Physical stock count',
            ...(showBatchExpiry && isSurplus && product.surplusExpiry.trim()
              ? { expiryDate: product.surplusExpiry.trim() }
              : {}),
          };
        })
      )) as { products?: { id: string; stock: number; looseQty?: number }[] };

      toast({
        title: 'Count posted',
        description: `${variances.length} adjustment(s) created.`,
      });
      await load();
      onPosted?.(res.products);
    } catch (error: unknown) {
      toast({
        title: 'Count post failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };

  const anyStripCapable = useMemo(() => filtered.some(isStripCapable), [filtered]);
  const searchActive = !!search.trim();
  const colSpan = (anyStripCapable ? 5 : 4) + (showBatchExpiry ? 1 : 0);

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="shrink-0">
      <SectionPanel
        tone="neutral"
        title={
          <CollapsibleTrigger className="flex w-full items-center gap-2 text-left [&[data-state=open]>svg.chevron]:rotate-180">
            <ChevronDown className="chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform" />
            <span>Physical Stock Count</span>
            <span className="normal-case font-normal tracking-normal text-muted-foreground/90">
              — expand to count shelf stock and post variances
            </span>
          </CollapsibleTrigger>
        }
        icon={ClipboardList}
        bodyClassName="p-0"
      >
        <CollapsibleContent className="p-3 space-y-2.5">
      {dayClosed && !hideDayBanner && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          {isAdmin
            ? 'Today is day-closed — count still posts; reopen Day Close if this date should stay open.'
            : 'Today is day-closed — posting is blocked. Ask an admin to reopen Day Close.'}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1 flex-1 min-w-[180px]">
          <Label className="text-xs font-semibold">Search</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name / SKU / barcode…"
              className="h-9 pl-9"
            />
          </div>
        </div>
        {searchActive && (
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Post scope</Label>
            <div className="flex h-9 items-center gap-2 text-xs">
              <button
                type="button"
                className={`rounded border px-2 py-1 ${
                  postScope === 'filtered' ? 'bg-primary text-primary-foreground' : 'bg-background'
                }`}
                onClick={() => setPostScope('filtered')}
              >
                Filtered ({filteredVariances.length})
              </button>
              <button
                type="button"
                className={`rounded border px-2 py-1 ${
                  postScope === 'all' ? 'bg-primary text-primary-foreground' : 'bg-background'
                }`}
                onClick={() => setPostScope('all')}
              >
                All ({allVariances.length})
              </button>
            </div>
          </div>
        )}
        {can('stockAdjust.create') && (
          <Button
            type="button"
            size="sm"
            className="h-9 font-bold"
            disabled={
              posting ||
              !variances.length ||
              (dayClosed && !isAdmin) ||
              missingSurplusExpiry.length > 0
            }
            onClick={() => setConfirmOpen(true)}
          >
            {posting ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5 mr-1" />
            )}
            Post {variances.length ? `${variances.length} variance(s)` : 'count'}
          </Button>
        )}
      </div>
      <div className="rounded-md border max-h-64 overflow-auto">
        {!loadedOnce ? (
          <div className="flex h-16 items-center justify-center text-xs text-muted-foreground">
            Open this section to load products.
          </div>
        ) : loading ? (
          <div className="flex h-24 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Item</TableHead>
                <TableHead className="h-8 text-xs text-center">System</TableHead>
                {anyStripCapable ? (
                  <TableHead className="h-8 w-20 text-xs text-center">Unit (strip/pcs)</TableHead>
                ) : (
                  <TableHead className="h-8 w-20 text-xs text-center">Physical</TableHead>
                )}
                {anyStripCapable && <LooseTableHead className="w-20" />}
                {showBatchExpiry && (
                  <TableHead className="h-8 text-xs text-center w-32">Surplus exp.</TableHead>
                )}
                <TableHead className="h-8 text-xs text-center">Var</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!filtered.length ? (
                <TableRow>
                  <TableCell
                    colSpan={colSpan}
                    className="h-16 text-center text-sm text-muted-foreground"
                  >
                    No products match.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((r) => {
                  const stripMode = isStripCapable(r);
                  const systemStrips = Number(r.stock) || 0;
                  const systemLoose = Number(r.looseQty) || 0;
                  const stripsRaw = r.physicalStrips.trim();
                  const looseRaw = r.physicalLoose.trim();
                  const stripsProvided = stripsRaw !== '';
                  const looseProvided = stripMode && looseRaw !== '';
                  const physicalStrips = stripsProvided ? Number(stripsRaw) : systemStrips;
                  const physicalLoose = looseProvided ? Number(looseRaw) : systemLoose;
                  const stripsValid =
                    !stripsProvided || (Number.isFinite(physicalStrips) && Number.isInteger(physicalStrips));
                  const looseValid =
                    !looseProvided || (Number.isFinite(physicalLoose) && Number.isInteger(physicalLoose));
                  const valid = stripsValid && looseValid;
                  const stripDelta = stripsValid ? physicalStrips - systemStrips : 0;
                  const looseDelta = stripMode && looseValid ? physicalLoose - systemLoose : 0;
                  const hasVar = stripDelta !== 0 || looseDelta !== 0;
                  const isSurplus = stripDelta > 0 || looseDelta > 0;
                  const neg = stripDelta < 0 || looseDelta < 0;
                  return (
                    <TableRow key={r.id} className="text-sm">
                      <TableCell className="py-1.5">
                        <p className="font-medium truncate max-w-[200px]">{r.name}</p>
                        <p className="text-[10px] text-muted-foreground font-mono">{r.sku}</p>
                      </TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums text-xs">
                        {formatSystemStock(r)}
                      </TableCell>
                      <TableCell className="py-1.5 w-20">
                        <Input
                          type="number"
                          step="1"
                          min={0}
                          className="mx-auto h-8 w-14 px-1 text-center tabular-nums"
                          value={r.physicalStrips}
                          onChange={(e) => setPhysicalStrips(r.id, e.target.value)}
                          disabled={!can('stockAdjust.create')}
                          aria-label={stripMode ? 'Physical unit (strip/pcs)' : 'Physical qty'}
                        />
                      </TableCell>
                      {anyStripCapable && (
                        <TableCell className="py-1.5 w-20">
                          {stripMode ? (
                            <Input
                              type="number"
                              step="1"
                              min={0}
                              className="mx-auto h-8 w-14 px-1 text-center tabular-nums"
                              value={r.physicalLoose}
                              onChange={(e) => setPhysicalLoose(r.id, e.target.value)}
                              disabled={!can('stockAdjust.create')}
                              aria-label="Physical tablets"
                            />
                          ) : (
                            <span className="block text-center text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}
                      {showBatchExpiry && (
                        <TableCell className="py-1.5">
                          {isSurplus ? (
                            <Input
                              type="date"
                              className="h-8 text-xs"
                              value={r.surplusExpiry}
                              onChange={(e) => setSurplusExpiry(r.id, e.target.value)}
                              disabled={!can('stockAdjust.create')}
                              aria-label="Surplus expiry date"
                            />
                          ) : (
                            <span className="block text-center text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell
                        className={`py-1.5 text-center font-bold tabular-nums text-xs ${
                          !valid || !hasVar
                            ? ''
                            : neg
                              ? 'text-destructive'
                              : 'text-emerald-700'
                        }`}
                      >
                        {!valid ? '—' : formatVar(stripDelta, looseDelta, stripMode)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Post physical count?</AlertDialogTitle>
            <AlertDialogDescription>
              Create {variances.length} stock adjustment
              {variances.length === 1 ? '' : 's'}
              {searchActive && postScope === 'filtered'
                ? ' for the filtered list'
                : ''}
              ? This cannot be undone except by deleting each adjustment.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={posting}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={posting} onClick={() => void handlePost()}>
              Post count
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
        </CollapsibleContent>
      </SectionPanel>
    </Collapsible>
  );
}
