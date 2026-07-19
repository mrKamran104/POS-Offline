import { useEffect, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { api } from '@/lib/api';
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
import { ListLoadingOverlay } from '@/components/list';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { printThermalLabels, mergePrintTemplate } from '@/lib/print';
import type { Product } from '@/types/pos';

export default function Labels() {
  const { mergeProducts } = usePOS();
  const { formatMoney } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [searchLoading, setSearchLoading] = useState(true);
  /** Keeps full product details for anything ever selected, even after it scrolls out of the current search results */
  const [selectedDetails, setSelectedDetails] = useState<Map<string, Product>>(new Map());
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>(() => {
    const tpl = mergePrintTemplate(settings?.templateConfig);
    return tpl.thermal.paperWidth === '80mm' ? '80mm' : '58mm';
  });
  const requestIdRef = useRef(0);

  useEffect(() => {
    const delay = searchTerm.trim() ? 220 : 0;
    const handle = window.setTimeout(async () => {
      const reqId = ++requestIdRef.current;
      setSearchLoading(true);
      try {
        const page = await api.getProductsPage({
          q: searchTerm.trim() || undefined,
          limit: 100,
          offset: 0,
        });
        if (reqId !== requestIdRef.current) return;
        const items = page.items as Product[];
        setResults(items);
        mergeProducts(items);
      } catch {
        if (reqId === requestIdRef.current) setResults([]);
      } finally {
        if (reqId === requestIdRef.current) setSearchLoading(false);
      }
    }, delay);
    return () => window.clearTimeout(handle);
  }, [searchTerm, mergeProducts]);

  const toggle = (product: Product) => {
    setSelectedDetails((prev) => {
      const next = new Map(prev);
      if (next.has(product.id)) next.delete(product.id);
      else next.set(product.id, product);
      return next;
    });
  };

  const toggleAllVisible = (on: boolean) => {
    setSelectedDetails((prev) => {
      const next = new Map(prev);
      for (const p of results) {
        if (on) next.set(p.id, p);
        else next.delete(p.id);
      }
      return next;
    });
  };

  const handlePrint = () => {
    const items = [...selectedDetails.values()].map((p) => ({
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

  const allVisibleSelected = results.length > 0 && results.every((p) => selectedDetails.has(p.id));

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Barcode Labels"
        icon={Tags}
        subtitle="Select items · Print thermal labels"
        actions={
          <>
          <Badge variant="secondary" className="h-8 px-3 tabular-nums">
            {selectedDetails.size} selected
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
          </>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
            <Tags className="h-3.5 w-3.5" />
            Products{searchLoading ? ' · Searching…' : ` · ${results.length}`}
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
        <div className="min-h-0 flex-1 overflow-auto divide-y relative">
          {searchLoading && <ListLoadingOverlay />}
          {results.length === 0 && !searchLoading ? (
            <p className="text-center text-sm text-muted-foreground py-12">No products match.</p>
          ) : (
            results.map((p) => (
              <label
                key={p.id}
                className="flex items-center gap-3 px-3 py-2 hover:bg-muted/40 cursor-pointer text-sm"
              >
                <Checkbox checked={selectedDetails.has(p.id)} onCheckedChange={() => toggle(p)} />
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
