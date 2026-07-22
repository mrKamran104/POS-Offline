import { isExpiredProduct, isMissingExpiry } from './expiry.js';
import { validateFefoSaleItem, validateBatchSaleItem } from './batchInventory.js';

export function validateSaleItemExpiry(
  db,
  item,
  productName,
  { batchMode, allowExpired = false }
) {
  const name = productName || item.productName || 'Item';
  if (!batchMode) {
    const product = db.prepare('SELECT expiry_date FROM products WHERE id = ?').get(item.productId);
    if (!product) return { ok: false, error: `${name} not found.` };
    if (!allowExpired) {
      if (isMissingExpiry(product.expiry_date)) {
        return { ok: false, error: `${name} has no expiry date. Add it in Products before selling.` };
      }
      if (isExpiredProduct(product.expiry_date)) {
        return { ok: false, error: `${name} is expired. Remove from shelf — sale blocked.` };
      }
    }
    return { ok: true };
  }

  if (item.batchId) {
    return validateBatchSaleItem(db, item.batchId, name, { allowExpired });
  }
  return validateFefoSaleItem(db, item.productId, name);
}

export function describeExpiryOverrideItem(db, item, batchMode) {
  const name = item.productName || 'Item';
  if (batchMode && item.batchId) {
    const batch = db.prepare('SELECT batch_no, expiry_date FROM product_batches WHERE id = ?').get(item.batchId);
    const bn = batch?.batch_no ? ` · ${batch.batch_no}` : '';
    const exp = batch?.expiry_date ? String(batch.expiry_date).slice(0, 10) : 'no expiry';
    return `${name}${bn} (${exp})`;
  }
  const product = db.prepare('SELECT expiry_date FROM products WHERE id = ?').get(item.productId);
  const exp = product?.expiry_date ? String(product.expiry_date).slice(0, 10) : 'no expiry';
  return `${name} (${exp})`;
}
