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

/** Resolve "today" for expiry checks — prefer shop calendar key (YYYY-MM-DD). */
export function resolveTodayDate(today?: Date | string): Date {
  if (typeof today === 'string') {
    const fromKey = parseExpiryLocal(today);
    if (fromKey) return fromKey;
  }
  if (today instanceof Date && !Number.isNaN(today.getTime())) {
    const d = new Date(today);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Days until expiry (negative = already expired). Null if no date. */
export function daysUntilExpiry(
  expiryDate?: string | null,
  today: Date | string = new Date()
): number | null {
  const expiry = parseExpiryLocal(expiryDate);
  if (!expiry) return null;
  const start = resolveTodayDate(today);
  return Math.round((expiry.getTime() - start.getTime()) / 86400000);
}

export type ExpiryStatus = 'ok' | 'soon' | 'expired' | 'none';

export function getExpiryStatus(
  expiryDate?: string | null,
  warnDays = 30,
  today: Date | string = new Date()
): { status: ExpiryStatus; days: number | null } {
  const days = daysUntilExpiry(expiryDate, today);
  if (days == null) return { status: 'none', days: null };
  if (days < 0) return { status: 'expired', days };
  if (days <= Math.max(0, warnDays)) return { status: 'soon', days };
  return { status: 'ok', days };
}

export function isExpiredProduct(
  expiryDate?: string | null,
  today: Date | string = new Date()
): boolean {
  return getExpiryStatus(expiryDate, 0, today).status === 'expired';
}

export function isMissingExpiry(expiryDate?: string | null): boolean {
  return getExpiryStatus(expiryDate, 0).status === 'none';
}

export type PosExpiryBlockReason = 'expired' | 'missing';

export function getPosExpiryBlockReason(
  expiryDate?: string | null,
  enforceExpiry = false,
  today: Date | string = new Date()
): PosExpiryBlockReason | null {
  if (!enforceExpiry) return null;
  const { status } = getExpiryStatus(expiryDate, 0, today);
  if (status === 'expired') return 'expired';
  if (status === 'none') return 'missing';
  return null;
}

/** POS block copy when batch/expiry tracking is on. */
export function expiryBlockMessage(productName: string, expiryDate?: string | null): string {
  const key = toExpiryKey(expiryDate);
  return `${productName} is expired${key ? ` (${key})` : ''}. Remove from shelf — sale blocked.`;
}

export function expiryMissingBlockMessage(productName: string): string {
  return `${productName} has no expiry date. Add it in Products before selling.`;
}

export function posExpiryBlockMessage(
  productName: string,
  expiryDate: string | null | undefined,
  reason: PosExpiryBlockReason
): string {
  if (reason === 'missing') return expiryMissingBlockMessage(productName);
  return expiryBlockMessage(productName, expiryDate);
}

export function posExpiryBlockTitle(reason: PosExpiryBlockReason): string {
  return reason === 'missing' ? 'No expiry date — sale blocked' : 'Expired — sale blocked';
}

/** Short POS toast copy for FEFO / expiry awareness (soon-to-expire only). */
export function expiryWarnMessage(
  productName: string,
  expiryDate?: string | null,
  warnDays = 30,
  today: Date | string = new Date()
): string | null {
  const { status, days } = getExpiryStatus(expiryDate, warnDays, today);
  const key = toExpiryKey(expiryDate);
  if (status === 'soon') {
    return `${productName} expires${key ? ` ${key}` : ''} (${days}d). Sell older stock first (FEFO).`;
  }
  return null;
}

export type PosExpiryCheck = {
  block: boolean;
  blockReason?: PosExpiryBlockReason;
  warn: string | null;
};

/** When batch/expiry is on: block expired or missing expiry; warn on soon-to-expire. */
export function checkPosExpirySale(
  product: { name: string; expiryDate?: string | null },
  opts: { enforceExpiry: boolean; expiryWarnDays: number; today?: Date | string }
): PosExpiryCheck {
  return checkPosExpirySaleForDate(product.name, product.expiryDate, opts);
}

export function checkPosExpirySaleForDate(
  productName: string,
  expiryDate: string | null | undefined,
  opts: { enforceExpiry: boolean; expiryWarnDays: number; today?: Date | string }
): PosExpiryCheck {
  if (!opts.enforceExpiry) return { block: false, warn: null };
  const today = opts.today ?? new Date();
  const blockReason = getPosExpiryBlockReason(expiryDate, true, today);
  if (blockReason) {
    return { block: true, blockReason, warn: null };
  }
  return {
    block: false,
    warn: expiryWarnMessage(productName, expiryDate, opts.expiryWarnDays, today),
  };
}

export function findBlockedCartLines<
  T extends {
    productId: string;
    productName: string;
    expiryOverride?: boolean;
    lineExpiryDate?: string | null;
  },
  P extends { expiryDate?: string | null }
>(
  cart: T[],
  resolveProduct: (productId: string) => P | undefined,
  enforceExpiry: boolean,
  today: Date | string = new Date()
): Array<T & { expiryDate?: string | null; blockReason: PosExpiryBlockReason }> {
  if (!enforceExpiry) return [];
  const blocked: Array<T & { expiryDate?: string | null; blockReason: PosExpiryBlockReason }> = [];
  for (const line of cart) {
    if (line.expiryOverride) continue;
    const product = resolveProduct(line.productId);
    if (!product) continue;
    const expiryDate =
      line.lineExpiryDate !== undefined ? line.lineExpiryDate : product.expiryDate;
    const blockReason = getPosExpiryBlockReason(expiryDate, true, today);
    if (blockReason) {
      blocked.push({ ...line, expiryDate, blockReason });
    }
  }
  return blocked;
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
  products: {
    stock?: number;
    looseQty?: number;
    reorderLevel?: number | null;
    expiryDate?: string | null;
    unit?: string;
    packSize?: string;
    unitsPerPack?: number;
  }[],
  opts: {
    lowStockThreshold: number;
    expiryWarnDays: number;
    trackExpiry?: boolean;
    today?: Date | string;
  }
): InventoryAlertCounts {
  let low = 0;
  let expired = 0;
  let expiring = 0;
  const trackExpiry = opts.trackExpiry !== false;
  const today = opts.today ?? new Date();
  for (const p of products) {
    if (isProductLowStock(p, opts.lowStockThreshold)) low += 1;
    const onHand =
      (Number(p.stock) || 0) > 0 || (Number(p.looseQty) || 0) > 0;
    if (!trackExpiry || !onHand) continue;
    const { status } = getExpiryStatus(p.expiryDate, opts.expiryWarnDays, today);
    if (status === 'expired') expired += 1;
    else if (status === 'soon') expiring += 1;
  }
  return { low, expired, expiring };
}
