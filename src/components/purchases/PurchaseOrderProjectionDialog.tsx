import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { usePermissions } from '@/hooks/usePermissions';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Loader2, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import type { PoProjectionGroup, PoProjectionReport, PoProjectionRow } from '@/lib/purchaseOrderProjection';

type EditableRow = PoProjectionRow & { key: string; selected: boolean };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
};

function groupKey(g: PoProjectionGroup) {
  return g.supplierId || '__none__';
}

export function PurchaseOrderProjectionDialog({ open, onOpenChange, onCreated }: Props) {
  useEnsurePOSData('suppliers');
  const { suppliers } = usePOS();
  const { can, canViewCostPrice } = usePermissions();
  const { formatAmount, timezone } = useShopLocale();
  const { toast } = useToast();

  const [lookbackDays, setLookbackDays] = useState('15');
  const [coverDays, setCoverDays] = useState('15');
  const [onlyWithSales, setOnlyWithSales] = useState(true);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [report, setReport] = useState<PoProjectionReport | null>(null);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [supplierPick, setSupplierPick] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = (await api.getPurchaseOrderProjection({
        lookbackDays: Number(lookbackDays) || 15,
        coverDays: Number(coverDays) || 15,
        onlyWithSales,
        tz: timezone,
      })) as PoProjectionReport;
      setReport(res);
      setRows(
        res.rows.map((r) => ({
          ...r,
          key: r.productId,
          selected: true,
        }))
      );
      const picks: Record<string, string> = {};
      for (const g of res.groups) {
        const k = groupKey(g);
        if (g.supplierId) picks[k] = g.supplierId;
      }
      setSupplierPick(picks);
    } catch (err) {
      toast({
        title: 'Projection failed',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
      setReport(null);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [lookbackDays, coverDays, onlyWithSales, timezone, toast]);

  useEffect(() => {
    if (open) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- use Refresh after changing days
  }, [open]);

  const rowsByGroup = useMemo(() => {
    const map = new Map<string, EditableRow[]>();
    for (const r of rows) {
      const k = r.supplierId || '__none__';
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    }
    return map;
  }, [rows]);

  const selectedGroups = useMemo(() => {
    if (!report) return [];
    return report.groups
      .map((g) => {
        const k = groupKey(g);
        const items = (rowsByGroup.get(k) || []).filter((r) => r.selected && r.suggestQty > 0);
        if (!items.length) return null;
        const supplierId = g.supplierId || supplierPick[k] || '';
        const subtotal = canViewCostPrice
          ? Math.round(items.reduce((s, r) => s + r.suggestQty * (Number(r.tradePrice) || 0), 0) * 100) /
            100
          : 0;
        return {
          key: k,
          supplierId,
          supplierName: g.supplierName,
          items,
          subtotal,
        };
      })
      .filter(Boolean) as {
      key: string;
      supplierId: string;
      supplierName: string;
      items: EditableRow[];
      subtotal: number;
    }[];
  }, [report, rowsByGroup, supplierPick, canViewCostPrice]);

  const updateQty = (key: string, suggestQty: number) => {
    setRows((prev) =>
      prev.map((r) => (r.key === key ? { ...r, suggestQty: Math.max(0, suggestQty) } : r))
    );
  };

  const toggleRow = (key: string, selected: boolean) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, selected } : r)));
  };

  const createGroupPo = async (group: (typeof selectedGroups)[number], quiet = false) => {
    if (!can('purchaseOrders.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      throw new Error('denied');
    }
    if (!group.supplierId) {
      toast({ title: 'Pick a supplier for this group', variant: 'destructive' });
      throw new Error('no supplier');
    }
    if (!quiet) setCreating(true);
    try {
      const saved = await api.createPurchaseOrder({
        supplierId: group.supplierId,
        notes: `Sales projection · ${report?.lookbackDays}d sold · ${report?.coverDays}d cover`,
        items: group.items.map((r) => ({
          productId: r.productId,
          productName: r.productName,
          sku: r.sku,
          quantity: r.suggestQty,
          tradePrice: r.tradePrice ?? 0,
          unitsPerPack: r.unitsPerPack,
        })),
      });
      if (!quiet) {
        toast({
          title: `PO ${(saved as { poNumber?: string }).poNumber || 'created'}`,
          description: `${group.items.length} line(s) · ${group.supplierName}`,
        });
        setRows((prev) =>
          prev.map((r) =>
            group.items.some((it) => it.key === r.key) ? { ...r, selected: false } : r
          )
        );
        onCreated?.();
      }
      return saved;
    } catch (err) {
      toast({ title: 'PO failed', description: getErrorMessage(err), variant: 'destructive' });
      throw err;
    } finally {
      if (!quiet) setCreating(false);
    }
  };

  const createAll = async () => {
    const ready = selectedGroups.filter((g) => g.supplierId);
    if (!ready.length) {
      toast({ title: 'No supplier-ready groups', variant: 'destructive' });
      return;
    }
    setCreating(true);
    const created: string[] = [];
    try {
      for (const g of ready) {
        await createGroupPo(g, true);
        created.push(g.supplierName);
      }
      setRows((prev) =>
        prev.map((r) => {
          const hit = ready.some((g) => g.items.some((it) => it.key === r.key));
          return hit ? { ...r, selected: false } : r;
        })
      );
      toast({ title: `${created.length} PO(s) created`, description: created.join(' · ') });
      onCreated?.();
    } catch {
      /* createGroupPo toasts errors */
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(92vh,880px)] w-[min(1100px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 space-y-1 border-b px-4 py-3 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4" />
            Build PO from sales
          </DialogTitle>
          <DialogDescription>
            Suggest qty from recent sales × cover days, minus stock and open POs. Stock/Sold are
            pieces; On PO and Suggest are packs (purchase unit). Grouped by last
            purchase supplier.
          </DialogDescription>
        </DialogHeader>

        <div className="shrink-0 grid grid-cols-2 gap-2 border-b bg-muted/20 p-3 md:grid-cols-5">
          <div className="flex flex-col gap-1">
            <Label className="text-xs">Lookback (days)</Label>
            <Input
              type="number"
              min={1}
              max={365}
              value={lookbackDays}
              onChange={(e) => setLookbackDays(e.target.value)}
              className="h-9"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs">Cover (days)</Label>
            <Input
              type="number"
              min={1}
              max={365}
              value={coverDays}
              onChange={(e) => setCoverDays(e.target.value)}
              className="h-9"
            />
          </div>
          <div className="col-span-2 flex items-end gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <Checkbox
                checked={onlyWithSales}
                onCheckedChange={(v) => setOnlyWithSales(Boolean(v))}
              />
              Only items sold in lookback
            </label>
          </div>
          <div className="flex items-end justify-end gap-2">
            <Button type="button" size="sm" variant="outline" className="h-9" disabled={loading} onClick={() => void load()}>
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Refresh'}
            </Button>
            {can('purchaseOrders.create') && selectedGroups.length > 0 && (
              <Button
                type="button"
                size="sm"
                className="h-9"
                disabled={creating || !selectedGroups.some((g) => g.supplierId)}
                onClick={() => void createAll()}
              >
                Create all ({selectedGroups.filter((g) => g.supplierId).length})
              </Button>
            )}
          </div>
        </div>

        {report && (
          <p className="shrink-0 border-b px-4 py-1.5 text-xs text-muted-foreground">
            {report.from} → {report.to} · {report.rowCount} line(s) · {report.groupCount} supplier
            group(s)
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {loading && !rows.length ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : !rows.length ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
              No projection lines — try longer lookback or turn off “only sold”.
            </div>
          ) : (
            <div className="space-y-4">
              {(report?.groups || []).map((g) => {
                const k = groupKey(g);
                const groupRows = rowsByGroup.get(k) || [];
                if (!groupRows.length) return null;
                const selected = groupRows.filter((r) => r.selected && r.suggestQty > 0);
                const supplierId = g.supplierId || supplierPick[k] || '';
                return (
                  <div key={k} className="overflow-hidden rounded-md border bg-card">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{g.supplierName}</p>
                        <p className="text-xs text-muted-foreground">
                          {selected.length} selected
                          {canViewCostPrice && selected.length
                            ? ` · ${formatAmount(
                                selected.reduce(
                                  (s, r) => s + r.suggestQty * (Number(r.tradePrice) || 0),
                                  0
                                )
                              )}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!g.supplierId && (
                          <Select
                            value={supplierPick[k] || undefined}
                            onValueChange={(v) =>
                              setSupplierPick((prev) => ({ ...prev, [k]: v }))
                            }
                          >
                            <SelectTrigger className="h-8 w-[180px]">
                              <SelectValue placeholder="Pick supplier" />
                            </SelectTrigger>
                            <SelectContent>
                              {suppliers.map((s) => (
                                <SelectItem key={s.id} value={s.id}>
                                  {s.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                        {can('purchaseOrders.create') && (
                          <Button
                            type="button"
                            size="sm"
                            className="h-8"
                            disabled={creating || !supplierId || !selected.length}
                            onClick={() =>
                              void createGroupPo({
                                key: k,
                                supplierId,
                                supplierName: g.supplierName,
                                items: selected,
                                subtotal: 0,
                              })
                            }
                          >
                            Create PO
                          </Button>
                        )}
                      </div>
                    </div>
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/30 hover:bg-muted/30">
                          <TableHead className="h-8 w-8" />
                          <TableHead className="h-8 text-xs">Item</TableHead>
                          <TableHead className="h-8 text-right text-xs" title="Pieces on hand">
                            Stock (pcs)
                          </TableHead>
                          <TableHead className="h-8 text-right text-xs" title="Pieces sold in lookback">
                            Sold (pcs)
                          </TableHead>
                          <TableHead className="h-8 text-right text-xs" title="Avg pieces / day">
                            Avg/d
                          </TableHead>
                          <TableHead className="h-8 text-right text-xs" title="Open PO remaining (packs)">
                            On PO (packs)
                          </TableHead>
                          <TableHead
                            className="h-8 text-right text-xs w-24"
                            title="Suggested order qty in packs (purchase unit)"
                          >
                            Suggest (packs)
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {groupRows.map((r) => (
                          <TableRow key={r.key} className={cn(!r.selected && 'opacity-50')}>
                            <TableCell className="py-1">
                              <Checkbox
                                checked={r.selected}
                                onCheckedChange={(v) => toggleRow(r.key, Boolean(v))}
                              />
                            </TableCell>
                            <TableCell className="py-1.5">
                              <p className="text-sm font-medium">{r.productName}</p>
                              {r.sku ? (
                                <p className="text-[10px] text-muted-foreground">{r.sku}</p>
                              ) : null}
                            </TableCell>
                            <TableCell className="py-1.5 text-right tabular-nums text-xs">
                              {r.stock}
                            </TableCell>
                            <TableCell className="py-1.5 text-right tabular-nums text-xs">
                              {r.soldInPeriod}
                            </TableCell>
                            <TableCell className="py-1.5 text-right tabular-nums text-xs">
                              {r.avgDaily}
                            </TableCell>
                            <TableCell className="py-1.5 text-right tabular-nums text-xs">
                              {r.onOrder}
                            </TableCell>
                            <TableCell className="py-1.5 text-right">
                              <Input
                                type="number"
                                min={0}
                                value={r.suggestQty}
                                onChange={(e) =>
                                  updateQty(r.key, Math.max(0, Number(e.target.value) || 0))
                                }
                                className="h-8 w-20 ml-auto text-right tabular-nums"
                              />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
