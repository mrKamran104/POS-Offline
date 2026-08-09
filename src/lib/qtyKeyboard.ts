/**
 * Keyboard +/- for quantity (and similar numeric) fields — Abuzar-style bump.
 * Used on POS, Purchases, Returns, Quotations, etc.
 */

export function qtyAdjustDirection(e: {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}): -1 | 0 | 1 {
  if (e.ctrlKey || e.metaKey || e.altKey) return 0;
  const key = e.key;
  const code = e.code || '';
  if (key === '+' || key === '=' || key === 'Add' || code === 'NumpadAdd') return 1;
  if (key === '-' || key === '_' || key === 'Subtract' || code === 'NumpadSubtract') return -1;
  return 0;
}

/** Apply +/- key to a numeric value. Returns null if the event is not a qty-adjust key. */
export function applyQtyAdjustKey(
  e: {
    key: string;
    code?: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    preventDefault: () => void;
  },
  current: number,
  opts: { step?: number; min?: number; max?: number } = {}
): number | null {
  const dir = qtyAdjustDirection(e);
  if (dir === 0) return null;
  e.preventDefault();
  const step = opts.step ?? 1;
  const min = opts.min ?? 0;
  const max = opts.max ?? Number.POSITIVE_INFINITY;
  const next = Math.round((Number(current) + dir * step) * 1000) / 1000;
  return Math.min(max, Math.max(min, next));
}
