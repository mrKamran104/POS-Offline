import type { Product } from '@/types/pos';
import { getExpiryStatus, type ExpiryStatus } from '@/lib/expiry';
import {
  formatProductStripTabStockLabel,
  isProductOutOfStock,
  type SaleUnit,
} from '@/lib/looseStock';

/** POS toast / add-to-cart qty — pieces. */
export function formatPosSaleQtyLabel(qty: number, saleUnit: SaleUnit, pack: number): string {
  if (saleUnit === 'loose' && pack > 1) {
    const pieces = Math.round(qty * 100) / 100;
    return String(pieces);
  }
  if (pack > 1 && saleUnit === 'strip') {
    // Legacy strip lines — show piece equivalent.
    return String(Math.round(qty * pack * 100) / 100);
  }
  return `${qty}`;
}

/** Pharmacy edition branding / search UX — not tied to batch & expiry toggle. */
export function isPharmacyPos(shopType: string, _showBatchExpiry?: boolean): boolean {
  return shopType === 'pharmacy';
}

/** Stock label for POS lookup / cart — on-hand pieces. */
export function formatPosStockLabel(product: Pick<Product, 'stock' | 'looseQty' | 'unit' | 'packSize' | 'unitsPerPack'>): string {
  return formatProductStripTabStockLabel(product);
}

/** True when nothing sellable (zero pieces on hand). */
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

export function filterGenericOnly<T extends { genericName?: string }>(
  products: T[],
  query: string
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return products;
  return products.filter((p) => (p.genericName || '').toLowerCase().includes(q));
}

/**
 * Pharmacy lookup relevance — brand-first (cashiers type brand names),
 * then generic/salt. Lower score = better. Used before sortPosLookupStockLast.
 */
export function scorePharmacyLookupMatch(
  product: Pick<Product, 'name' | 'genericName' | 'sku' | 'barcode' | 'barcodeAlt'>,
  query: string
): number {
  const q = query.trim().toLowerCase();
  if (!q) return 99;
  const name = (product.name || '').toLowerCase();
  const gen = (product.genericName || '').toLowerCase();
  const sku = (product.sku || '').toLowerCase();
  const barcode = (product.barcode || '').toLowerCase();
  const alt = (product.barcodeAlt || '').toLowerCase();
  if (barcode === q || alt === q || sku === q) return 0;
  if (name === q) return 1;
  if (name.startsWith(q)) return 2;
  if (gen === q) return 3;
  if (gen.startsWith(q)) return 4;
  if (name.includes(q)) return 5;
  if (gen.includes(q)) return 6;
  if (sku.includes(q) || barcode.includes(q) || alt.includes(q)) return 7;
  return 8;
}

/** Sort pharmacy lookup by brand-first relevance (stable aside from score). */
export function sortPharmacyLookupByRelevance<T extends Product>(products: T[], query: string): T[] {
  const q = query.trim();
  if (!q) return products;
  return [...products].sort(
    (a, b) => scorePharmacyLookupMatch(a, q) - scorePharmacyLookupMatch(b, q)
  );
}
