import { useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AppSelect } from '@/components/AppSelect';
import { Download, FileUp, Loader2, Upload } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useShopLocale } from '@/hooks/useShopLocale';
import { isMobilePos } from '@/lib/posMobile';
import { downloadCsv } from '@/lib/csvExport';
import { parseCsvText } from '@/lib/csvParse';
import { getErrorMessage } from '@/lib/errors';

const TEMPLATE_COLUMNS_BASE = [
  { key: 'name', label: 'Name' },
  { key: 'genericName', label: 'Generic Name' },
  { key: 'company', label: 'Company' },
  { key: 'packSize', label: 'Pack Size' },
  { key: 'unitsPerPack', label: 'Tablets per Strip' },
  { key: 'unit', label: 'Unit' },
  { key: 'sku', label: 'SKU' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'barcodeAlt', label: 'Barcode Alt' },
  { key: 'category', label: 'Category' },
  { key: 'location', label: 'Location' },
  { key: 'costPrice', label: 'Trade Price' },
  { key: 'sellingPrice', label: 'Retail' },
  { key: 'wholesalePrice', label: 'Wholesale' },
  { key: 'stock', label: 'Stock' },
  { key: 'looseQty', label: 'Loose Qty' },
  { key: 'reorderLevel', label: 'Reorder Level' },
  { key: 'batchNo', label: 'Batch No' },
  { key: 'expiryDate', label: 'Expiry (YYYY-MM-DD)' },
] as const;

const MOBILE_TEMPLATE_COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'company', label: 'Brand' },
  { key: 'category', label: 'Category' },
  { key: 'sku', label: 'SKU' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'costPrice', label: 'Cost' },
  { key: 'sellingPrice', label: 'Retail' },
  { key: 'stock', label: 'Stock' },
  { key: 'trackImei', label: 'Track IMEI (yes/no)' },
  { key: 'modelKey', label: 'Model key' },
  { key: 'compatibleModels', label: 'Supported models' },
  { key: 'location', label: 'Location' },
  { key: 'reorderLevel', label: 'Reorder Level' },
] as const;

function templateColumns(edition: 'pharmacy' | 'general' | 'mobile') {
  if (edition === 'mobile') {
    return MOBILE_TEMPLATE_COLUMNS.map((col) => ({ ...col }));
  }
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
    unit: 'Strip',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 18,
    sellingPrice: 25,
    wholesalePrice: 22,
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
  {
    name: 'Brufen 400mg Tab',
    genericName: 'Ibuprofen',
    company: 'Abbott',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Strip',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 45,
    sellingPrice: 65,
    wholesalePrice: 58,
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
  {
    name: 'Rigix 10mg Tab',
    genericName: 'Cetirizine',
    company: 'Merck',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Strip',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 35,
    sellingPrice: 50,
    wholesalePrice: 45,
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
  {
    name: 'Gravinate Tab',
    genericName: 'Dimenhydrinate',
    company: 'Hilton',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Strip',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 28,
    sellingPrice: 40,
    wholesalePrice: 36,
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
  {
    name: 'Arinac Tab',
    genericName: 'Ibuprofen + Pseudoephedrine',
    company: 'Abbott',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Strip',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 55,
    sellingPrice: 75,
    wholesalePrice: 68,
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
  {
    name: 'Disprin Tab',
    genericName: 'Aspirin',
    company: 'Reckitt',
    packSize: "10's",
    unitsPerPack: 10,
    unit: 'Strip',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 22,
    sellingPrice: 32,
    wholesalePrice: 28,
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
  {
    name: 'Nexum 40mg Cap',
    genericName: 'Esomeprazole',
    company: 'Getz Pharma',
    packSize: "14's",
    unitsPerPack: 14,
    unit: 'Strip',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Medicines',
    costPrice: 280,
    sellingPrice: 380,
    wholesalePrice: 340,
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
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
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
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
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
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
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
];

const MOBILE_STARTER_ROWS = [
  {
    name: 'Samsung A15 8/128 Black',
    company: 'Samsung',
    category: 'Phones',
    sku: 'SAM-A15-8128',
    barcode: '',
    costPrice: 42000,
    sellingPrice: 48000,
    stock: 0,
    trackImei: 'yes',
    modelKey: 'samsung-a15',
    compatibleModels: '',
    location: 'Display A1',
    reorderLevel: 2,
  },
  {
    name: 'A15 LCD Panel',
    company: 'Local',
    category: 'Panels',
    sku: 'PAN-A15-LCD',
    barcode: '',
    costPrice: 2800,
    sellingPrice: 4500,
    stock: 5,
    trackImei: 'no',
    modelKey: '',
    compatibleModels: 'samsung-a15',
    location: 'Shelf 3',
    reorderLevel: 3,
  },
  {
    name: 'A15 Back Cover',
    company: 'Local',
    category: 'Covers',
    sku: 'COV-A15-BLK',
    barcode: '',
    costPrice: 350,
    sellingPrice: 800,
    stock: 12,
    trackImei: 'no',
    modelKey: '',
    compatibleModels: 'samsung-a15, samsung-a14',
    location: 'Shelf 3',
    reorderLevel: 5,
  },
  {
    name: 'Type-C Fast Charger 25W',
    company: 'Samsung',
    category: 'Chargers',
    sku: 'CHG-TYPE-C25',
    barcode: '',
    costPrice: 1200,
    sellingPrice: 2200,
    stock: 8,
    trackImei: 'no',
    modelKey: '',
    compatibleModels: '',
    location: 'Counter',
    reorderLevel: 4,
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
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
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
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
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
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
  {
    name: 'Tea Pack 900g',
    genericName: '',
    company: '',
    packSize: '900g',
    unitsPerPack: '',
    unit: 'Pack',
    sku: '',
    barcode: '',
    barcodeAlt: '',
    category: 'Grocery',
    costPrice: 650,
    sellingPrice: 780,
    wholesalePrice: 720,
    stock: 0,
    looseQty: 0,
    reorderLevel: '',
    batchNo: '',
    expiryDate: '',
  },
];

type ImportMode = 'upsert' | 'create';

type PreviewRow = Record<string, string | number>;

function normalizeHeader(h: string) {
  return h
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function gridToPreviewRows(grid: string[][], edition: 'pharmacy' | 'general' | 'mobile'): PreviewRow[] {
  if (grid.length < 2) return [];
  const headers = grid[0].map((h) => normalizeHeader(h));
  const idx = (names: string[]) => {
    for (const n of names) {
      const i = headers.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const col =
    edition === 'mobile'
      ? {
          name: idx(['name', 'item name', 'product name']),
          company: idx(['brand', 'manufacturer', 'company']),
          category: idx(['category']),
          sku: idx(['sku', 'item code', 'code']),
          barcode: idx(['barcode']),
          costPrice: idx(['cost', 'cost price', 'trade price', 'trade']),
          sellingPrice: idx(['retail', 'selling price', 'price']),
          stock: idx(['stock', 'qty', 'quantity', 'opening stock']),
          trackImei: idx(['track imei', 'track imei (yes/no)', 'imei']),
          modelKey: idx(['model key', 'model']),
          compatibleModels: idx(['supported models', 'compatible models', 'fits']),
          location: idx(['location', 'shelf', 'rack', 'bin']),
          reorderLevel: idx(['reorder level', 'reorder']),
        }
      : {
          name: idx(['name', 'item name', 'product name', 'medicine']),
          genericName: idx(['generic name', 'generic', 'salt']),
          company: idx(['manufacturer', 'company', 'mfg']),
          packSize: idx(['pack size', 'pack']),
          unitsPerPack: idx(['tablets per strip', 'units per pack', 'tabs per strip', 'pack qty']),
          unit: idx(['unit', 'uom']),
          sku: idx(['sku', 'item code', 'code']),
          barcode: idx(['barcode']),
          category: idx(['category']),
          location: idx(['location', 'shelf', 'rack', 'bin']),
          costPrice: idx(['trade price', 'cost price', 'trade', 'cost']),
          sellingPrice: idx(['retail / mrp', 'retail/mrp', 'retail', 'mrp', 'selling price', 'price']),
          wholesalePrice: idx(['wholesale', 'wholesale price']),
          stock: idx(['stock', 'qty', 'quantity', 'opening stock']),
          looseQty: idx(['loose qty', 'loose', 'open tabs', 'open tablets']),
          batchNo: idx(['batch no', 'batch']),
          expiryDate: idx(['expiry (yyyy-mm-dd)', 'expiry date', 'expiry', 'exp']),
        };

  const rows: PreviewRow[] = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r];
    if (!cells.some((c) => String(c).trim())) continue;
    const pick = (i: number) => (i >= 0 ? String(cells[i] ?? '').trim() : '');
    if (edition === 'mobile') {
      const mobileCol = col as typeof col & {
        name: number;
        company: number;
        category: number;
        sku: number;
        barcode: number;
        costPrice: number;
        sellingPrice: number;
        stock: number;
        trackImei: number;
        modelKey: number;
        compatibleModels: number;
        location: number;
        reorderLevel: number;
      };
      rows.push({
        name: pick(mobileCol.name),
        company: pick(mobileCol.company),
        category: pick(mobileCol.category),
        sku: pick(mobileCol.sku),
        barcode: pick(mobileCol.barcode),
        costPrice: pick(mobileCol.costPrice),
        sellingPrice: pick(mobileCol.sellingPrice),
        stock: pick(mobileCol.stock),
        trackImei: pick(mobileCol.trackImei),
        modelKey: pick(mobileCol.modelKey),
        compatibleModels: pick(mobileCol.compatibleModels),
        location: pick(mobileCol.location),
        reorderLevel: pick(mobileCol.reorderLevel),
      });
      continue;
    }
    const retailCol = col as {
      name: number;
      genericName: number;
      company: number;
      packSize: number;
      unitsPerPack: number;
      unit: number;
      sku: number;
      barcode: number;
      category: number;
      location: number;
      costPrice: number;
      sellingPrice: number;
      wholesalePrice: number;
      stock: number;
      looseQty: number;
      batchNo: number;
      expiryDate: number;
    };
    rows.push({
      name: pick(retailCol.name),
      genericName: pick(retailCol.genericName),
      company: pick(retailCol.company),
      packSize: pick(retailCol.packSize),
      unitsPerPack: pick(retailCol.unitsPerPack),
      unit: pick(retailCol.unit) || 'Pcs',
      sku: pick(retailCol.sku),
      barcode: pick(retailCol.barcode),
      category: pick(retailCol.category),
      location: pick(retailCol.location),
      costPrice: pick(retailCol.costPrice),
      sellingPrice: pick(retailCol.sellingPrice),
      wholesalePrice: pick(retailCol.wholesalePrice),
      stock: pick(retailCol.stock),
      looseQty: pick(retailCol.looseQty),
      batchNo: pick(retailCol.batchNo),
      expiryDate: pick(retailCol.expiryDate),
    });
  }
  return rows;
}

function importEdition(shopType: string): 'pharmacy' | 'general' | 'mobile' {
  if (isMobilePos(shopType)) return 'mobile';
  if (shopType === 'pharmacy') return 'pharmacy';
  return 'general';
}

export function ProductImportPanel() {
  const { refreshData } = usePOS();
  const { shopType } = useShopLocale();
  const edition = importEdition(shopType);
  const isPharmacy = edition === 'pharmacy';
  const isMobile = edition === 'mobile';
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [mode, setMode] = useState<ImportMode>('upsert');
  const [importing, setImporting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    created: number;
    updated: number;
    skipped: number;
    errors: { rowNum: number; message: string }[];
  } | null>(null);

  const columns = templateColumns(edition);
  const starterRows = isMobile
    ? MOBILE_STARTER_ROWS
    : isPharmacy
      ? PHARMACY_STARTER_ROWS
      : GENERAL_STARTER_ROWS;
  const previewRows = csvText
    ? gridToPreviewRows(parseCsvText(csvText.replace(/^\uFEFF/, '')), edition)
    : [];

  const handleFile = async (file: File) => {
    const text = await file.text();
    setCsvText(text);
    setFileName(file.name);
    setLastResult(null);
  };

  const downloadTemplate = (withSamples: boolean) => {
    const fileBase = isMobile
      ? 'mobile-import'
      : isPharmacy
        ? 'medicine-import'
        : 'item-import';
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

  const downloadFullPhonesLcdCatalog = async () => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}data/mobile-phones-lcd-catalog.csv`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mobile-phones-lcd-catalog.csv';
      a.click();
      URL.revokeObjectURL(url);
      toast({
        title: 'Full catalog downloaded',
        description: '1000+ latest phones & LCD panels — import via Choose CSV',
      });
    } catch (error: unknown) {
      toast({
        title: 'Catalog download failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
  };

  const handleImport = async () => {
    if (!csvText.trim()) {
      toast({ title: 'Choose a CSV file first', variant: 'destructive' });
      return;
    }
    setImporting(true);
    try {
      const result = (await api.importProducts({ csv: csvText, mode })) as {
        created: number;
        updated: number;
        skipped: number;
        errors: { rowNum: number; message: string }[];
      };
      setLastResult(result);
      await refreshData();
      const errCount = result.errors?.length || 0;
      toast({
        title: errCount ? 'Import finished with errors' : 'Import complete',
        description: `${result.created} created · ${result.updated} updated · ${result.skipped} skipped${
          errCount ? ` · ${errCount} error(s)` : ''
        }`,
        variant: errCount ? 'destructive' : undefined,
      });
    } catch (error: unknown) {
      toast({
        title: 'Import failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
      <div className="border-b bg-muted/50 px-3 py-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <span className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1">
            <Upload className="h-3.5 w-3.5" />
            {isMobile ? 'Mobile import (CSV)' : isPharmacy ? 'Medicine import (CSV)' : 'Item import (CSV)'}
          </span>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => downloadTemplate(false)}>
              <Download className="h-3.5 w-3.5 mr-1" />
              Blank template
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => downloadTemplate(true)}>
              <Download className="h-3.5 w-3.5 mr-1" />
              {isMobile ? 'Starter phones & accessories' : isPharmacy ? 'Starter medicines' : 'Starter items'}
            </Button>
            {isMobile && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7"
                onClick={() => void downloadFullPhonesLcdCatalog()}
              >
                <Download className="h-3.5 w-3.5 mr-1" />
                Full phones + LCD (1000+)
              </Button>
            )}
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground leading-snug">
          {isMobile
            ? 'Columns: Name, Brand, Category, SKU, Barcode, Cost, Retail, Stock, Track IMEI (yes/no), Model key, Supported models, Location. Phones: Track IMEI=yes (IMEIs after import). LCD panels list Supported models for multi-phone fit. Full catalog covers latest Samsung/Xiaomi/Oppo/Vivo/Infinix/Tecno/Realme/Apple.'
            : isPharmacy
            ? 'Columns: Name, Generic, Manufacturer, Pack Size, Tablets per Strip, Unit, SKU, Barcode, Trade, Retail/MRP, Stock, Loose Qty, Batch, Expiry (YYYY-MM-DD). Strip items need Tablets per Strip. SKU auto-generated if empty.'
            : 'Columns: Name, Alt Name, Company, Pack Size, Unit, SKU, Barcode, Trade, Retail, Stock, Batch, Expiry (optional). SKU auto-generated if empty.'}
        </p>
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
          <Button type="button" size="sm" className="h-7" onClick={() => fileRef.current?.click()}>
            <FileUp className="h-3.5 w-3.5 mr-1" />
            Choose CSV
          </Button>
          {fileName && (
            <Badge variant="secondary" className="font-normal">
              {fileName} · {previewRows.length} row(s)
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
        </div>
        {lastResult && (
          <div className="text-[11px] flex flex-wrap gap-2">
            <Badge variant="default">{lastResult.created} created</Badge>
            <Badge variant="secondary">{lastResult.updated} updated</Badge>
            <Badge variant="outline">{lastResult.skipped} skipped</Badge>
            {lastResult.errors.length > 0 && (
              <Badge variant="destructive">{lastResult.errors.length} error(s)</Badge>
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
                {isMobile ? (
                  <>
                    <TableHead className="h-8 text-xs">Brand</TableHead>
                    <TableHead className="h-8 text-xs">Category</TableHead>
                    <TableHead className="h-8 text-xs">IMEI</TableHead>
                    <TableHead className="h-8 text-xs text-right">Stock</TableHead>
                    <TableHead className="h-8 text-xs text-right">Retail</TableHead>
                  </>
                ) : (
                  <>
                    <TableHead className="h-8 text-xs">Unit</TableHead>
                    <TableHead className="h-8 text-xs">Loose / unit</TableHead>
                    <TableHead className="h-8 text-xs text-right">Stock</TableHead>
                    <TableHead className="h-8 text-xs text-right">Loose</TableHead>
                    <TableHead className="h-8 text-xs text-right">{isPharmacy ? 'MRP' : 'Retail'}</TableHead>
                    <TableHead className="h-8 text-xs">Expiry</TableHead>
                  </>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {previewRows.slice(0, 200).map((row, i) => (
                <TableRow key={i} className="text-sm">
                  <TableCell className="py-1 font-medium">{row.name || '—'}</TableCell>
                  {isMobile ? (
                    <>
                      <TableCell className="py-1 text-xs">{row.company || '—'}</TableCell>
                      <TableCell className="py-1 text-xs">{row.category || '—'}</TableCell>
                      <TableCell className="py-1 text-xs">{row.trackImei || '—'}</TableCell>
                      <TableCell className="py-1 text-right tabular-nums">{row.stock || '0'}</TableCell>
                      <TableCell className="py-1 text-right tabular-nums">{row.sellingPrice || '—'}</TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell className="py-1 text-xs">{row.unit || '—'}</TableCell>
                      <TableCell className="py-1 text-xs tabular-nums">{row.unitsPerPack || '—'}</TableCell>
                      <TableCell className="py-1 text-right tabular-nums">{row.stock || '0'}</TableCell>
                      <TableCell className="py-1 text-right tabular-nums">{row.looseQty || '—'}</TableCell>
                      <TableCell className="py-1 text-right tabular-nums">{row.sellingPrice || '—'}</TableCell>
                      <TableCell className="py-1 text-xs">{row.expiryDate || '—'}</TableCell>
                    </>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
