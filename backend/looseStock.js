/**
 * Loose tablet sales — strips + open tablets (Pakistan pharmacy counter).
 */

export function resolveUnitsPerPack(product) {
  const explicit = Number(product?.units_per_pack ?? product?.unitsPerPack) || 0;
  if (explicit > 1) return Math.floor(explicit);
  const unit = String(product?.unit || '').toLowerCase();
  if (unit !== 'strip' && unit !== 'tablet' && unit !== 'loose') return 0;
  const s = String((product?.pack_size ?? product?.packSize) || '').trim();
  const m = s.match(/^(\d+)\s*'?s?\s*$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 1 ? Math.floor(n) : 0;
}

export function isLooseCapableProduct(product) {
  return resolveUnitsPerPack(product) > 1;
}

export function saleQtyToTablets(qty, saleUnit, pack) {
  const q = Number(qty) || 0;
  if (q <= 0 || pack <= 0) return q;
  return saleUnit === 'strip' ? q * pack : q;
}

export function formatLooseStockDisplay(strips, looseQty, pack, unit = 'Strip') {
  const s = Math.max(0, Math.floor(Number(strips) || 0));
  const lo = Math.max(0, Math.round((Number(looseQty) || 0) * 100) / 100);
  if (pack <= 1) return `${s} ${unit}`;
  if (s > 0 && lo > 0) return `${s} Str + ${lo} Tab`;
  if (s > 0) return `${s} Str`;
  if (lo > 0) return `${lo} Tab`;
  return '0';
}

export function batchTabletsAvailable(batch, pack) {
  const strips = Number(batch.quantity) || 0;
  const loose = Number(batch.loose_qty ?? batch.looseQty) || 0;
  return strips * pack + loose;
}

export function productTabletsAvailable(product, pack) {
  const strips = Number(product.stock) || 0;
  const loose = Number(product.loose_qty ?? product.looseQty) || 0;
  return strips * pack + loose;
}

export function pickSaleUnit(item, product) {
  const pack = resolveUnitsPerPack(product) || Number(item?.unitsPerPack) || 0;
  if (pack <= 1) return 'strip';
  if (item?.saleUnit === 'loose' || item?.saleUnit === 'strip') return item.saleUnit;
  return 'strip';
}
