import type { Product } from '@/types/pos';
import { getExpiryStatus, type ExpiryStatus } from '@/lib/expiry';
import {
  formatProductStripTabStockLabel,
  isProductOutOfStock,
  type SaleUnit,
} from '@/lib/looseStock';

/** POS cart toggle — Pack / Loose for all shop types. */
export function posSaleUnitToggleLabel(saleUnit: SaleUnit): string {
  return saleUnit === 'loose' ? 'Loose' : 'Pack';
}

/** POS toast / add-to-cart qty — Pack + Loose. */
export function formatPosSaleQtyLabel(qty: number, saleUnit: SaleUnit, pack: number): string {
  if (saleUnit === 'loose' && pack > 1) {
    const pieces = Math.round(qty * 100) / 100;
    return `${pieces} Loose`;
  }
  if (pack > 1 && saleUnit === 'strip') {
    return `${qty} Pack`;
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
  /** Single-line for toasts / titles — e.g. `31-Aug-2026 (22d)`. */
  label: string;
  /** Date line for cart — e.g. `31-Aug-2026`. */
  dateLabel: string;
  /** Days line for cart — e.g. `(22d)`, or null when missing. */
  daysLabel: string | null;
  className: string;
};

/** Always `31-Aug-2026` (independent of Intl locale quirks). */
export function formatExpiryDateHyphen(
  expiryDate: string | null | undefined,
  _formatDate?: (v: string, mode?: 'short' | 'long' | 'datetime' | 'date') => string
): string {
  const key = expiryDate ? String(expiryDate).slice(0, 10) : '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return key || '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(m[2]) - 1];
  if (!month) return key;
  return `${m[3]}-${month}-${m[1]}`;
}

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
      dateLabel: 'No exp',
      daysLabel: null,
      className: 'text-amber-700 dark:text-amber-400',
    };
  }
  const dateLabel = formatExpiryDateHyphen(expiryDate, formatDate);
  if (status === 'expired') {
    return {
      status,
      days,
      label: `${dateLabel} (exp)`,
      dateLabel,
      daysLabel: '(exp)',
      className: 'text-destructive font-semibold',
    };
  }
  const daysLabel = days != null ? `(${days}d)` : null;
  const label = daysLabel ? `${dateLabel} ${daysLabel}` : dateLabel;
  if (status === 'soon') {
    return {
      status,
      days,
      label,
      dateLabel,
      daysLabel,
      className: 'text-amber-700 dark:text-amber-300 font-medium',
    };
  }
  return {
    status,
    days,
    label,
    dateLabel,
    daysLabel,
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
