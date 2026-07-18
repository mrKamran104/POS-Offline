import { useMemo, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Search, Printer, Tags } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { printThermalLabels, mergePrintTemplate } from '@/lib/print';

export default function Labels() {
  const { products } = usePOS();
  const { formatMoney } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>(() => {
    const tpl = mergePrintTemplate(settings?.templateConfig);
    return tpl.thermal.paperWidth === '80mm' ? '80mm' : '58mm';
  });

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return products
      .filter(
        (p) =>
          !term ||
          p.name.toLowerCase().includes(term) ||
          p.sku.toLowerCase().includes(term) ||
          (p.barcode || '').toLowerCase().includes(term)
      )
      .slice(0, 200);
  }, [products, searchTerm]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = (on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of filtered) {
        if (on) next.add(p.id);
        else next.delete(p.id);
      }
      return next;
    });
  };

  const handlePrint = () => {
    const items = products
      .filter((p) => selected.has(p.id))
      .map((p) => ({
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        priceLabel: formatMoney(p.sellingPrice),
      }));
    if (items.length === 0) {
      toast({ title: 'Select at least one product', variant: 'destructive' });
      return;
    }
    printThermalLabels(items, settings?.companyName?.trim() || 'Payilo POS', paperWidth);
  };

  const allVisibleSelected = filtered.length > 0 && filtered.every((p) => selected.has(p.id));

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 min-h-0">
      <div className="flex flex-col gap-2 border-b pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg md:text-xl font-bold leading-tight">Barcode Labels</h1>
          <p className="text-[11px] text-muted-foreground">Select items · Print thermal labels</p>
        </div>
        <div className="flex flex-wrap gap-1.5 items-center">
          <Badge variant="secondary" className="h-8 px-3 tabular-nums">
            {selected.size} selected
          </Badge>
          <Select value={paperWidth} onValueChange={(v) => setPaperWidth(v as '58mm' | '80mm')}>
            <SelectTrigger className="h-8 w-[100px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="58mm">58mm</SelectItem>
              <SelectItem value="80mm">80mm</SelectItem>
            </SelectContent>
          </Select>
          <Button type="button" size="sm" className="h-8 font-bold" onClick={handlePrint}>
            <Printer className="h-3.5 w-3.5 mr-1" />
            Print Labels
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
            <Tags className="h-3.5 w-3.5" />
            Products
          </span>
          <div className="flex gap-2 items-center w-full sm:w-auto">
            <label className="flex items-center gap-1.5 text-xs shrink-0">
              <Checkbox checked={allVisibleSelected} onCheckedChange={(v) => toggleAllVisible(!!v)} />
              Select visible
            </label>
            <div className="relative flex-1 sm:w-64">
              <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search…"
                className="h-7 pl-7 text-xs"
              />
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto divide-y">
          {filtered.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground py-12">No products match.</p>
          ) : (
            filtered.map((p) => (
              <label
                key={p.id}
                className="flex items-center gap-3 px-3 py-2 hover:bg-muted/40 cursor-pointer text-sm"
              >
                <Checkbox checked={selected.has(p.id)} onCheckedChange={() => toggle(p.id)} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">{p.name}</div>
                  <div className="text-[10px] text-muted-foreground font-mono">
                    {p.barcode || p.sku}
                  </div>
                </div>
                <span className="tabular-nums font-semibold shrink-0">{formatMoney(p.sellingPrice)}</span>
              </label>
            ))
          )}
        </div>
      </div>
    </PageShell>
  );
}
