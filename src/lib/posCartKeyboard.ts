/** Abuzar-style POS cart grid: Qty · Disc% navigation + +/- qty bump. */

export type PosCartField = 'qty' | 'rate' | 'disc';

export { qtyAdjustDirection, applyQtyAdjustKey } from '@/lib/qtyKeyboard';

export function focusPosCartCell(lineKey: string, field: PosCartField): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.querySelector(
    `input[data-pos-cart="${CSS.escape(lineKey)}"][data-pos-field="${field}"]`
  ) as HTMLInputElement | null;
  if (!el || el.disabled) return false;
  el.focus();
  el.select();
  return true;
}

/** Double-rAF so React can mount the cart input after setState. */
export function scheduleFocusPosCartCell(lineKey: string, field: PosCartField = 'qty') {
  if (typeof window === 'undefined') return;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      focusPosCartCell(lineKey, field);
    });
  });
}

function focusFirstAvailable(
  lineKey: string,
  fields: PosCartField[],
  fromIndex: number,
  dir: 1 | -1
): boolean {
  for (let i = fromIndex; i >= 0 && i < fields.length; i += dir) {
    if (focusPosCartCell(lineKey, fields[i])) return true;
  }
  return false;
}

export type PosCartNavOpts = {
  lineKey: string;
  field: PosCartField;
  lineKeys: string[];
  /** Editable fields in left→right order (e.g. qty, rate, disc). */
  fields: PosCartField[];
  setActiveLineId: (id: string) => void;
  onLeaveGrid: () => void;
};

/**
 * Handle arrow / Tab / Enter on a cart cell.
 * Abuzar daily loop: Enter on Qty → back to item search; Tab/←→ for Rate/Disc.
 */
export function handlePosCartCellKeyDown(
  e: { key: string; shiftKey: boolean; preventDefault: () => void },
  opts: PosCartNavOpts
): boolean {
  const { lineKey, field, lineKeys, fields, setActiveLineId, onLeaveGrid } = opts;
  if (!fields.length || !lineKeys.length) return false;

  const row = lineKeys.indexOf(lineKey);
  const col = fields.indexOf(field);
  if (row < 0 || col < 0) return false;

  const goTo = (nextRow: number, nextCol: number): boolean => {
    if (nextRow < 0 || nextRow >= lineKeys.length) {
      onLeaveGrid();
      return true;
    }
    const nextKey = lineKeys[nextRow];
    setActiveLineId(nextKey);
    if (!focusFirstAvailable(nextKey, fields, nextCol, nextCol >= col ? 1 : -1)) {
      focusFirstAvailable(nextKey, fields, 0, 1);
    }
    return true;
  };

  const key = e.key;

  if (key === 'ArrowDown') {
    e.preventDefault();
    if (row >= lineKeys.length - 1) {
      onLeaveGrid();
      return true;
    }
    return goTo(row + 1, col);
  }

  if (key === 'ArrowUp') {
    e.preventDefault();
    if (row <= 0) {
      onLeaveGrid();
      return true;
    }
    return goTo(row - 1, col);
  }

  // Enter on Qty = line done → search next item (Abuzar).
  // Enter on Rate/Disc = next field, then search.
  if (key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (field === 'qty') {
      onLeaveGrid();
      return true;
    }
    if (col < fields.length - 1) return goTo(row, col + 1);
    onLeaveGrid();
    return true;
  }

  if (key === 'ArrowRight' || (key === 'Tab' && !e.shiftKey)) {
    e.preventDefault();
    if (col < fields.length - 1) return goTo(row, col + 1);
    if (row < lineKeys.length - 1) return goTo(row + 1, 0);
    onLeaveGrid();
    return true;
  }

  if (key === 'ArrowLeft' || (key === 'Tab' && e.shiftKey) || (key === 'Enter' && e.shiftKey)) {
    e.preventDefault();
    if (col > 0) return goTo(row, col - 1);
    if (row > 0) return goTo(row - 1, fields.length - 1);
    onLeaveGrid();
    return true;
  }

  if (key === 'Escape') {
    e.preventDefault();
    onLeaveGrid();
    return true;
  }

  return false;
}
