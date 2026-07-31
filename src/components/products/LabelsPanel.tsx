import { useEffect, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Search, Eye, Tags, Settings2 } from 'lucide-react';
import { ListLoadingOverlay } from '@/components/list';
import { useToast } from '@/hooks/use-toast';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import {
  buildThermalLabelsHtml,
  mergePrintTemplate,
  type ThermalLabelItem,
} from '@/lib/print';
import { cn } from '@/lib/utils';
import { isProductOutOfStock } from '@/lib/looseStock';
import type { Product, ProductBatch } from '@/types/pos';
import { getEditionShopFallback } from '@/lib/branding';

function formatExpiryLabel(expiryDate?: string | null): string {
  if (!expiryDate) return '';
  const key = String(expiryDate).slice(0, 10);
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return key;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
}

function SegmentedToggle<T extends string | boolean>({
  ariaLabel,
  value,
  options,
  onChange,
  className,
}: {
  ariaLabel: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex h-7 shrink-0 overflow-hidden rounded-md border border-input bg-background',
        className
      )}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((opt, i) => (
        <button
          key={String(opt.label)}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            'h-full flex-1 min-w-[3.25rem] px-2.5 text-xs font-medium tabular-nums transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
            i > 0 && 'border-l border-input',
            value === opt.value
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/** Shelf label picker — batch/expiry when enabled; pharmacy shows generic + MRP. */
export function LabelsPanel() {
  const { mergeProducts } = usePOS();
  const { formatMoney, showBatchExpiry, shopType } = useShopLocale();
  const isPharmacy = shopType === 'pharmacy';
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [searchLoading, setSearchLoading] = useState(true);
  const [selectedDetails, setSelectedDetails] = useState<Map<string, Product>>(new Map());
  const [includeGeneric, setIncludeGeneric] = useState(true);
  const [includeBatchExpiry, setIncludeBatchExpiry] = useState(true);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [copies, setCopies] = useState(1);
  const [printing, setPrinting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>(() => {
    const tpl = mergePrintTemplate(settings?.templateConfig);
    return tpl.thermal.paperWidth === '80mm' ? '80mm' : '58mm';
  });
  const paperWidthSyncedRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    setIncludeBatchExpiry(showBatchExpiry);
  }, [showBatchExpiry]);

  // Print settings load asynchronously after mount — the useState initializer above
  // only ran with whatever was available at first render (often nothing yet). Sync
  // once when settings actually arrive so the default reflects the saved template.
  useEffect(() => {
    if (paperWidthSyncedRef.current || !settings) return;
    paperWidthSyncedRef.current = true;
    const tpl = mergePrintTemplate(settings.templateConfig);
    setPaperWidth(tpl.thermal.paperWidth === '80mm' ? '80mm' : '58mm');
  }, [settings]);

  useEffect(() => {
    const delay = searchTerm.trim() ? 220 : 0;
    const handle = window.setTimeout(async () => {
      const reqId = ++requestIdRef.current;
      setSearchLoading(true);
      try {
        const page = await api.getProductsPage({
          q: searchTerm.trim() || undefined,
          limit: 200,
          offset: 0,
        });
        if (reqId !== requestIdRef.current) return;
        const items = page.items as Product[];
        setResults(items);
        mergeProducts(items);
        setSelectedDetails((prev) => {
          if (prev.size === 0) return prev;
          const next = new Map(prev);
          for (const p of items) {
            if (next.has(p.id)) next.set(p.id, p);
          }
          return next;
        });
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

  const visibleResults = inStockOnly
    ? results.filter((p) => !isProductOutOfStock(p))
    : results;

  const toggleAllVisible = (on: boolean) => {
    setSelectedDetails((prev) => {
      const next = new Map(prev);
      for (const p of visibleResults) {
        if (on) next.set(p.id, p);
        else next.delete(p.id);
      }
      return next;
    });
  };

  const buildLabelItems = async (products: Product[]): Promise<ThermalLabelItem[]> => {
    const out: ThermalLabelItem[] = [];
    for (const p of products) {
      let fresh = p;
      try {
        fresh = (await api.getProduct(p.id)) as Product;
      } catch {
        /* use cached */
      }
      const base = {
        name: fresh.name,
        sku: fresh.sku,
        barcode: fresh.barcode,
        packSize: fresh.packSize || undefined,
        priceLabel: isPharmacy
          ? `MRP ${formatMoney(fresh.sellingPrice)}`
          : formatMoney(fresh.sellingPrice),
        genericName:
          isPharmacy && includeGeneric && fresh.genericName ? fresh.genericName : undefined,
      };

      if (showBatchExpiry && includeBatchExpiry) {
        let batches: ProductBatch[] = [];
        try {
          batches = (await api.getProductBatches(fresh.id)) as ProductBatch[];
        } catch {
          batches = [];
        }
        const active = batches.filter(
          (b) => (Number(b.quantity) || 0) > 0 || (Number(b.looseQty) || 0) > 0
        );
        if (active.length) {
          for (const b of active) {
            out.push({
              ...base,
              batchNo: b.batchNo || undefined,
              expiryLabel: b.expiryDate ? formatExpiryLabel(b.expiryDate) : undefined,
            });
          }
          continue;
        }
        if (fresh.batchNo || fresh.expiryDate) {
          out.push({
            ...base,
            batchNo: fresh.batchNo || undefined,
            expiryLabel: fresh.expiryDate ? formatExpiryLabel(fresh.expiryDate) : undefined,
          });
          continue;
        }
      }

      out.push(base);
    }
    return out;
  };

  const handlePreview = async () => {
    const products = [...selectedDetails.values()];
    if (products.length === 0) {
      toast({ title: 'Select at least one product', variant: 'destructive' });
      return;
    }
    const n = Math.max(1, Math.min(99, Math.floor(copies) || 1));
    setPrinting(true);
    try {
      const items = await buildLabelItems(products);
      const expanded = items.flatMap((item) => Array.from({ length: n }, () => item));
      setPreviewHtml(
        buildThermalLabelsHtml(
          expanded,
          settings?.companyName?.trim() || getEditionShopFallback(shopType),
          paperWidth
        )
      );
      setPreviewOpen(true);
    } catch {
      toast({ title: 'Could not prepare labels', variant: 'destructive' });
    } finally {
      setPrinting(false);
    }
  };

  const allVisibleSelected =
    visibleResults.length > 0 && visibleResults.every((p) => selectedDetails.has(p.id));
  const activeOptionCount =
    (inStockOnly ? 1 : 0) +
    (showBatchExpiry && includeBatchExpiry ? 1 : 0) +
    (isPharmacy && includeGeneric ? 1 : 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
      <div className="border-b bg-muted/50 px-3 py-1.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold uppercase text-muted-foreground">
          <Tags className="h-3.5 w-3.5" />
          <span>Shelf Labels</span>
          <Badge variant="secondary" className="ml-1 h-5 px-1.5 normal-case font-normal tabular-nums">
            {searchLoading ? 'Searching…' : `${visibleResults.length} items`}
          </Badge>
          <Badge variant="secondary" className="ml-1 normal-case font-normal tabular-nums">
            {selectedDetails.size} selected
          </Badge>
        </div>
        <div className="flex flex-wrap gap-1.5 items-center w-full sm:w-auto">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            disabled={visibleResults.length === 0}
            onClick={() => toggleAllVisible(!allVisibleSelected)}
          >
            {allVisibleSelected ? 'Clear' : 'Select all'}
          </Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs gap-1">
                <Settings2 className="h-3.5 w-3.5" />
                Options
                {activeOptionCount > 0 && (
                  <Badge variant="secondary" className="h-4 px-1 text-[10px] tabular-nums">
                    {activeOptionCount}
                  </Badge>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 space-y-3 p-3">
              <div className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Show products
                </p>
                <label className="flex items-start gap-2 text-sm cursor-pointer">
                  <Checkbox
                    checked={inStockOnly}
                    onCheckedChange={(v) => setInStockOnly(!!v)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium">In stock only</span>
                    <span className="block text-[11px] text-muted-foreground">
                      Hide out-of-stock items
                    </span>
                  </span>
                </label>
              </div>
              {(showBatchExpiry || isPharmacy) && (
                <div className="space-y-3 border-t border-border pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    On each label
                  </p>
                  {showBatchExpiry && (
                    <label className="flex items-start gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={includeBatchExpiry}
                        onCheckedChange={(v) => setIncludeBatchExpiry(!!v)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-medium">Batch & expiry</span>
                        <span className="block text-[11px] text-muted-foreground">
                          Print batch / exp when available
                        </span>
                      </span>
                    </label>
                  )}
                  {isPharmacy && (
                    <label className="flex items-start gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={includeGeneric}
                        onCheckedChange={(v) => setIncludeGeneric(!!v)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-medium">Generic name</span>
                        <span className="block text-[11px] text-muted-foreground">
                          Show generic under product name
                        </span>
                      </span>
                    </label>
                  )}
                </div>
              )}
            </PopoverContent>
          </Popover>
          <label className="flex items-center gap-1 text-xs shrink-0">
            Copies
            <Input
              type="number"
              min={1}
              max={99}
              value={copies}
              onChange={(e) => setCopies(Math.max(1, Math.min(99, parseInt(e.target.value, 10) || 1)))}
              className="h-7 w-14 text-center px-1"
            />
          </label>
          <div className="relative flex-1 sm:w-48">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search…"
              className="h-7 pl-7 text-xs"
            />
          </div>
          <SegmentedToggle
            ariaLabel="Thermal paper width"
            value={paperWidth}
            onChange={setPaperWidth}
            options={[
              { value: '58mm', label: '58mm' },
              { value: '80mm', label: '80mm' },
            ]}
          />
          <Button
            type="button"
            size="sm"
            className="h-7"
            disabled={printing || selectedDetails.size === 0}
            onClick={() => void handlePreview()}
          >
            <Eye className="h-3.5 w-3.5 mr-1" />
            Preview
          </Button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-auto">
        {searchLoading && <ListLoadingOverlay />}
        <div className="divide-y">
          {visibleResults.map((p) => {
            const on = selectedDetails.has(p.id);
            return (
              <label
                key={p.id}
                className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted/40 cursor-pointer"
              >
                <Checkbox checked={on} onCheckedChange={() => toggle(p)} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">{p.name}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {p.sku}
                    {p.packSize ? ` · ${p.packSize}` : ''}
                    {p.barcode ? ` · ${p.barcode}` : ''}
                  </p>
                </div>
                <span className="text-xs tabular-nums shrink-0">{formatMoney(p.sellingPrice)}</span>
              </label>
            );
          })}
          {!searchLoading && visibleResults.length === 0 && (
            <p className="text-center text-sm text-muted-foreground py-12">
              {inStockOnly && results.length > 0 ? 'No in-stock items' : 'No items found'}
            </p>
          )}
        </div>
      </div>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Shelf Labels"
        html={previewHtml}
        variant="thermal"
        paperWidth={paperWidth}
      />
    </div>
  );
}
