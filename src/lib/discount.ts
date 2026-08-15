/** Shop discount input mode — Settings → Sales. Stored bills always use currency amount. */
export type DiscountInputMode = 'amount' | 'percent';

export function normalizeDiscountMode(raw: unknown): DiscountInputMode {
  return raw === 'percent' ? 'percent' : 'amount';
}

/** Display / field string without trailing zeros (5 not 5.00). */
export function formatDiscountFieldNumber(n: number): string {
  const r = Math.round(Math.max(0, Number(n) || 0) * 100) / 100;
  if (r <= 0) return '';
  if (Math.abs(r - Math.round(r)) < 1e-9) return String(Math.round(r));
  return String(r);
}

/** Resolve typed input to a currency discount capped at subtotal. */
export function resolveDiscountAmount(
  subtotal: number,
  input: number,
  mode: DiscountInputMode
): number {
  const raw = Math.max(0, Number(input) || 0);
  const sub = Math.max(0, Number(subtotal) || 0);
  if (mode === 'percent') {
    return Math.round(Math.min(sub, (sub * Math.min(100, raw)) / 100) * 100) / 100;
  }
  return Math.round(Math.min(sub, raw) * 100) / 100;
}

/**
 * Convert a stored currency discount into the field value for the shop's input mode.
 * For percent: prefer a clean % that round-trips to the same paisa amount (avoids 5 → 5.2 drift).
 */
export function discountAmountToInput(
  amount: number,
  subtotal: number,
  mode: DiscountInputMode
): string {
  const amt = Math.max(0, Number(amount) || 0);
  if (amt <= 0) return '';
  if (mode !== 'percent') return formatDiscountFieldNumber(amt);

  const sub = Math.max(0, Number(subtotal) || 0);
  if (sub <= 0.001) return '';

  const naive = (amt / sub) * 100;
  // Prefer 0 → 1 → 2 decimal candidates that re-resolve to the same amount
  for (const decimals of [0, 1, 2] as const) {
    const factor = 10 ** decimals;
    const candidates = new Set<number>();
    const base = Math.round(naive * factor) / factor;
    candidates.add(base);
    for (let i = -3; i <= 3; i++) {
      candidates.add(Math.round(naive * factor + i) / factor);
    }
    const sorted = [...candidates]
      .filter((p) => p >= 0 && p <= 100)
      .sort((a, b) => Math.abs(a - naive) - Math.abs(b - naive) || a - b);
    for (const p of sorted) {
      if (resolveDiscountAmount(sub, p, 'percent') === amt) {
        return formatDiscountFieldNumber(p);
      }
    }
  }

  // Fallback: 2dp, snap near-integers
  let pct = Math.round(naive * 100) / 100;
  if (Math.abs(pct - Math.round(pct)) < 0.05) pct = Math.round(pct);
  return formatDiscountFieldNumber(Math.min(100, Math.max(0, pct)));
}

/** Percent of subtotal represented by a currency discount (for labels). */
export function discountPercentOfSubtotal(amount: number, subtotal: number): number {
  const amt = Math.max(0, Number(amount) || 0);
  const sub = Math.max(0, Number(subtotal) || 0);
  if (amt <= 0 || sub <= 0.001) return 0;
  const raw = (amt / sub) * 100;
  // Match field conversion so receipts don't show noisy %
  const asInput = discountAmountToInput(amt, sub, 'percent');
  const parsed = Number(asInput);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return Math.round(raw * 100) / 100;
}

/** e.g. "Discount (6%)" when percent mode and pct > 0, else "Discount". */
export function discountLabel(mode: DiscountInputMode, percent: number): string {
  const pct = Math.max(0, Number(percent) || 0);
  if (mode === 'percent' && pct > 0) {
    return `Discount (${formatDiscountFieldNumber(pct)}%)`;
  }
  return 'Discount';
}

/** Prefill string for a new POS bill; empty when default is off. */
export function discountDefaultFieldValue(
  defaultValue: number,
  mode: DiscountInputMode
): string {
  const n = Math.max(0, Number(defaultValue) || 0);
  if (n <= 0) return '';
  if (mode === 'percent') return formatDiscountFieldNumber(Math.min(100, n));
  return formatDiscountFieldNumber(n);
}

/**
 * Resolve a cart/invoice line discount from % or amount.
 * Prefer discountPercent when > 0; else use discount amount capped at gross.
 */
export function resolveLineDiscount(
  lineGross: number,
  opts: { discountPercent?: number | null; discount?: number | null; mode?: DiscountInputMode } = {}
): { discount: number; discountPercent?: number } {
  const gross = Math.max(0, Math.round((Number(lineGross) || 0) * 100) / 100);
  const mode = normalizeDiscountMode(opts.mode ?? 'percent');
  const pctRaw = Number(opts.discountPercent);
  if (Number.isFinite(pctRaw) && pctRaw > 0) {
    const pct = Math.min(100, Math.max(0, pctRaw));
    return {
      discount: resolveDiscountAmount(gross, pct, 'percent'),
      discountPercent: pct,
    };
  }
  const amt = Math.max(0, Number(opts.discount) || 0);
  if (amt <= 0 || gross <= 0) return { discount: 0 };
  const discount = resolveDiscountAmount(gross, amt, mode === 'percent' ? 'amount' : mode);
  return {
    discount,
    discountPercent:
      mode === 'percent' && gross > 0
        ? Math.round((discount / gross) * 10000) / 100
        : undefined,
  };
}

/** Sum of line discounts (bill discount when POS is line-based). */
export function sumLineDiscounts(
  items: Array<{ discount?: number | null }> | null | undefined
): number {
  if (!items?.length) return 0;
  return Math.round(items.reduce((s, it) => s + (Math.max(0, Number(it.discount) || 0)), 0) * 100) / 100;
}

/** Line gross = qty × rate (stored `total` is already that). */
export function lineGrossAmount(item: {
  quantity?: number;
  sellingPrice?: number;
  total?: number;
}): number {
  const stored = Number(item.total);
  if (Number.isFinite(stored) && stored >= 0) return Math.round(stored * 100) / 100;
  const qty = Number(item.quantity) || 0;
  const rate = Number(item.sellingPrice) || 0;
  return Math.round(qty * rate * 100) / 100;
}

/** Line Total after discount: qty × rate − DiscAmnt (or qty × rate × (1 − Disc%/100)). */
export function lineNetAmount(item: {
  quantity?: number;
  sellingPrice?: number;
  total?: number;
  discount?: number | null;
  discountPercent?: number | null;
}): number {
  const gross = lineGrossAmount(item);
  const disc = resolveLineDiscount(gross, {
    discountPercent: item.discountPercent,
    discount: item.discount,
  }).discount;
  return Math.max(0, Math.round((gross - disc) * 100) / 100);
}
