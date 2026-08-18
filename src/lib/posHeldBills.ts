import type { InvoiceItem } from '@/types/pos';

export type HeldPriceMode = 'retail' | 'wholesale';

/** Cart line may carry a locked custom rate (not persisted on final invoice). */
export type CartLine = InvoiceItem & {
  lineId?: string;
  rateLocked?: boolean;
  selectedBatchId?: string;
  selectedBatchNo?: string;
  /** Effective expiry for POS block checks (batch or FEFO head). */
  lineExpiryDate?: string | null;
  /** Picked a batch that is not the FEFO/sellable head — needs manager PIN at checkout. */
  batchFefoBypass?: boolean;
  saleUnit?: 'strip' | 'loose';
};

export type HeldBill = {
  id: string;
  heldAt: string;
  /** Optional label for parked bill rename */
  label?: string;
  customerId: string;
  customerName: string;
  items: CartLine[];
  /** Resolved currency discount (always stored). */
  discount: number;
  /** What the cashier typed (%, or amount) — preferred on recall. */
  discountInput?: number;
  discountMode?: 'amount' | 'percent';
  priceMode: HeldPriceMode;
  subtotal: number;
  salesman?: string;
};

const LEGACY_STORAGE_KEY = 'payilo_held_bills';

/** Read pre-DB localStorage holds without clearing. */
export function peekLegacyLocalHeldBills(): HeldBill[] {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Persist remaining legacy holds (or clear when empty). */
export function writeLegacyLocalHeldBills(bills: HeldBill[]) {
  try {
    if (!bills.length) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return;
    }
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(bills));
  } catch {
    // ignore quota / private mode
  }
}

/** Cart → quotation lines (no batch lock / expiry override — quote does not deduct stock). */
export function toQuotationItems(lines: CartLine[]): InvoiceItem[] {
  return toInvoiceItems(lines).map(({ batchId: _b, expiryOverride: _e, ...rest }) => rest);
}

/** Strip POS-only fields before saving a final invoice. */
export function toInvoiceItems(lines: CartLine[]): InvoiceItem[] {
  return lines.map(
    ({
      productId,
      productName,
      quantity,
      costPrice,
      sellingPrice,
      total,
      discount,
      discountPercent,
      sku,
      selectedBatchId,
      expiryOverride,
      saleUnit,
      unitsPerPack,
      taxRatePercent,
      tax,
    }) => ({
      productId,
      productName,
      quantity,
      costPrice,
      sellingPrice,
      total,
      ...(Number(discount) > 0 ? { discount: Number(discount) } : {}),
      ...(Number(discountPercent) > 0 ? { discountPercent: Number(discountPercent) } : {}),
      ...(sku ? { sku } : {}),
      ...(selectedBatchId ? { batchId: selectedBatchId } : {}),
      ...(expiryOverride ? { expiryOverride: true } : {}),
      ...(saleUnit ? { saleUnit } : {}),
      ...(unitsPerPack ? { unitsPerPack } : {}),
      ...(taxRatePercent != null && Number.isFinite(Number(taxRatePercent))
        ? { taxRatePercent: Number(taxRatePercent) }
        : {}),
      ...(Number(tax) > 0 ? { tax: Number(tax) } : {}),
    })
  );
}
