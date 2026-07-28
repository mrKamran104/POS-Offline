import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { ProductUnit } from '@/types/pos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';

type Props = {
  productId: string;
  formatMoney: (n: number) => string;
  canEdit: boolean;
  onStockChange?: () => void;
};

/** In-stock IMEI list for a phone SKU. */
export function ProductUnitsPanel({ productId, formatMoney, canEdit, onStockChange }: Props) {
  const { toast } = useToast();
  const [units, setUnits] = useState<ProductUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [imei, setImei] = useState('');
  const [serial, setSerial] = useState('');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = (await api.getProductUnits(productId)) as ProductUnit[];
      setUnits(rows);
    } catch (error: unknown) {
      toast({
        title: 'Failed to load IMEIs',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [productId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async () => {
    if (!canEdit) return;
    const value = imei.trim();
    if (value.length < 8) {
      toast({ title: 'Enter a valid IMEI', variant: 'destructive' });
      return;
    }
    setAdding(true);
    try {
      await api.addProductUnit(productId, { imei: value, serial: serial.trim() || undefined });
      setImei('');
      setSerial('');
      toast({ title: 'IMEI added' });
      await load();
      onStockChange?.();
    } catch (error: unknown) {
      toast({
        title: 'Could not add IMEI',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (unit: ProductUnit) => {
    if (!canEdit || unit.status !== 'in_stock') return;
    try {
      await api.deleteProductUnit(productId, unit.id);
      toast({ title: 'IMEI removed' });
      await load();
      onStockChange?.();
    } catch (error: unknown) {
      toast({
        title: 'Could not remove IMEI',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
  };

  const inStock = units.filter((u) => u.status === 'in_stock');
  const sold = units.filter((u) => u.status === 'sold');

  return (
    <div className="rounded-md border bg-muted/20 p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          IMEI units · {inStock.length} in stock
          {sold.length ? ` · ${sold.length} sold` : ''}
        </p>
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>

      {canEdit && (
        <div className="flex flex-wrap gap-1.5 items-end">
          <div className="flex flex-col gap-0.5 min-w-[160px] flex-1">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">IMEI</span>
            <Input
              value={imei}
              onChange={(e) => setImei(e.target.value)}
              placeholder="Scan / type IMEI"
              className="h-8 font-mono text-xs"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAdd();
                }
              }}
            />
          </div>
          <div className="flex flex-col gap-0.5 min-w-[100px] w-[120px]">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">Serial</span>
            <Input
              value={serial}
              onChange={(e) => setSerial(e.target.value)}
              placeholder="Optional"
              className="h-8 text-xs"
            />
          </div>
          <Button
            type="button"
            size="sm"
            className="h-8"
            disabled={adding}
            onClick={() => void handleAdd()}
          >
            {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            <span className="ml-1">Add</span>
          </Button>
        </div>
      )}

      <div className="max-h-40 overflow-auto space-y-1">
        {!loading && units.length === 0 && (
          <p className="text-xs text-muted-foreground py-2 text-center">No IMEIs yet — add handsets here</p>
        )}
        {units.slice(0, 50).map((u) => (
          <div
            key={u.id}
            className={cn(
              'flex items-center gap-2 rounded border bg-background px-2 py-1 text-xs',
              u.status !== 'in_stock' && 'opacity-60'
            )}
          >
            <span className="font-mono font-semibold truncate flex-1">{u.imei}</span>
            {u.serial ? (
              <span className="text-muted-foreground truncate max-w-[80px]">{u.serial}</span>
            ) : null}
            <span className="tabular-nums text-muted-foreground">{formatMoney(u.costPrice)}</span>
            <Badge
              variant={u.status === 'in_stock' ? 'secondary' : 'outline'}
              className="h-5 text-[9px] shrink-0"
            >
              {u.status === 'in_stock' ? 'In stock' : u.status}
            </Badge>
            {canEdit && u.status === 'in_stock' && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-6 w-6 text-muted-foreground hover:text-destructive"
                onClick={() => void handleDelete(u)}
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
