/**
 * Loose tablet sales — strips + open tablets (Pakistan pharmacy counter).
 */

/** Round to integer pcs (signed) — use for deltas that may be negative. */
export function roundStockPcs(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v);
}

/** On-hand products.stock — Int, never negative. Prisma rejects fractional writes. */
export function asStockPcs(n) {
  return Math.max(0, roundStockPcs(n));
}

export function resolveUnitsPerPack(product) {
  const explicit = Number(product?.units_per_pack ?? product?.unitsPerPack) || 0;
  if (explicit > 1) return Math.floor(explicit);
  const unit = String(product?.unit || '').toLowerCase();
  if (unit !== 'strip' && unit !== 'tablet' && unit !== 'loose' && unit !== 'pack') return 0;
  const s = String((product?.pack_size ?? product?.packSize) || '').trim();
  const m = s.match(/^(\d+)\s*'?s?\s*$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 1 ? Math.floor(n) : 0;
}

/** Packs + loose pieces → base units (Pcs / tablets). */
export function toBaseQty(strips, loose, pack) {
  const p = Math.max(0, Math.floor(Number(pack) || 0));
  const s = Number(strips) || 0;
  const l = Number(loose) || 0;
  if (p <= 1) return asStockPcs(s);
  return asStockPcs(s * p + l);
}

/** Base units → packs + leftover loose (for API / screens). */
export function fromBaseQty(pcs, pack) {
  const p = Math.max(0, Math.floor(Number(pack) || 0));
  const n = Math.max(0, Number(pcs) || 0);
  if (p <= 1) return { strips: n, loose: 0 };
  return {
    strips: Math.floor(n / p),
    loose: Math.round((n % p) * 100) / 100,
  };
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

/** DB stores on-hand as Pcs in quantity (loose_qty kept 0). */
export function batchTabletsAvailable(batch, pack) {
  const pcs = Number(batch.quantity) || 0;
  const leftover = Number(batch.loose_qty ?? batch.looseQty) || 0;
  const p = Number(pack) || 0;
  if (p > 1 && leftover > 0) return pcs + leftover;
  return pcs;
}

/** DB stores on-hand as Pcs in stock (loose_qty kept 0). */
export function productTabletsAvailable(product, pack) {
  const pcs = Number(product.stock) || 0;
  const leftover = Number(product.loose_qty ?? product.looseQty) || 0;
  const p = Number(pack) || 0;
  if (p > 1 && leftover > 0) return pcs + leftover;
  return pcs;
}

export function pickSaleUnit(item, product) {
  const pack = resolveUnitsPerPack(product) || Number(item?.unitsPerPack) || 0;
  if (pack <= 1) return 'strip';
  if (item?.saleUnit === 'loose' || item?.saleUnit === 'strip') return item.saleUnit;
  return 'loose';
}
