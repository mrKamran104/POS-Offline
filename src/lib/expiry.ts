/** Product expiry helpers for POS FEFO warnings and stock reports. */

import { isProductLowStock, resolveReorderLevel } from '@/lib/stockAlerts';

export { isProductLowStock, resolveReorderLevel };

export function toExpiryKey(expiryDate?: string | null): string | null {
  if (!expiryDate) return null;
  const m = String(expiryDate).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function parseExpiryLocal(expiryDate?: string | null): Date | null {
  const key = toExpiryKey(expiryDate);
  if (!key) return null;
  const [y, mo, d] = key.split('-').map(Number);
  const dt = new Date(y, mo - 1, d);
  dt.setHours(0, 0, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/** Days until expiry (negative = already expired). Null if no date. */
export function daysUntilExpiry(expiryDate?: string | null, today = new Date()): number | null {
  const expiry = parseExpiryLocal(expiryDate);
  if (!expiry) return null;
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  return Math.round((expiry.getTime() - start.getTime()) / 86400000);
}

export type ExpiryStatus = 'ok' | 'soon' | 'expired' | 'none';

export function getExpiryStatus(
  expiryDate?: string | null,
  warnDays = 30,
  today = new Date()
): { status: ExpiryStatus; days: number | null } {
  const days = daysUntilExpiry(expiryDate, today);
  if (days == null) return { status: 'none', days: null };
  if (days < 0) return { status: 'expired', days };
  if (days <= Math.max(0, warnDays)) return { status: 'soon', days };
  return { status: 'ok', days };
}

/** Short POS toast copy for FEFO / expiry awareness. */
export function expiryWarnMessage(
  productName: string,
  expiryDate?: string | null,
  warnDays = 30
): string | null {
  const { status, days } = getExpiryStatus(expiryDate, warnDays);
  const key = toExpiryKey(expiryDate);
  if (status === 'expired') {
    return `${productName} expired${key ? ` on ${key}` : ''}. Prefer not to sell (FEFO).`;
  }
  if (status === 'soon') {
    return `${productName} expires${key ? ` ${key}` : ''} (${days}d). Sell older stock first (FEFO).`;
  }
  return null;
}

/** @deprecated Use isProductLowStock(product, defaultReorder) */
export function isLowStock(
  product: { stock?: number; reorderLevel?: number | null },
  defaultReorder: number
): boolean {
  return isProductLowStock(product, defaultReorder);
}

export type InventoryAlertCounts = {
  low: number;
  expired: number;
  expiring: number;
};

/** Counts for POS alert strip (in-stock only for expiry buckets). */
export function countInventoryAlerts(
  products: { stock?: number; reorderLevel?: number | null; expiryDate?: string | null }[],
  opts: { lowStockThreshold: number; expiryWarnDays: number }
): InventoryAlertCounts {
  let low = 0;
  let expired = 0;
  let expiring = 0;
  for (const p of products) {
    const stock = Number(p.stock) || 0;
    if (isProductLowStock(p, opts.lowStockThreshold)) low += 1;
    if (stock <= 0) continue;
    const { status } = getExpiryStatus(p.expiryDate, opts.expiryWarnDays);
    if (status === 'expired') expired += 1;
    else if (status === 'soon') expiring += 1;
  }
  return { low, expired, expiring };
}
