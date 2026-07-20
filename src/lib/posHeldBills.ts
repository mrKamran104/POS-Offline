import type { InvoiceItem } from '@/types/pos';

export type HeldPriceMode = 'retail' | 'wholesale';

/** Cart line may carry a locked custom rate (not persisted on final invoice). */
export type CartLine = InvoiceItem & { rateLocked?: boolean };

export type HeldBill = {
  id: string;
  heldAt: string;
  /** Optional label for parked bill rename */
  label?: string;
  customerId: string;
  customerName: string;
  items: CartLine[];
  discount: number;
  priceMode: HeldPriceMode;
  subtotal: number;
  salesman?: string;
};

const LEGACY_STORAGE_KEY = 'payilo_held_bills';

/** One-time read of pre-DB localStorage holds (then clear). */
export function drainLegacyLocalHeldBills(): HeldBill[] {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // ignore
    }
    return [];
  }
}

/** Strip POS-only fields before saving a final invoice. */
export function toInvoiceItems(lines: CartLine[]): InvoiceItem[] {
  return lines.map(({ productId, productName, quantity, costPrice, sellingPrice, total, sku }) => ({
    productId,
    productName,
    quantity,
    costPrice,
    sellingPrice,
    total,
    ...(sku ? { sku } : {}),
  }));
}
