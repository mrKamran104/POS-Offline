import { useEffect, useRef, useState } from 'react';
import type { Product, ProductUnit } from '@/types/pos';
import { api } from '@/lib/api';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { getErrorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';

type Props = {
  open: boolean;
  product: Product | null;
  onOpenChange: (open: boolean) => void;
  onPick: (unit: ProductUnit) => void;
};

/** Pick / scan an in-stock IMEI for a phone line. */
export function ImeiPickDialog({ open, product, onOpenChange, onPick }: Props) {
  const [imei, setImei] = useState('');
  const [units, setUnits] = useState<ProductUnit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !product) return;
    setImei('');
    setError('');
    setLoading(true);
    void api
      .getProductUnits(product.id, 'in_stock')
      .then((rows) => setUnits(rows as ProductUnit[]))
      .catch((err: unknown) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
    const t = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(t);
  }, [open, product]);

  const submitImei = () => {
    const key = imei.trim().replace(/\s+/g, '').toUpperCase();
    if (!key) {
      setError('Enter or scan IMEI');
      return;
    }
    const match = units.find((u) => u.imei === key);
    if (match) {
      onPick(match);
      onOpenChange(false);
      return;
    }
    setError(`IMEI ${key} not in stock for this model`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-0 gap-0 overflow-hidden">
        <DialogHeader className="border-b bg-muted/40 px-4 py-2.5">
          <DialogTitle className="text-base">
            Select IMEI — {product?.name || 'Phone'}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 p-4">
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Scan / type IMEI</Label>
            <Input
              ref={inputRef}
              value={imei}
              onChange={(e) => {
                setImei(e.target.value);
                setError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitImei();
                }
              }}
              className="h-10 font-mono"
              placeholder="IMEI"
              autoComplete="off"
            />
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>
          <div className="max-h-48 overflow-auto rounded border">
            {loading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : units.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No IMEIs in stock</p>
            ) : (
              units.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className={cn(
                    'w-full border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-primary/10',
                    'font-mono'
                  )}
                  onClick={() => {
                    onPick(u);
                    onOpenChange(false);
                  }}
                >
                  {u.imei}
                  {u.serial ? (
                    <span className="ml-2 text-[10px] text-muted-foreground font-sans">
                      {u.serial}
                    </span>
                  ) : null}
                </button>
              ))
            )}
          </div>
        </div>
        <DialogFooter className="border-t px-4 py-2.5">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={submitImei}>
            Use IMEI
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
