import type { Product } from '@/types/pos';
import { resolvePackQty } from '@/lib/looseStock';
import { parseExpiryLocal } from '@/lib/expiry';

export const PAGE_SIZE = 50;

export const RETAIL_UNITS = [
  'Pcs',
  'Box',
  'Pack',
  'Dozen',
  'Kg',
  'Gram',
  'Liter',
  'Bottle',
  'Strip',
  'Tablet',
  'Loose',
  'Carton',
] as const;

export type FormState = {
  name: string;
  sku: string;
  barcode: string;
  barcodeAlt: string;
  category: string;
  location: string;
  company: string;
  genericName: string;
  packSize: string;
  unitsPerPack: string;
  unit: string;
  costPrice: string;
  sellingPrice: string;
  wholesalePrice: string;
  stock: string;
  looseQty: string;
  reorderLevel: string;
  maxStock: string;
  batchNo: string;
  expiryDate: string;
  description: string;
  trackImei: boolean;
  modelKey: string;
  compatibleModels: string;
};

export const EMPTY_FORM: FormState = {
  name: '',
  sku: '',
  barcode: '',
  barcodeAlt: '',
  category: '',
  location: '',
  company: '',
  genericName: '',
  packSize: '',
  unitsPerPack: '',
  unit: 'Pcs',
  costPrice: '',
  sellingPrice: '',
  wholesalePrice: '',
  stock: '0',
  looseQty: '0',
  reorderLevel: '10',
  maxStock: '0',
  batchNo: '',
  expiryDate: '',
  description: '',
  trackImei: false,
  modelKey: '',
  compatibleModels: '',
};

export function isStripSaleUnit(unit: string): boolean {
  const u = unit.toLowerCase();
  return u === 'strip' || u === 'tablet' || u === 'loose';
}

export function formatPackListLabel(product: Product): string {
  const pack = resolvePackQty(product);
  const shelf = String(product.packSize || '').trim();
  if (pack && pack > 1) {
    if (shelf && shelf.toLowerCase() !== `${pack}'s`.toLowerCase()) {
      return `${shelf} · ${pack}`;
    }
    return `${pack}'s`;
  }
  return shelf || '—';
}

export function toDateInputValue(expiryDate?: string | null): string {
  if (!expiryDate) return '';
  const m = String(expiryDate).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

export function formatExpiry(expiryDate?: string | null) {
  const d = parseExpiryLocal(expiryDate);
  if (!d) return '—';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function productToForm(p: Product, defaultReorder: number): FormState {
  const pack = resolvePackQty(p);
  return {
    name: p.name,
    sku: p.sku,
    barcode: p.barcode || '',
    barcodeAlt: p.barcodeAlt || '',
    category: p.category || '',
    location: p.location || '',
    company: p.company || '',
    genericName: p.genericName || '',
    packSize: p.packSize || '',
    unitsPerPack: pack && pack > 1 ? String(pack) : '',
    unit: p.unit || 'Pcs',
    costPrice: String(p.costPrice ?? ''),
    sellingPrice: String(p.sellingPrice ?? ''),
    wholesalePrice: String(p.wholesalePrice ?? ''),
    stock: String(p.stock ?? 0),
    looseQty: String(p.looseQty ?? 0),
    reorderLevel: String(p.reorderLevel ?? defaultReorder),
    maxStock: String(p.maxStock ?? 0),
    batchNo: p.batchNo || '',
    expiryDate: toDateInputValue(p.expiryDate),
    description: p.description || '',
    trackImei: Boolean(p.trackImei),
    modelKey: p.modelKey || '',
    compatibleModels: (p.compatibleModels || []).join(', '),
  };
}
