import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { AppSelect } from '@/components/AppSelect';
import { Download, FileUp, Loader2, Trash2, Upload } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePermissions } from '@/hooks/usePermissions';
import { downloadCsv } from '@/lib/csvExport';
import { parseCsvText } from '@/lib/csvParse';
import {
  buildCsvImportChunks,
  countNonEmptyDataRows,
  CSV_IMPORT_CHUNK_SIZE,
} from '@/lib/csvImportChunks';
import { getErrorMessage } from '@/lib/errors';

const TEMPLATE_COLUMNS_BASE = [
  { key: 'name', label: 'Name' },
  { key: 'genericName', label: 'Generic Name' },
  { key: 'company', label: 'Company' },
  { key: 'packSize', label: 'Pack Size' },
  { key: 'unitsPerPack', label: 'Pieces per Pack' },
  { key: 'unit', label: 'Unit' },
  { key: 'sku', label: 'SKU' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'barcodeAlt', label: 'Barcode Alt' },
  { key: 'category', label: 'Category' },
  { key: 'location', label: 'Location' },
  { key: 'costPrice', label: 'Trade Price' },
  { key: 'sellingPrice', label: 'Retail' },
  { key: 'wholesalePrice', label: 'Wholesale' },
  { key: 'reorderLevel', label: 'Reorder Level' },
] as const;

function templateColumns(edition: 'pharmacy' | 'general') {
  return TEMPLATE_COLUMNS_BASE.map((col) => {
    if (col.key === 'company') {
      return { ...col, label: edition === 'pharmacy' ? 'Manufacturer' : 'Company / Brand' };
    }
    if (col.key === 'sellingPrice') {
      return { ...col, label: edition === 'pharmacy' ? 'Retail / MRP' : 'Retail' };
    }
    if (col.key === 'genericName') {
      return { ...col, label: edition === 'pharmacy' ? 'Generic Name' : 'Alt Name / Generic' };
    }
    return { ...col };
  });
}

const PHARMACY_STARTER_ROWS = [
  {
    name: 'Panadol 500mg Tab',
    genericName: 'Paracetamol',
    company: 'GSK',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Pack',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 18,
    sellingPrice: 25,
    wholesalePrice: 22,
    reorderLevel: '',
  },
  {
    name: 'Brufen 400mg Tab',
    genericName: 'Ibuprofen',
    company: 'Abbott',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Pack',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 45,
    sellingPrice: 65,
    wholesalePrice: 58,
    reorderLevel: '',
  },
  {
    name: 'Rigix 10mg Tab',
    genericName: 'Cetirizine',
    company: 'Merck',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Pack',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 35,
    sellingPrice: 50,
    wholesalePrice: 45,
    reorderLevel: '',
  },
  {
    name: 'Gravinate Tab',
    genericName: 'Dimenhydrinate',
    company: 'Hilton',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Pack',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 28,
    sellingPrice: 40,
    wholesalePrice: 36,
    reorderLevel: '',
  },
  {
    name: 'Arinac Tab',
    genericName: 'Ibuprofen + Pseudoephedrine',
    company: 'Abbott',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Pack',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 55,
    sellingPrice: 75,
    wholesalePrice: 68,
    reorderLevel: '',
  },
  {
    name: 'Disprin Tab',
    genericName: 'Aspirin',
    company: 'Reckitt',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Pack',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 22,
    sellingPrice: 32,
    wholesalePrice: 28,
    reorderLevel: '',
  },
  {
    name: 'Nexum 40mg Cap',
    genericName: 'Esomeprazole',
    company: 'Getz Pharma',
    packSize: "14's",
    unitsPerPack: 14,
    unit: 'Pack',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 280,
    sellingPrice: 380,
    wholesalePrice: 340,
    reorderLevel: '',
  },
  {
    name: 'Enterogermina 5ml',
    genericName: 'Probiotic',
    company: 'Sanofi',
    packSize: '5ml',
    unitsPerPack: '',
    unit: 'Bottle',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 420,
    sellingPrice: 550,
    wholesalePrice: 500,
    reorderLevel: '',
  },
  {
    name: 'Hydryllin DM Syrup',
    genericName: 'Dextromethorphan',
    company: 'Searle',
    packSize: '120ml',
    unitsPerPack: '',
    unit: 'Bottle',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 95,
    sellingPrice: 130,
    wholesalePrice: 115,
    reorderLevel: '',
  },
  {
    name: 'Calpol Syrup',
    genericName: 'Paracetamol',
    company: 'GSK',
    packSize: '60ml',
    unitsPerPack: '',
    unit: 'Bottle',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 85,
    sellingPrice: 115,
    wholesalePrice: 100,
    reorderLevel: '',
  },
];

const GENERAL_STARTER_ROWS = [
  {
    name: 'Basmati Rice 5kg',
    genericName: '',
    company: '',
    packSize: '5kg',
    unitsPerPack: '',
    unit: 'Bag',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Grocery',
    costPrice: 900,
    sellingPrice: 1100,
    wholesalePrice: 1000,
    reorderLevel: '',
  },
  {
    name: 'Cooking Oil 1L',
    genericName: '',
    company: '',
    packSize: '1L',
    unitsPerPack: '',
    unit: 'Bottle',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Grocery',
    costPrice: 420,
    sellingPrice: 480,
    wholesalePrice: 450,
    reorderLevel: '',
  },
  {
    name: 'Dish Wash Liquid 500ml',
    genericName: '',
    company: '',
    packSize: '500ml',
    unitsPerPack: '',
    unit: 'Bottle',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Household',
    costPrice: 180,
    sellingPrice: 250,
    wholesalePrice: 220,
    reorderLevel: '',
  },
  {
    name: 'Tea Pack 900g',
    genericName: '',
    company: '',
    packSize: '900g',
    unitsPerPack: '',
    unit: 'Box',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Grocery',
    costPrice: 650,
    sellingPrice: 780,
    wholesalePrice: 720,
    reorderLevel: '',
  },
];

type ImportMode = 'upsert' | 'create';

type PreviewRow = Record<string, string | number>;

function normalizeHeader(h: string) {
  return h
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function gridToPreviewRows(grid: string[][]): PreviewRow[] {
  if (grid.length < 2) return [];
  const headers = grid[0].map((h) => normalizeHeader(h));
  const idx = (names: string[]) => {
    for (const n of names) {
      const i = headers.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const col = {
    name: idx(['name', 'item name', 'product name', 'medicine']),
    genericName: idx(['generic name', 'generic', 'salt']),
    company: idx(['manufacturer', 'company', 'mfg']),
    packSize: idx(['pack size', 'pack']),
    unitsPerPack: idx([
      'pieces per pack',
      'tablets per strip',
      'units per pack',
      'tabs per strip',
      'pack qty',
    ]),
    unit: idx(['unit', 'uom']),
    sku: idx(['sku', 'item code', 'code']),
    barcode: idx(['barcode']),
    category: idx(['category']),
    location: idx(['location', 'shelf', 'rack', 'bin']),
    costPrice: idx(['trade price', 'cost price', 'trade', 'cost']),
    sellingPrice: idx(['retail / mrp', 'retail/mrp', 'retail', 'mrp', 'selling price', 'price']),
    wholesalePrice: idx(['wholesale', 'wholesale price']),
  };

  const rows: PreviewRow[] = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r];
    if (!cells.some((c) => String(c).trim())) continue;
    const pick = (i: number) => (i >= 0 ? String(cells[i] ?? '').trim() : '');
    rows.push({
      name: pick(col.name),
      genericName: pick(col.genericName),
      company: pick(col.company),
      packSize: pick(col.packSize),
      unitsPerPack: pick(col.unitsPerPack),
      unit: pick(col.unit) || 'Pcs',
      sku: pick(col.sku),
      barcode: pick(col.barcode),
      category: pick(col.category),
      location: pick(col.location),
      costPrice: pick(col.costPrice),
      sellingPrice: pick(col.sellingPrice),
      wholesalePrice: pick(col.wholesalePrice),
    });
  }
  return rows;
}

function importEdition(shopType: string): 'pharmacy' | 'general' {
  if (shopType === 'pharmacy') return 'pharmacy';
  return 'general';
}

export function ProductImportPanel() {
  const { shopType } = useShopLocale();
  const edition = importEdition(shopType);
  const isPharmacy = edition === 'pharmacy';
  const { toast } = useToast();
  const { can, isAdmin } = usePermissions();
  const canClearCatalog = isAdmin && can('products.delete');
  const fileRef = useRef<HTMLInputElement>(null);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [mode, setMode] = useState<ImportMode>('upsert');
  const [importing, setImporting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearConfirm, setClearConfirm] = useState('');
  const [clearOpen, setClearOpen] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    processed: number;
    total: number;
    chunk: number;
    chunks: number;
    created: number;
    updated: number;
    skipped: number;
    errors: number;
  } | null>(null);
  const [lastResult, setLastResult] = useState<{
    created: number;
    updated: number;
    skipped: number;
    errors: { rowNum: number; message: string }[];
  } | null>(null);
  const cancelImportRef = useRef(false);

  const columns = templateColumns(edition);
  const starterRows = isPharmacy ? PHARMACY_STARTER_ROWS : GENERAL_STARTER_ROWS;
  const previewRows = useMemo(
    () => (csvText ? gridToPreviewRows(parseCsvText(csvText.replace(/^\uFEFF/, ''))) : []),
    [csvText]
  );
  const dataRowCount = previewRows.length;

  useEffect(() => {
    if (!importing) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [importing]);

  const handleFile = async (file: File) => {
    const text = await file.text();
    setCsvText(text);
    setFileName(file.name);
    setLastResult(null);
  };

  const downloadTemplate = (withSamples: boolean) => {
    const fileBase = isPharmacy ? 'medicine-import' : 'item-import';
    downloadCsv(
      withSamples ? `${fileBase}-starter.csv` : `${fileBase}-template.csv`,
      columns,
      withSamples ? starterRows : []
    );
    toast({
      title: withSamples ? 'Starter list downloaded' : 'Template downloaded',
      description: 'Fill in Excel and import back as CSV',
    });
  };

  const handleClearCatalog = async () => {
    if (clearConfirm.trim() !== 'CLEAR') {
      toast({ title: 'Type CLEAR to confirm', variant: 'destructive' });
      return;
    }
    setClearing(true);
    try {
      const result = await api.clearProductCatalog();
      toast({
        title: 'Catalog cleared',
        description: `${Number(result.deleted) || 0} products deleted. Reloading…`,
      });
      setClearOpen(false);
      setClearConfirm('');
      window.setTimeout(() => window.location.reload(), 600);
    } catch (error: unknown) {
      toast({
        title: 'Could not clear catalog',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setClearing(false);
    }
  };

  const handleImport = async () => {
    if (!csvText.trim()) {
      toast({ title: 'Choose a CSV file first', variant: 'destructive' });
      return;
    }
    const grid = parseCsvText(csvText.replace(/^\uFEFF/, ''));
    const chunks = buildCsvImportChunks(grid, CSV_IMPORT_CHUNK_SIZE);
    const total = countNonEmptyDataRows(grid);
    if (!chunks.length || total === 0) {
      toast({ title: 'No data rows found in CSV', variant: 'destructive' });
      return;
    }

    cancelImportRef.current = false;
    setImporting(true);
    setLastResult(null);
    setImportProgress({
      processed: 0,
      total,
      chunk: 0,
      chunks: chunks.length,
      created: 0,
      updated: 0,
      skipped: 0,
      errors: 0,
    });

    const totals = {
      created: 0,
      updated: 0,
      skipped: 0,
      errors: [] as { rowNum: number; message: string }[],
    };
    let processed = 0;
    let stoppedEarly = false;

    try {
      for (let i = 0; i < chunks.length; i += 1) {
        if (cancelImportRef.current) {
          stoppedEarly = true;
          break;
        }
        const chunk = chunks[i];
        const result = (await api.importProducts({
          csv: chunk.csv,
          mode,
          rowNumOffset: chunk.rowNumOffset,
          chunked: true,
        })) as {
          created: number;
          updated: number;
          skipped: number;
          errors: { rowNum: number; message: string }[];
        };

        totals.created += Number(result.created) || 0;
        totals.updated += Number(result.updated) || 0;
        totals.skipped += Number(result.skipped) || 0;
        if (Array.isArray(result.errors) && result.errors.length) {
          const room = Math.max(0, 200 - totals.errors.length);
          if (room > 0) totals.errors.push(...result.errors.slice(0, room));
        }

        for (let r = chunk.startIndex; r < chunk.endIndex; r += 1) {
          if (grid[r]?.some((c) => String(c).trim() !== '')) processed += 1;
        }

        setImportProgress({
          processed,
          total,
          chunk: i + 1,
          chunks: chunks.length,
          created: totals.created,
          updated: totals.updated,
          skipped: totals.skipped,
          errors: totals.errors.length,
        });
      }

      if (!stoppedEarly && (totals.created > 0 || totals.updated > 0)) {
        await api.importProducts({
          auditOnly: true,
          finalizeAudit: {
            created: totals.created,
            updated: totals.updated,
            skipped: totals.skipped,
          },
        });
      }

      setLastResult(totals);
      const errCount = totals.errors.length;
      if (stoppedEarly) {
        toast({
          title: 'Import stopped',
          description: `${processed.toLocaleString()} / ${total.toLocaleString()} rows · ${totals.created} created · ${totals.updated} updated`,
          variant: 'destructive',
        });
      } else {
        toast({
          title: errCount ? 'Import finished with errors' : 'Import complete',
          description: `${totals.created} created · ${totals.updated} updated · ${totals.skipped} skipped${
            errCount ? ` · ${errCount}+ error(s)` : ''
          }`,
          variant: errCount ? 'destructive' : undefined,
        });
      }
    } catch (error: unknown) {
      setLastResult(totals);
      toast({
        title: 'Import failed',
        description: `${getErrorMessage(error)} · Progress saved up to ${processed.toLocaleString()} / ${total.toLocaleString()} rows (${totals.created} created · ${totals.updated} updated). You can re-import with “Update if SKU exists”.`,
        variant: 'destructive',
      });
    } finally {
      setImporting(false);
      setImportProgress(null);
      cancelImportRef.current = false;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
      <div className="border-b bg-muted/50 px-3 py-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <span className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
            <Upload className="h-3.5 w-3.5" />
            {isPharmacy ? 'Medicine import (CSV)' : 'Item import (CSV)'}
          </span>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => downloadTemplate(false)}>
              <Download className="h-3.5 w-3.5 mr-1" />
              Blank template
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => downloadTemplate(true)}>
              <Download className="h-3.5 w-3.5 mr-1" />
              {isPharmacy ? 'Starter medicines' : 'Starter items'}
            </Button>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground leading-snug">
          {isPharmacy
            ? 'Catalog only: Name, Generic, Manufacturer, Pack Size, Pieces per Pack, Unit, SKU, Barcode, Trade, Retail/MRP, Reorder. After import, add stock via Purchases or Stock Adjust (Opening). SKU auto-generated if empty.'
            : 'Catalog only: Name, Alt Name, Company, Pack Size, Unit, SKU, Barcode, Trade, Retail, Reorder. After import, add stock via Purchases or Stock Adjust (Opening). SKU auto-generated if empty.'}
        </p>
        {dataRowCount >= 5000 && !importing && (
          <p className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-950 dark:text-amber-100 leading-snug">
            Large file (~{dataRowCount.toLocaleString()} rows). Import runs in batches with a live progress bar.
            Keep this page open — don’t switch to POS or other screens until it finishes (database stays busy).
          </p>
        )}
        {importing && importProgress && (
          <div className="space-y-1.5 rounded border border-primary/30 bg-primary/5 px-2 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-medium">
                Importing {importProgress.processed.toLocaleString()} / {importProgress.total.toLocaleString()}{' '}
                ({importProgress.total ? Math.min(100, Math.round((importProgress.processed / importProgress.total) * 100)) : 0}
                %)
              </span>
              <span className="text-muted-foreground">
                Batch {importProgress.chunk}/{importProgress.chunks}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{
                  width: `${
                    importProgress.total
                      ? Math.min(100, (importProgress.processed / importProgress.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              {importProgress.created.toLocaleString()} created · {importProgress.updated.toLocaleString()} updated ·{' '}
              {importProgress.skipped.toLocaleString()} skipped
              {importProgress.errors > 0 ? ` · ${importProgress.errors} error(s)` : ''}
              {' · '}Stay on this page — other screens may time out until import ends.
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
          <Button
            type="button"
            size="sm"
            className="h-7"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
          >
            <FileUp className="h-3.5 w-3.5 mr-1" />
            Choose CSV
          </Button>
          {fileName && (
            <Badge variant="secondary" className="font-normal">
              {fileName} · {dataRowCount.toLocaleString()} row(s)
            </Badge>
          )}
          <AppSelect
            value={mode}
            onChange={(v) => setMode(v as ImportMode)}
            options={[
              { value: 'upsert', label: 'Update if SKU exists' },
              { value: 'create', label: 'Skip existing SKU' },
            ]}
            size="sm"
            className="h-7 w-[12.5rem] shrink-0"
            disabled={importing}
          />
          <Button
            type="button"
            size="sm"
            className="h-7 font-bold"
            disabled={!previewRows.length || importing}
            onClick={() => void handleImport()}
          >
            {importing ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Upload className="h-3.5 w-3.5 mr-1" />}
            Import
          </Button>
          {importing && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7"
              onClick={() => {
                cancelImportRef.current = true;
              }}
            >
              Stop after batch
            </Button>
          )}
          {canClearCatalog && !importing && (
            <AlertDialog
              open={clearOpen}
              onOpenChange={(open) => {
                setClearOpen(open);
                if (!open) setClearConfirm('');
              }}
            >
              <AlertDialogTrigger asChild>
                <Button type="button" size="sm" variant="destructive" className="h-7">
                  <Trash2 className="h-3.5 w-3.5 mr-1" />
                  Clear catalog
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete entire product catalog?</AlertDialogTitle>
                  <AlertDialogDescription className="space-y-2">
                    <span className="block">
                      Only works on an empty test shop (no sales, purchases, quotations, or stock on hand).
                    </span>
                    <span className="block">Type <strong>CLEAR</strong> to confirm.</span>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <Input
                  value={clearConfirm}
                  onChange={(e) => setClearConfirm(e.target.value)}
                  placeholder="CLEAR"
                  className="font-mono"
                  autoComplete="off"
                  disabled={clearing}
                />
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    disabled={clearing || clearConfirm.trim() !== 'CLEAR'}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={(e) => {
                      e.preventDefault();
                      void handleClearCatalog();
                    }}
                  >
                    {clearing ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete all products'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
        {lastResult && (
          <div className="text-[11px] flex flex-wrap gap-2 items-center">
            <Badge variant="default">{lastResult.created} created</Badge>
            <Badge variant="secondary">{lastResult.updated} updated</Badge>
            <Badge variant="outline">{lastResult.skipped} skipped</Badge>
            {lastResult.errors.length > 0 && (
              <Badge variant="destructive">{lastResult.errors.length} error(s)</Badge>
            )}
            {(lastResult.created > 0 || lastResult.updated > 0) && (
              <span className="text-muted-foreground">
                Next: add opening stock in Stock Adjust → Opening (or Purchases).
              </span>
            )}
          </div>
        )}
        {lastResult && lastResult.errors.length > 0 && (
          <ul className="max-h-24 overflow-auto text-[11px] text-destructive space-y-0.5">
            {lastResult.errors.slice(0, 12).map((e, i) => (
              <li key={`${e.rowNum}-${i}`}>
                Row {e.rowNum}: {e.message}
              </li>
            ))}
            {lastResult.errors.length > 12 && <li>…and {lastResult.errors.length - 12} more</li>}
          </ul>
        )}
      </div>

      <div className="app-h-scroll min-h-0 flex-1">
        {!previewRows.length ? (
          <p className="text-center text-sm text-muted-foreground py-16 px-4">
            Download the starter list or blank template, edit in Excel, save as CSV, then import here.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Name</TableHead>
                <TableHead className="h-8 text-xs">SKU</TableHead>
                <TableHead className="h-8 text-xs">Unit</TableHead>
                <TableHead className="h-8 text-xs">Pcs/pack</TableHead>
                <TableHead className="h-8 text-xs text-right">{isPharmacy ? 'MRP' : 'Retail'}</TableHead>
                <TableHead className="h-8 text-xs text-right">Trade</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {previewRows.slice(0, 200).map((row, i) => (
                <TableRow key={i} className="text-sm">
                  <TableCell className="py-1 font-medium">{row.name || '—'}</TableCell>
                  <TableCell className="py-1 text-xs font-mono">{row.sku || '—'}</TableCell>
                  <TableCell className="py-1 text-xs">{row.unit || '—'}</TableCell>
                  <TableCell className="py-1 text-xs tabular-nums">{row.unitsPerPack || '—'}</TableCell>
                  <TableCell className="py-1 text-right tabular-nums">{row.sellingPrice || '—'}</TableCell>
                  <TableCell className="py-1 text-right tabular-nums">{row.costPrice || '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
