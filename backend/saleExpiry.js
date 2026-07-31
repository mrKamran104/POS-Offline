import { isExpiredProduct, isMissingExpiry } from './expiry.js';

export async function validateSaleItemExpiry(stockService, item, productName, { batchMode, allowExpired = false }) {
  const name = productName || item.productName || 'Item';
  if (!batchMode) {
    const product = await stockService.client.products.findUnique({
      where: { id: item.productId },
      select: { expiry_date: true },
    });
    if (!product) return { ok: false, error: `${name} not found.` };
    if (!allowExpired && !isMissingExpiry(product.expiry_date)) {
      const tz = await stockService.readShopTimezone();
      if (isExpiredProduct(product.expiry_date, new Date(), tz)) {
        return { ok: false, error: `${name} is expired. Remove from shelf — sale blocked.` };
      }
    }
    return { ok: true };
  }

  if (item.batchId) {
    return stockService.validateBatchSaleItem(item.batchId, name, { allowExpired });
  }
  return stockService.validateFefoSaleItem(item.productId, name);
}

export async function describeExpiryOverrideItem(stockService, item, batchMode) {
  const name = item.productName || 'Item';
  if (batchMode && item.batchId) {
    const batch = await stockService.client.product_batches.findUnique({
      where: { id: item.batchId },
      select: { batch_no: true, expiry_date: true },
    });
    const bn = batch?.batch_no ? ` · ${batch.batch_no}` : '';
    const exp = batch?.expiry_date ? String(batch.expiry_date).slice(0, 10) : 'no expiry';
    return `${name}${bn} (${exp})`;
  }
  const product = await stockService.client.products.findUnique({
    where: { id: item.productId },
    select: { expiry_date: true },
  });
  const exp = product?.expiry_date ? String(product.expiry_date).slice(0, 10) : 'no expiry';
  return `${name} (${exp})`;
}
