import type { Product } from '@/types/pos';
import { getExpiryStatus, type ExpiryStatus } from '@/lib/expiry';
import {
  formatProductStripTabStockLabel,
  isProductOutOfStock,
  type SaleUnit,
} from '@/lib/looseStock';

/** POS cart toggle — pharmacy strip / tablet mode. */
export function posSaleUnitToggleLabel(saleUnit: SaleUnit): string {
  return saleUnit === 'loose' ? 'Tab' : 'Strip';
}

/** POS toast / add-to-cart qty — Strip + Tab (not generic Units / Loose). */
export function formatPosSaleQtyLabel(qty: number, saleUnit: SaleUnit, pack: number): string {
  if (saleUnit === 'loose' && pack > 1) {
    const tabs = Math.round(qty * 100) / 100;
    return `${tabs} Tab`;
  }
  if (pack > 1 && saleUnit === 'strip') {
    return `${qty} Strip`;
  }
  return `${qty}`;
}

/** Pharmacy edition branding / search UX — not tied to batch & expiry toggle. */
export function isPharmacyPos(shopType: string, _showBatchExpiry?: boolean): boolean {
  return shopType === 'pharmacy';
}

/** Stock label for POS lookup / cart — strips + loose tablets when applicable. */
export function formatPosStockLabel(product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>): string {
  return formatProductStripTabStockLabel(product);
}

/** True when nothing sellable — strips and loose tablets both zero. */
export function isPosOutOfStock(
  product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>
): boolean {
  return isProductOutOfStock(product);
}

/** Keep search/relevance order; push zero-stock rows to the bottom. */
export function sortPosLookupStockLast(products: Product[]): Product[] {
  const inStock: Product[] = [];
  const outStock: Product[] = [];
  for (const p of products) {
    if (isPosOutOfStock(p)) outStock.push(p);
    else inStock.push(p);
  }
  return [...inStock, ...outStock];
}

export type ExpiryChip = {
  status: ExpiryStatus;
  days: number | null;
  label: string;
  className: string;
};

export function posExpiryChip(
  expiryDate: string | null | undefined,
  formatDate: (v: string, mode?: 'short' | 'long' | 'datetime' | 'date') => string,
  warnDays = 30
): ExpiryChip | null {
  const { status, days } = getExpiryStatus(expiryDate, warnDays);
  if (status === 'none') {
    return {
      status,
      days,
      label: 'No exp',
      className: 'text-amber-700 dark:text-amber-400',
    };
  }
  const key = expiryDate ? String(expiryDate).slice(0, 10) : '';
  const short = key ? formatDate(key, 'date') : '—';
  if (status === 'expired') {
    return {
      status,
      days,
      label: short,
      className: 'text-destructive font-semibold',
    };
  }
  if (status === 'soon') {
    return {
      status,
      days,
      label: `${short} (${days}d)`,
      className: 'text-amber-700 dark:text-amber-300 font-medium',
    };
  }
  return {
    status,
    days,
    label: short,
    className: 'text-muted-foreground',
  };
}

export function pharmacySearchPlaceholder(pharmacyUx: boolean): string {
  return pharmacyUx
    ? 'Generic / brand / barcode — scan or type, Enter'
    : 'Scan barcode or type code / name, then Enter';
}

export function summarizeCartExpiry(
  lines: { lineExpiryDate?: string | null }[],
  warnDays: number
): { soon: number; missing: number } {
  let soon = 0;
  let missing = 0;
  for (const line of lines) {
    const { status } = getExpiryStatus(line.lineExpiryDate, warnDays);
    if (status === 'soon') soon += 1;
    if (status === 'none') missing += 1;
  }
  return { soon, missing };
}

export function filterGenericOnly<T extends { genericName?: string }>(
  products: T[],
  query: string
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return products;
  return products.filter((p) => (p.genericName || '').toLowerCase().includes(q));
}
