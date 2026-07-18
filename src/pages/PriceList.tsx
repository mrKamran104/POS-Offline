import { useEffect, useMemo, useRef, useState } from 'react';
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
import { Search, Save, Loader2, ListOrdered } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { cn } from '@/lib/utils';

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

export default function PriceList() {
  const { products, refreshData } = usePOS();
  const { can, canViewCostPrice } = usePermissions();
  const { formatMoney } = useShopLocale();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [rows, setRows] = useState<EditRow[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setRows(
      products.map((p) => ({
        productId: p.id,
        name: p.name,
        sku: p.sku,
        costPrice: String(p.costPrice ?? 0),
        sellingPrice: String(p.sellingPrice ?? 0),
        wholesalePrice: String(p.wholesalePrice ?? 0),
        origCost: p.costPrice ?? 0,
        origSell: p.sellingPrice ?? 0,
        origWholesale: p.wholesalePrice ?? 0,
      }))
    );
  }, [products]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return rows.filter(
      (r) =>
        !term ||
        r.name.toLowerCase().includes(term) ||
        r.sku.toLowerCase().includes(term)
    );
  }, [rows, searchTerm]);

  const dirty = useMemo(
    () =>
      rows.filter((r) => {
        const cost = parseFloat(r.costPrice) || 0;
        const sell = parseFloat(r.sellingPrice) || 0;
        const whole = parseFloat(r.wholesalePrice) || 0;
        return (
          Math.abs(cost - r.origCost) > 0.0001 ||
          Math.abs(sell - r.origSell) > 0.0001 ||
          Math.abs(whole - r.origWholesale) > 0.0001
        );
      }),
    [rows]
  );

  const updateCell = (productId: string, field: keyof EditRow, value: string) => {
    setRows((prev) => prev.map((r) => (r.productId === productId ? { ...r, [field]: value } : r)));
  };

  const handleSave = async () => {
    if (!can('priceList.update')) return;
    if (dirty.length === 0) {
      toast({ title: 'No price changes' });
      return;
    }
    setSaving(true);
    try {
      const updates = dirty.map((r) => ({
        productId: r.productId,
        ...(canViewCostPrice ? { costPrice: parseFloat(r.costPrice) || 0 } : {}),
        sellingPrice: parseFloat(r.sellingPrice) || 0,
        wholesalePrice: parseFloat(r.wholesalePrice) || 0,
      }));
      const result = await api.updatePriceList(updates);
      toast({ title: result?.message || `Updated ${updates.length} item(s)` });
      await refreshData();
    } catch (error: unknown) {
      toast({
        title: 'Save failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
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
  }, [saving, dirty.length]);

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 !pb-0 min-h-0">
      <div className="flex flex-col gap-2 border-b pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg md:text-xl font-bold leading-tight">Price List</h1>
          <p className="text-[11px] text-muted-foreground">Bulk update cost · Retail · Wholesale</p>
        </div>
        <div className="flex flex-wrap gap-1.5 items-center">
          <Badge variant="secondary" className="h-8 px-3 tabular-nums">
            {dirty.length} changed
          </Badge>
          {can('priceList.update') && (
            <Button
              type="button"
              size="sm"
              className="h-8 font-bold"
              disabled={saving || dirty.length === 0}
              onClick={() => void handleSave()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
              Save Prices
            </Button>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
            <ListOrdered className="h-3.5 w-3.5" />
            Items · {filtered.length}
          </span>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search…"
              className="h-7 pl-7 text-xs"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Item</TableHead>
                {canViewCostPrice && (
                  <TableHead className="h-8 text-xs text-right w-28">Cost</TableHead>
                )}
                <TableHead className="h-8 text-xs text-right w-28">Selling</TableHead>
                <TableHead className="h-8 text-xs text-right w-28">Wholesale</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-20 text-center text-sm text-muted-foreground">
                    No products.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((r) => {
                  const isDirty =
                    Math.abs((parseFloat(r.costPrice) || 0) - r.origCost) > 0.0001 ||
                    Math.abs((parseFloat(r.sellingPrice) || 0) - r.origSell) > 0.0001 ||
                    Math.abs((parseFloat(r.wholesalePrice) || 0) - r.origWholesale) > 0.0001;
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
                      <TableCell className="py-1.5">
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={r.wholesalePrice}
                          onChange={(e) => updateCell(r.productId, 'wholesalePrice', e.target.value)}
                          className="h-7 text-right"
                          disabled={!can('priceList.update')}
                          title={`Was ${formatMoney(r.origWholesale)}`}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <HotkeyBar hint="Price List">
        <Hotkey keys="F2" label="Search" />
        <Hotkey keys="F9" label="Save Prices" />
      </HotkeyBar>
    </PageShell>
  );
}
