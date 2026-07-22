/** Keep expiry date logic aligned with src/lib/expiry.ts */

export function toExpiryKey(expiryDate) {
  if (!expiryDate) return null;
  const m = String(expiryDate).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function isMissingExpiry(expiryDate) {
  return !toExpiryKey(expiryDate);
}

export function isExpiredProduct(expiryDate, today = new Date()) {
  const key = toExpiryKey(expiryDate);
  if (!key) return false;
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  return key < start.toISOString().slice(0, 10);
}

export function expiryBlockMessage(productName, expiryDate) {
  const key = toExpiryKey(expiryDate);
  return `${productName} is expired${key ? ` (${key})` : ''}. Remove from shelf — sale blocked.`;
}

export function expiryMissingBlockMessage(productName) {
  return `${productName} has no expiry date. Add it in Products before selling.`;
}
