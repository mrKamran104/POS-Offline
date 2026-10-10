import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';
import type { Product } from '@/types/pos';
import { Loader2 } from 'lucide-react';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (product: Product) => void;
  isPharmacy?: boolean;
};

/** Lightweight catalog create from POS — stock still via Purchase / Adjust. */
export function QuickNewProductDialog({ open, onOpenChange, onCreated, isPharmacy }: Props) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [unitsPerPack, setUnitsPerPack] = useState('10');
  const [trade, setTrade] = useState('');
  const [retail, setRetail] = useState('');
  const [saving, setSaving] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;

  const reset = () => {
    setName('');
    setSku('');
    setUnitsPerPack('10');
    setTrade('');
    setRetail('');
  };

  const closeAndReset = () => {
    onOpenChange(false);
    window.setTimeout(() => {
      if (!openRef.current) reset();
    }, 220);
  };

  const handleSave = async () => {
    const n = name.trim();
    const code = (sku.trim() || n.slice(0, 12).replace(/\s+/g, '').toUpperCase()).toUpperCase();
    if (!n || !code) {
      toast({ title: 'Name required', variant: 'destructive' });
      return;
    }
    const pack = Math.floor(Number(unitsPerPack) || 0);
    const sell = Number(retail) || 0;
    if (sell < 0) {
      toast({ title: 'Retail cannot be negative', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const created = (await api.createProduct({
        name: n,
        sku: code,
        unit: isPharmacy && pack > 1 ? 'Pack' : 'Pcs',
        unitsPerPack: pack > 1 ? pack : 0,
        packSize: pack > 1 ? `${pack}'s` : '',
        costPrice: Math.max(0, Number(trade) || 0),
        sellingPrice: sell,
      })) as Product;
      toast({
        title: 'Item saved',
        description: 'Add stock via Purchases or Stock Adjust (Opening).',
      });
      onCreated(created);
      closeAndReset();
    } catch (error: unknown) {
      toast({ title: 'Save failed', description: getErrorMessage(error), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) closeAndReset();
        else onOpenChange(true);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New item</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 py-1">
          <div className="space-y-1">
            <Label className="text-xs">{isPharmacy ? 'Medicine name' : 'Item name'}</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-9"
              placeholder="Name"
              autoFocus
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Item code</Label>
              <Input
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                className="h-9 font-mono"
                placeholder="Auto if blank"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Pieces / pack</Label>
              <Input
                type="number"
                min={0}
                value={unitsPerPack}
                onChange={(e) => setUnitsPerPack(e.target.value)}
                className="h-9"
                placeholder="0 = plain pcs"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Trade</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={trade}
                onChange={(e) => setTrade(e.target.value)}
                className="h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{isPharmacy ? 'MRP' : 'Retail'}</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={retail}
                onChange={(e) => setRetail(e.target.value)}
                className="h-9"
              />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Catalog only — opening stock via Purchases or Stock Adjust.
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={closeAndReset} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
