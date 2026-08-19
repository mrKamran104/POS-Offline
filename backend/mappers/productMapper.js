import { fromBaseQty, resolveUnitsPerPack } from '../looseStock.js';

/** Map a products DB row (stock = Pcs) to the API product shape (packs + loose). */
export function mapProduct(p) {
  const pack = resolveUnitsPerPack(p) || Number(p.units_per_pack) || 0;
  const pcs = Number(p.stock) || 0;
  const split = pack > 1 ? fromBaseQty(pcs, pack) : { strips: pcs, loose: 0 };
  return {
    id: p.id,
    name: p.name,
    sku: p.sku,
    barcode: p.barcode || '',
    barcodeAlt: p.barcode_alt || '',
    unit: p.unit || 'Pcs',
    company: p.company || '',
    genericName: p.generic_name || '',
    packSize: p.pack_size || '',
    unitsPerPack: Number(p.units_per_pack) || 0,
    looseQty: split.loose,
    costPrice: p.cost_price,
    sellingPrice: p.selling_price,
    wholesalePrice: p.wholesale_price ?? 0,
    stock: split.strips,
    reorderLevel: p.reorder_level ?? 5,
    maxStock: p.max_stock ?? 0,
    category: p.category,
    location: p.location || '',
    description: p.description,
    batchNo: p.batch_no || '',
    expiryDate: p.expiry_date || null,
    taxRatePercent:
      p.tax_rate_percent == null || p.tax_rate_percent === ''
        ? null
        : Number(p.tax_rate_percent),
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}
