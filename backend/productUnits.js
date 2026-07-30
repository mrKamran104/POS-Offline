/**
 * IMEI / serial handset units for mobile shop edition.
 */

export function normalizeImei(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function normalizeModelKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_.]/g, '')
    .slice(0, 80);
}

export function parseCompatibleModels(raw) {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((v) => normalizeModelKey(v)).filter(Boolean))];
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return [...new Set(parsed.map((v) => normalizeModelKey(v)).filter(Boolean))];
      }
    } catch {
      return [
        ...new Set(
          raw
            .split(/[,;|]/)
            .map((v) => normalizeModelKey(v))
            .filter(Boolean)
        ),
      ];
    }
  }
  return [];
}

export function stringifyCompatibleModels(list) {
  return JSON.stringify(parseCompatibleModels(list));
}

export function mapProductUnit(row) {
  if (!row) return null;
  return {
    id: row.id,
    productId: row.product_id,
    imei: row.imei,
    serial: row.serial || '',
    status: row.status || 'in_stock',
    costPrice: Number(row.cost_price) || 0,
    purchaseId: row.purchase_id || undefined,
    invoiceId: row.invoice_id || undefined,
    soldAt: row.sold_at || undefined,
    createdAt: row.created_at,
    productName: row.product_name || undefined,
    productSku: row.product_sku || undefined,
  };
}
