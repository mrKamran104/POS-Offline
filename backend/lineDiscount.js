/**
 * Line-level sale discount helpers (mirrors src/lib/discount.ts resolveLineDiscount).
 */

export function resolveLineDiscount(lineGross, { discountPercent, discount } = {}) {
  const gross = Math.max(0, Math.round((Number(lineGross) || 0) * 100) / 100);
  const pctRaw = Number(discountPercent);
  if (Number.isFinite(pctRaw) && pctRaw > 0) {
    const pct = Math.min(100, Math.max(0, pctRaw));
    const disc = Math.round(Math.min(gross, (gross * pct) / 100) * 100) / 100;
    return { discount: disc, discountPercent: pct };
  }
  const amt = Math.max(0, Number(discount) || 0);
  if (amt <= 0 || gross <= 0) return { discount: 0 };
  const disc = Math.round(Math.min(gross, amt) * 100) / 100;
  return { discount: disc };
}

export function sumLineDiscounts(items) {
  if (!Array.isArray(items) || !items.length) return 0;
  return (
    Math.round(items.reduce((s, it) => s + (Math.max(0, Number(it.discount) || 0)), 0) * 100) / 100
  );
}
