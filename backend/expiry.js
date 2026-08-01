/** Keep expiry date logic aligned with src/lib/expiry.ts */

import { calendarDateKey } from './utils/dateKey.js';

export function toExpiryKey(expiryDate) {
  if (!expiryDate) return null;
  const m = String(expiryDate).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function isMissingExpiry(expiryDate) {
  return !toExpiryKey(expiryDate);
}

/** @param {Date|string} [todayOrKey] Date or YYYY-MM-DD; uses shop calendar (not UTC). */
export function isExpiredProduct(expiryDate, todayOrKey = new Date(), timeZone = 'Asia/Karachi') {
  const key = toExpiryKey(expiryDate);
  if (!key) return false;
  const todayKey =
    typeof todayOrKey === 'string' ? todayOrKey.slice(0, 10) : calendarDateKey(todayOrKey, timeZone);
  return key < todayKey;
}

export function expiryBlockMessage(productName, expiryDate) {
  const key = toExpiryKey(expiryDate);
  return `${productName} is expired${key ? ` (${key})` : ''}. Remove from shelf — sale blocked.`;
}

export function expiryMissingBlockMessage(productName) {
  return `${productName} has no expiry date. Add it in Products before selling.`;
}
