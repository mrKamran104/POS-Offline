import type { PurchaseItem } from '@/types/pos';
import { formatLooseStockDisplay } from '@/lib/looseStock';

export function purchaseLineQtyLabel(
  item: Pick<PurchaseItem, 'quantity' | 'receivedQty' | 'looseQty' | 'unitsPerPack'>
): string {
  const packs = Number(item.receivedQty ?? item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  const pack = Number(item.unitsPerPack) || 0;
  if (pack > 1) return formatLooseStockDisplay(packs, loose, pack, 'Pcs');
  if (loose > 0) return String(packs + loose);
  return String(packs);
}

/** Preview / detail tax cell — `37.50 (5%)` or empty. */
export function purchaseLineTaxLabel(
  item: Pick<PurchaseItem, 'tax' | 'taxRatePercent' | 'taxInclusive'>,
  formatAmount: (n: number) => string
): string {
  const tax = Number(item.tax) || 0;
  const pct = Number(item.taxRatePercent) || 0;
  if (tax > 0 && pct > 0) {
    return `${formatAmount(tax)} (${pct}%${item.taxInclusive ? ' incl.' : ''})`;
  }
  if (tax > 0) return formatAmount(tax);
  if (pct > 0) return `${pct}%`;
  return '';
}
